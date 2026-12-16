// What main does for the sizes the person measures in a view: what face a ref is, as its kind says
// (`KindDef.surface`), what measured refs have become after a build, which requirement check would hold a size
// (`RequirementCheckDef.fromSize`), and the brief's entry that keeps one. A toolkit's code is never taken at its word:
// an answer is held to its rules, and one that comes after its asker has gone on (the limit, the toolkit's release, the
// project's close) is dropped. A face's answer is kept by project, item, build, ref and the toolkit's loaded version.

import type { CheckBuild, EntryScope, ItemInfo, KindDef, MeasuredSize, Ref, RequirementCheckDef, Surface } from '@molda/sdk'
import { z } from 'zod'
import type { ProjectInfo } from '../shared/project'
import { notRef, parseRef } from '../shared/ref'
import { MOST_SURFACES_KEPT, SURFACE_TIMEOUT_MS, surfaceOf, surfaceProblem } from '../shared/surface'
import { said, within } from '../shared/within'
import type { BriefStore } from './brief/store'
import type { Carry } from './carry'
import type { OfferedCheck } from './mcp/briefTools'

export interface SizesDeps {
  /** The item and its kind, or why there is none to ask. */
  find(project: ProjectInfo, itemId: string): Promise<{ item: ItemInfo; kind: KindDef } | { problem: string }>
  /** An item as its toolkit is handed it; null for one `molda.json` does not list. */
  info(project: ProjectInfo, itemId: string): ItemInfo | null
  /** The good kept build of the item with this number, or why there is none. */
  good(project: ProjectInfo, itemId: string, number: number): CheckBuild | { problem: string }
  toolkitVersion(id: string): string | undefined
  likes: Carry['likes']
  /** The requirement checks of the toolkits switched on in the project, each toolkit's in the order it registered them. */
  checks(project: ProjectInfo): ReadonlyArray<OfferedCheck>
  /** The links as `molda.json` lists them. */
  links(project: ProjectInfo): ReadonlyArray<{ id: string; a: string; b: string }>
  brief: Pick<BriefStore, 'add'>
  checkSoon(project: ProjectInfo, entryId: string): void
  /** The number of the item's newest good build; null for none. */
  latestGood(project: ProjectInfo, itemId: string): number | null
  /** A ref of the item was just kept as of a build before the newest good one: it is to be carried to that one. */
  overtaken(project: ProjectInfo, itemId: string): void
  log?(line: string): void
  /** From when a face is asked: the limit of the Timeouts table. */
  timeoutMs?: number
}

/** The size to hold, and how far from it still passes. */
export interface HeldSize {
  target: number
  tolerance?: number
}

/** A face being asked, or one that answered, and what ends it. */
interface Face {
  toolkit: string
  projectId: string
  stop: AbortController
  answer: Promise<Surface | null>
  /** It has answered: it is no longer under way. */
  settled: boolean
}

/** The check that would hold a size, with its params. */
interface Holding {
  toolkit: string
  def: RequirementCheckDef
  item: string
  params: Record<string, unknown>
}

const HELD_SIZE = 'The size to hold is a number, and its tolerance one of 0 or more.'

export class SizesDesk {
  /** In the order they were made, so that the oldest is the first. */
  private readonly faces = new Map<string, Face>()
  /** When a project was closed and a toolkit released last, by a count, for an ask that was finding its item. */
  private readonly endedAt = new Map<string, number>()
  private ends = 0

  constructor(private readonly deps: SizesDeps) {}

  /**
   * What face the ref is in this good build, as its item's kind says; null where there is nothing to ask, where the kind
   * says null, and for a throw, a slow or a bad answer, which are logged. It does not reject. Two asks of one face at
   * once share one call.
   */
  async surface(project: ProjectInfo, ref: Ref, build: number): Promise<Surface | null> {
    const since = this.ends
    const read = typeof ref === 'string' ? parseRef(ref) : null
    if (!read || !Number.isSafeInteger(build)) return null
    const found = await this.deps.find(project, read.item)
    if ('problem' in found) return null
    const { item, kind } = found
    // Closed or released while it was being found: that end could not name this ask, and nothing would stop its call.
    if (Math.max(this.endedAt.get(`project:${project.id}`) ?? 0, this.endedAt.get(`toolkit:${item.toolkit}`) ?? 0) > since) return null
    if (typeof kind.surface !== 'function') return null
    const good = this.deps.good(project, item.id, build)
    if ('problem' in good) return null
    const key = JSON.stringify([project.id, item.id, good.number, ref, this.deps.toolkitVersion(item.toolkit) ?? ''])
    let face = this.faces.get(key)
    if (!face) {
      face = this.start(key, project, item, kind, ref, good)
      this.faces.set(key, face)
      // The oldest that is no longer under way: one that is has to stay where a release or a close finds it.
      for (const [old, one] of this.faces) {
        if (this.faces.size <= MOST_SURFACES_KEPT) break
        if (one.settled) this.faces.delete(old)
      }
    }
    // A copy, so that what is done with an answer changes nothing that is kept.
    return structuredClone(await face.answer)
  }

