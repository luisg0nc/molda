// Carrying refs to their like in a new build. A ref below an item that its kind's `lasting` does not keep names
// something of one build, and the host notes which one beside each such ref it holds: in the selection, in a mark's
// anchor, and in a requirement's check (a link's two refs, and the params a toolkit's check names in `refs`). This asks
// the kind what each has become and writes the answer where the ref is held. A ref with no like is the holder's to
// deal with: the selection drops it, a mark keeps its point, and an entry keeps its check, which reads as not checked.

import type { CheckBuild, EntryCheck, EntryScope, ItemInfo, KindDef, Ref, RequirementCheckDef } from '@molda/sdk'
import type { Entry } from '../shared/brief'
import type { ProjectInfo } from '../shared/project'
import { parseRef } from '../shared/ref'
import { said, within } from '../shared/within'
import type { BriefStore } from './brief/store'
import type { MarkStore } from './marks'
import type { SelectionBook } from './selection'

/** How long a kind's `carry` is given. */
export const CARRY_TIMEOUT_MS = 10_000

export interface CarryDeps {
  /** The item's kind; undefined when its toolkit is off, failed or not loaded. */
  kinds(item: ItemInfo): KindDef | undefined
  /** An item as its toolkit is handed it; null for one `molda.json` does not list. */
  info(project: ProjectInfo, item: string): ItemInfo | null
  /** The number of the item's newest good build, which is the one drawn; null for none. */
  latestGood(project: ProjectInfo, item: string): number | null
  /** A requirement check a loaded toolkit registered. */
  check(toolkit: string, check: string): Pick<RequirementCheckDef, 'kind' | 'refs'> | undefined
  selection: Pick<SelectionBook, 'refsHeld' | 'carried'>
  marks: Pick<MarkStore, 'refsHeld' | 'carry'>
  brief: Pick<BriefStore, 'list' | 'carry'>
  out(project: ProjectInfo, item: string, n: number): string | null
  log?(line: string): void
}

export interface CarryResult {
  carried: Record<Ref, Ref>
  lost: Ref[]
}

/** What a holder of refs asks as one is picked: the build it is of, and its carry where that is an older one. */
export interface StampDeps {
  /** The build a ref named now is of, when it names something of one (`Carry.builtOf`). */
  builtOf?(projectId: string, ref: Ref, drawn?: unknown): number | undefined
  /** The number of the item's newest good build; null for none. */
  latestGood?(projectId: string, itemId: string): number | null
  /** A ref of the item was just held as of a build before the newest good one: it is to be carried to that one now. */
  overtaken?(projectId: string, itemId: string): void
}

/** A ref the host holds, and the build of its item it names something of. */
export interface HeldRef {
  ref: Ref
  build: number
}

/** What each ref held has become, by `keyOf`; null for one with no like. */
type Likes = Map<string, Ref | null>

const keyOf = ({ ref, build }: HeldRef): string => `${build} ${ref}`

/** An entry's check, and those of its refs that are to be carried. */
interface HeldCheck {
  entry: Entry & { check: EntryCheck }
  refs: HeldRef[]
}

/** The keys of a toolkit check's params that hold refs. */
const refKeys = (def: Pick<RequirementCheckDef, 'refs'> | undefined): string[] => def?.refs ?? []

/** The check with each ref of `likes` in its place: a link's two refs, or the params `keys` names, lists member by member. */
function withRefs(check: EntryCheck, keys: string[], like: (ref: Ref) => Ref): EntryCheck {
  if (check.test !== 'toolkit') return { ...check, a: like(check.a), b: like(check.b) }
  const params = Object.fromEntries(
    Object.entries(check.params).map(([key, value]) => {
      if (!keys.includes(key)) return [key, value]
      if (typeof value === 'string') return [key, like(value)]
      return [key, Array.isArray(value) ? value.map((one) => (typeof one === 'string' ? like(one) : one)) : value]
    })
  )
  return { ...check, params }
}

/** The refs a check holds, each once: a link's two, or those in the params `keys` names. */
function refsOf(check: EntryCheck, keys: string[]): Ref[] {
  const found: Ref[] = []
  withRefs(check, keys, (ref) => (found.push(ref), ref))
  return [...new Set(found)]
}