  /** The toolkit is released: its calls under way are told to stop, and its answers are dropped. */
  release(toolkit: string): void {
    this.endedAt.set(`toolkit:${toolkit}`, ++this.ends)
    this.end((face) => face.toolkit === toolkit, 'released')
  }

  /** The project is closed: the same for what was asked of its items. */
  closed(projectId: string): void {
    this.endedAt.set(`project:${projectId}`, ++this.ends)
    this.end((face) => face.projectId === projectId, 'closed')
  }

  /** What refs of one build of the item have become in its newest good one (`Carry.likes`). */
  async carry(project: ProjectInfo, itemId: string, from: number, refs: Ref[]): Promise<{ build: number; refs: Record<Ref, Ref | null> }> {
    const item = this.deps.info(project, itemId)
    if (!item) return { build: from, refs: Object.fromEntries(refs.map((ref) => [ref, null])) }
    return this.deps.likes(project, item, from, refs)
  }

  /** The name of the check that would hold this size, with its value as the target; null for none. */
  async checkedBy(project: ProjectInfo, size: MeasuredSize): Promise<string | null> {
    return (await this.holding(project, size, { target: size.value }))?.def.name ?? null
  }

  /**
   * Keeps a size as a requirement of the person's, in their words: checked at each build where every ref is of one item
   * and a check of its kind takes it, else with no check, on the link between the two items where there is exactly one,
   * on the project for two items with another count of them, or on the item. `of` is the build each ref was measured in.
   */
  async keep(project: ProjectInfo, size: MeasuredSize, of: Record<string, number>, held: HeldSize, words: string): Promise<{ id: string } | { problem: string }> {
    const { target, tolerance } = held
    if (!Number.isFinite(target) || (tolerance !== undefined && !(Number.isFinite(tolerance) && tolerance >= 0))) return { problem: HELD_SIZE }
    const items = new Set<string>()
    for (const { ref } of size.b ? [size.a, size.b] : [size.a]) {
      const read = parseRef(ref)
      if (!read) return { problem: notRef(ref) }
      if (!this.deps.info(project, read.item)) return { problem: `There is no item ${JSON.stringify(read.item)} in this project.` }
      items.add(read.item)
    }
    try {
      const found = await this.holding(project, size, held)
      const scope: EntryScope = found ? { on: 'item', item: found.item } : this.scopeOf(project, [...items])
      const check = found ? { check: { test: 'toolkit' as const, toolkit: found.toolkit, check: found.def.id, params: found.params } } : {}
      const entry = await this.deps.brief.add(project.id, { kind: 'requirement', scope, text: words, ...check }, { by: 'person' }, of)
      if (found) {
        this.deps.checkSoon(project, entry.id)
        this.carryOn(project, entry.of ?? {})
      }
      return { id: entry.id }
    } catch (e) {
      return { problem: said(e) }
    }
  }

  /** Asks for the carry of each item that was kept as of a build before its newest good one. */
  private carryOn(project: ProjectInfo, of: Record<Ref, number>): void {
    const behind = Object.entries(of).flatMap(([ref, build]) => {
      const item = parseRef(ref)?.item
      return item !== undefined && build < (this.deps.latestGood(project, item) ?? build) ? [item] : []
    })
    for (const item of new Set(behind)) this.deps.overtaken(project, item)
  }

  private scopeOf(project: ProjectInfo, [first, second]: string[]): EntryScope {
    if (second === undefined) return { on: 'item', item: first }
    const between = this.deps.links(project).filter(({ a, b }) => (a === first && b === second) || (a === second && b === first))
    return between.length === 1 ? { on: 'link', link: between[0].id } : { on: 'project' }
  }