export class Carry {
  /** The carries of each item, one at a time, by project and item. */
  private readonly lines = new Map<string, Promise<unknown>>()

  constructor(private readonly deps: CarryDeps) {}

  /**
   * The build a ref named now is of, to be kept beside it: its item's newest good one. None for an item, for a ref its
   * kind says lasts, and for an item with no good build. `drawn` is the build the window says it drew when the ref was
   * picked there, which may be an older one that it still showed: that one is the ref's. What is no such number is not
   * taken.
   */
  builtOf(project: ProjectInfo, ref: Ref, drawn?: unknown): number | undefined {
    const read = typeof ref === 'string' ? parseRef(ref) : null
    if (!read || read.rest === null) return undefined
    const item = this.deps.info(project, read.item)
    if (!item || this.lasts(this.deps.kinds(item), read.rest)) return undefined
    const latest = this.deps.latestGood(project, read.item)
    if (latest === null) return undefined
    const older = typeof drawn === 'number' && Number.isSafeInteger(drawn) && drawn >= 1 && drawn < latest
    return older ? drawn : latest
  }

  /** The same for each ref of a check on `scope`, by the ref. `drawn` is the build each was measured in, by the ref. */
  namedBy(project: ProjectInfo, scope: EntryScope, check: EntryCheck, drawn?: Record<Ref, unknown>): Record<Ref, number> {
    return Object.fromEntries(
      this.refsNamed(scope, check).flatMap((ref) => {
        const build = this.builtOf(project, ref, drawn?.[ref])
        return build === undefined ? [] : [[ref, build]]
      })
    )
  }

  /** The refs of a check on `scope` that name something of one build, whether or not there is a build now. */
  ofOneBuild(project: ProjectInfo, scope: EntryScope, check: EntryCheck): Ref[] {
    return this.refsNamed(scope, check).filter((ref) => {
      const read = typeof ref === 'string' ? parseRef(ref) : null
      const item = read && this.deps.info(project, read.item)
      return !!item && read.rest !== null && !this.lasts(this.deps.kinds(item), read.rest)
    })
  }

  private refsNamed(scope: EntryScope, check: EntryCheck): Ref[] {
    if (check.test !== 'toolkit') return refsOf(check, [])
    if (scope.on !== 'item') return []
    // A toolkit's check names refs of the entry's own item.
    return refsOf(check, refKeys(this.deps.check(check.toolkit, check.check))).filter((ref) => parseRef(ref)?.item === scope.item)
  }

  /**
   * The held refs below the item, each with the build it is of, carried to `to` (the item's newest good build): one call
   * of the kind's `carry` for each `from` they are of. Run after each good record, and when the item's toolkit is loaded
   * again or switched on again in the open project (`to` its newest good build then). With no `carry` they are left as
   * they are, to be carried when there is one. It does not reject.
   */
  carryTo(project: ProjectInfo, item: ItemInfo, to: number): Promise<CarryResult> {
    const key = `${project.id} ${item.id}`
    const done = (this.lines.get(key) ?? Promise.resolve()).then(() =>
      this.carryNow(project, item, to).catch((e: unknown): CarryResult => {
        this.log(`the refs of ${item.id} were not carried to #${to}: ${said(e)}`)
        return { carried: {}, lost: [] }
      })
    )
    this.lines.set(key, done)
    void done.then(() => {
      if (this.lines.get(key) === done) this.lines.delete(key)
    })
    return done
  }

  /**
   * What refs of one build of the item have become in its newest good one, for one who holds them itself, as the window
   * does with what it measured: by the rules of what is carried, and writing nothing. A ref with no like is null, and so
   * is what is no ref of the item. With no kind, no newer build or no `carry` they are what they were; `build` says of
   * which build the answer is.
   */
  async likes(project: ProjectInfo, item: ItemInfo, from: number, refs: Ref[]): Promise<{ build: number; refs: Record<Ref, Ref | null> }> {
    const kind = this.deps.kinds(item)
    const latest = this.deps.latestGood(project, item.id)
    const out = latest === null ? null : this.deps.out(project, item.id, latest)
    const parsed = refs.map((ref) => ({ ref, read: parseRef(ref) }))
    const answer = (build: number, like: (ref: Ref) => Ref | null) => ({
      build,
      refs: Object.fromEntries(parsed.map(({ ref, read }) => [ref, read?.item === item.id ? like(ref) : null]))
    })
    if (!kind || latest === null || out === null || from >= latest) return answer(Math.min(from, latest ?? from), (ref) => ref)
    if (!kind.carry) return answer(latest, (ref) => ref)

    const due = parsed.flatMap(({ ref, read }) => (read?.item === item.id && read.rest !== null && !this.lasts(kind, read.rest) ? [{ ref, build: from }] : []))
    const likes = due.length ? await this.ask(project, item, kind, due, { number: latest, out }) : new Map<string, Ref | null>()
    // A toolkit that went while it was asked has not said anything of them.
    if (this.deps.kinds(item) !== kind) return answer(from, (ref) => ref)
    return answer(latest, (ref) => {
      const key = keyOf({ ref, build: from })
      return likes.has(key) ? likes.get(key)! : ref
    })
  }

  private async carryNow(project: ProjectInfo, item: ItemInfo, to: number): Promise<CarryResult> {
    const result: CarryResult = { carried: {}, lost: [] }
    const kind = this.deps.kinds(item)
    const out = this.deps.out(project, item.id, to)
    if (!kind?.carry || out === null) return result

    /** Whether a held ref is one to carry. */
    const due = ({ ref, build }: HeldRef): boolean => {
      const read = parseRef(ref)
      return read?.item === item.id && read.rest !== null && build < to && !this.lasts(kind, read.rest)
    }
    const selected = this.deps.selection.refsHeld(project.id, item.id).filter(due)
    const marked = this.deps.marks.refsHeld(project.id, item.id).filter(due)
    const checked = this.checksHeld(project, item).flatMap(({ entry, refs }): HeldCheck[] => {
      const some = refs.filter(due)
      return some.length ? [{ entry, refs: some }] : []
    })
    const held = [...selected, ...marked, ...checked.flatMap((one) => one.refs)]
    if (!held.length) return result

    const likes = await this.ask(project, item, kind, held, { number: to, out })
    // A toolkit that went while it was asked has not said anything of them: they are kept for when it is back.
    if (this.deps.kinds(item) !== kind) return result

    for (const [key, like] of likes) {
      const ref = key.slice(key.indexOf(' ') + 1)
      if (like === null) result.lost.push(ref)
      else result.carried[ref] = like
    }
    result.lost = [...new Set(result.lost)]
    const like = (one: HeldRef): Ref | null => likes.get(keyOf(one)) ?? null

    // The selection is what is drawn now. With a newer good build than `to`, what `to` calls these would be shown on its
    // content: they stay put away, and its own carry takes them straight from the builds they are of.
    const behind = (this.deps.latestGood(project, item.id) ?? to) > to
    if (selected.length && !behind) this.deps.selection.carried(project.id, selected.map((one) => ({ ...one, like: like(one) })), to)
    for (const mark of marked) {
      await this.deps.marks
        .carry(project.id, mark.id, mark, like(mark), to)
        .catch((e: unknown) => this.log(`mark #${mark.id} was not carried to #${to}: ${said(e)}`))
    }
    for (const one of checked) {
      await this.carryCheck(project, item, one, like, to).catch((e: unknown) => this.log(`the check of ${one.entry.id} was not carried to #${to}: ${said(e)}`))
    }
    return result
  }

  /** The checks that hold refs of the item with the builds they are of. One that has lost a ref is held no more. */
  private checksHeld(project: ProjectInfo, item: ItemInfo): HeldCheck[] {
    return this.deps.brief.list(project.id).flatMap((entry): HeldCheck[] => {
      const { check, of, lost, scope } = entry
      if (!check || lost || typeof of !== 'object' || of === null) return []
      let keys: string[] = []
      if (check.test === 'toolkit') {
        const def = scope.on === 'item' && scope.item === item.id && check.toolkit === item.toolkit ? this.deps.check(check.toolkit, check.check) : undefined
        if (!def || def.kind !== item.kind) return []
        keys = refKeys(def)
      }
      const refs = refsOf(check, keys).flatMap((ref) => (Number.isSafeInteger(of[ref]) ? [{ ref, build: of[ref] }] : []))
      return refs.length ? [{ entry: { ...entry, check }, refs }] : []
    })
  }