  /**
   * The first check of the item's kind whose `fromSize` answers params that fit its input, where every end of the size is
   * of one item; null for none. One that throws or answers what does not fit is no check.
   */
  private async holding(project: ProjectInfo, size: MeasuredSize, held: HeldSize): Promise<Holding | null> {
    const ids = new Set((size.b ? [size.a, size.b] : [size.a]).map(({ ref }) => parseRef(ref)?.item))
    const [id] = ids
    const item = ids.size === 1 && id !== undefined ? this.deps.info(project, id) : null
    if (!item) return null
    for (const { toolkit, def } of this.deps.checks(project)) {
      if (toolkit !== item.toolkit || def.kind !== item.kind || typeof def.fromSize !== 'function') continue
      const params = await this.paramsOf(toolkit, def, size, held)
      if (params) return { toolkit, def, item: item.id, params }
    }
    return null
  }

  private async paramsOf(toolkit: string, def: RequirementCheckDef, size: MeasuredSize, held: HeldSize): Promise<Record<string, unknown> | null> {
    const no = (why: string): null => {
      this.log(`the check ${def.id} of ${toolkit} takes no size: ${why}`)
      return null
    }
    try {
      const answer: unknown = def.fromSize!(structuredClone(size), { ...held })
      if (answer === null) return null
      if (typeof answer !== 'object' || Array.isArray(answer)) return no('its fromSize did not answer params')
      if (typeof (answer as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(answer as PromiseLike<unknown>).catch(() => {})
        return no('its fromSize answers later, and it answers at once')
      }
      // As they will be written, and read by the check's shape, which takes no other param than it names.
      const params = JSON.parse(JSON.stringify(answer)) as Record<string, unknown>
      const read = await z.strictObject(def.input).safeParseAsync(structuredClone(params))
      if (read.success) return params
      const [{ path, message }] = read.error.issues
      return no(`its params do not fit: ${path.length ? `${path.join('.')}: ` : ''}${message}`)
    } catch (e) {
      return no(said(e))
    }
  }

  private end(of: (face: Face) => boolean, why: 'released' | 'closed'): void {
    for (const [key, face] of [...this.faces]) {
      if (!of(face)) continue
      this.faces.delete(key)
      face.stop.abort(why)
    }
  }

  private log(line: string): void {
    try {
      this.deps.log?.(line)
    } catch (e) {
      console.error(e)
    }
  }

  private start(key: string, project: ProjectInfo, item: ItemInfo, kind: KindDef, ref: Ref, build: CheckBuild): Face {
    const face: Face = { toolkit: item.toolkit, projectId: project.id, stop: new AbortController(), answer: undefined as never, settled: false }
    face.answer = this.call(face, project, item, kind, ref, build).then((answer) => {
      face.settled = true
      // Only answers are kept: this one's place is another's if the key was made again meanwhile.
      if (answer === undefined && this.faces.get(key) === face) this.faces.delete(key)
      return answer ?? null
    })
    return face
  }

  /** One call of the kind's `surface`; undefined where it gave no answer to keep. It does not reject. */
  private async call(face: Face, project: ProjectInfo, item: ItemInfo, kind: KindDef, ref: Ref, build: CheckBuild): Promise<Surface | null | undefined> {
    const limit = this.deps.timeoutMs ?? SURFACE_TIMEOUT_MS
    const time = new AbortController()
    const signal = AbortSignal.any([face.stop.signal, time.signal])
    const ended = new Promise<never>((_, reject) => face.stop.signal.addEventListener('abort', () => reject(new Error('it was ended')), { once: true }))
    const failed = (why: string): undefined => void this.log(`what face ${ref} is was not said by ${item.toolkit}: ${why}`)
    try {
      const asked = (async () => kind.surface!(ref, { ...item }, { project: { ...project }, build: { ...build }, signal }))()
      const done = await Promise.race([within(asked, limit), ended])
      if (face.stop.signal.aborted) return undefined
      if (!done) {
        time.abort()
        return failed(`no answer within ${limit / 1000} s`)
      }
      const value: unknown = done.value
      if (value === null) return null
      // Inside the same refusal: what a toolkit answers may throw as it is read, a getter or a proxy.
      return surfaceOf(value) ?? failed(surfaceProblem(value) ?? 'it cannot be read')
    } catch (e) {
      return face.stop.signal.aborted ? undefined : failed(said(e))
    }
  }
}