  /** What each held ref has become: one call for each build they are of, and none for one whose folder has gone. */
  private async ask(project: ProjectInfo, item: ItemInfo, kind: KindDef, held: HeldRef[], to: CheckBuild): Promise<Likes> {
    const byBuild = new Map<number, Set<Ref>>()
    for (const { ref, build } of held) byBuild.set(build, (byBuild.get(build) ?? new Set()).add(ref))
    const likes: Likes = new Map()
    await Promise.all(
      [...byBuild].map(async ([number, set]) => {
        const refs = [...set]
        const out = this.deps.out(project, item.id, number)
        const answer = out === null ? null : await this.call(project, item, kind, refs, { number, out }, to)
        for (const ref of refs) likes.set(keyOf({ ref, build: number }), answer?.[ref] ?? null)
      })
    )
    return likes
  }

  /** One call of the kind's `carry`; null for one that threw, took too long or answered no record of refs of the item. */
  private async call(project: ProjectInfo, item: ItemInfo, kind: KindDef, refs: Ref[], from: CheckBuild, to: CheckBuild): Promise<Record<Ref, Ref | null> | null> {
    const timed = new AbortController()
    const failed = (why: string): null => {
      this.log(`the refs of ${item.id} from #${from.number} were not carried to #${to.number}: ${why}`)
      return null
    }
    try {
      const asked = (async () => kind.carry!([...refs], { ...item }, { project: { ...project }, from, to: { ...to }, signal: timed.signal }))()
      const done = await within(asked, CARRY_TIMEOUT_MS)
      if (!done) {
        timed.abort()
        return failed(`carry did not answer in ${CARRY_TIMEOUT_MS / 1000} s`)
      }
      const answer: unknown = done.value
      const isRecord = typeof answer === 'object' && answer !== null && !Array.isArray(answer)
      if (!isRecord) return failed('carry did not answer a record')
      const wrong = Object.values(answer).some((like) => like !== null && like !== undefined && (typeof like !== 'string' || parseRef(like)?.item !== item.id))
      if (wrong) return failed(`carry answered what is no ref of ${item.id}`)
      // Its own keys alone: a ref it left out has no like.
      return Object.fromEntries(Object.entries(answer)) as Record<Ref, Ref | null>
    } catch (e) {
      return failed(said(e))
    }
  }

  /** Writes what came of an entry's refs. With one that has no like, the check stays as it is, and says which. */
  private async carryCheck(project: ProjectInfo, item: ItemInfo, { entry, refs }: HeldCheck, like: (one: HeldRef) => Ref | null, to: number): Promise<void> {
    const gone = refs.find((one) => like(one) === null)
    const of = entry.of!
    if (gone) {
      await this.deps.brief.carry(project.id, entry.id, entry.check, { check: entry.check, of, lost: { ref: gone.ref, from: gone.build, to } })
      return
    }
    const likes = new Map(refs.map((one) => [one.ref, like(one)!]))
    const keys = entry.check.test === 'toolkit' ? refKeys(this.deps.check(item.toolkit, entry.check.check)) : []
    const check = withRefs(entry.check, keys, (ref) => likes.get(ref) ?? ref)
    const now = Object.fromEntries([
      ...Object.entries(of).filter(([ref]) => !likes.has(ref)),
      ...[...likes.values()].map((ref) => [ref, to] as const)
    ])
    await this.deps.brief.carry(project.id, entry.id, entry.check, { check, of: now, carried: { from: refs[0].build, to } })
  }

  /** Whether the kind says this lasts. False with nothing to say so, as `Builds.lasts`. */
  private lasts(kind: KindDef | undefined, rest: string): boolean {
    try {
      return kind?.lasting?.(rest) === true
    } catch (e) {
      this.log(`whether ${rest} lasts could not be told: ${said(e)}`)
      return false
    }
  }

  private log(line: string): void {
    this.deps.log?.(line)
  }
}
