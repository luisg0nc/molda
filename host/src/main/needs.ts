// What an item needs, as its kind says of one good build (`KindDef.needs`), for `host.items.needs`. A kind's code is the
// toolkit's own, so what it answers is held to the limits of `shared/needs.ts`, and an answer that comes after its asker
// has gone on (the limit, the toolkit's release, the project's close) is dropped. Only answers are kept, by project, item,
// build and the toolkit's loaded version; a refusal is asked again next time.

import type { BuildRecord, CheckBuild, ItemInfo, ItemNeeds, KindDef } from '@molda/sdk'
import { MOST_NEEDS_KEPT, NEEDS_TIMEOUT_MS, readNeeds } from '../shared/needs'
import type { ProjectInfo } from '../shared/project'
import { said, within } from '../shared/within'
import { MOST_RECORDS } from './builds/records'

export interface NeedsDeps {
  /** The item and its kind, or why there is none to ask. */
  find(project: ProjectInfo, itemId: string): Promise<{ item: ItemInfo; kind: KindDef } | { problem: string }>
  /** The newest good build of the item, or the one numbered, as a CheckBuild; or why there is none, in words. */
  good(project: ProjectInfo, itemId: string, number?: number): CheckBuild | { problem: string }
  toolkitName(id: string): string
  toolkitVersion(id: string): string | undefined
  log?(toolkit: string, line: string): void
  /** From when a call starts: the limit of the Timeouts table. */
  timeoutMs?: number
}

/** What the builds of the open project say, for `goodBuild`. */
export interface NeedsBuilds {
  latest(itemId: string, most: number): BuildRecord[]
  out(itemId: string, number: number): string | null
}

/** The newest good build of the item whose folder is there, or the one numbered: or why there is none, in words. */
export function goodBuild(builds: NeedsBuilds, itemId: string, number?: number): CheckBuild | { problem: string } {
  if (number === undefined) {
    const record = builds.latest(itemId, MOST_RECORDS + 1).find((one) => one.status === 'ok')
    const out = record ? builds.out(itemId, record.number) : null
    return record && out !== null ? { number: record.number, out } : { problem: `${itemId} has no good build yet.` }
  }
  const record = Number.isSafeInteger(number) ? builds.latest(itemId, MOST_RECORDS + 1).find((one) => one.number === number) : undefined
  const out = record?.status === 'ok' && record.kept ? builds.out(itemId, number) : null
  return out === null ? { problem: `#${number} of ${itemId} is not a good build that is kept.` } : { number, out }
}

/** An answer, kept, and what ends it. */
interface Held {
  toolkit: string
  projectId: string
  stop: AbortController
  answer: Promise<ItemNeeds | null>
  /** It has answered, or been refused: it is no longer under way. */
  settled: boolean
}

export class NeedsDesk {
  /** In the order they were made, so that the oldest is the first. */
  private readonly kept = new Map<string, Held>()
  /** When a project was closed and a toolkit released last, by a count, for an ask that was finding its item. */
  private readonly endedAt = new Map<string, number>()
  private ends = 0

  constructor(private readonly deps: NeedsDeps) {}

  /**
   * What the item needs of one of its good builds, as its kind says; null for a kind with no `needs`. Rejects, in words
   * naming the item. Two asks of one key at once share one call.
   */
  async ask(project: ProjectInfo, itemId: string, build?: number): Promise<ItemNeeds | null> {
    const since = this.ends
    const found = await this.deps.find(project, itemId)
    if ('problem' in found) throw new Error(`${itemId} is not ready to say what it needs: ${found.problem}.`)
    const { item, kind } = found
    // Closed or released while it was being found: that end could not name this ask, and nothing would stop its call.
    if (Math.max(this.endedAt.get(`project:${project.id}`) ?? 0, this.endedAt.get(`toolkit:${item.toolkit}`) ?? 0) > since) {
      throw new Error(`${this.deps.toolkitName(item.toolkit)} was unloaded, or its project closed, while it said what ${itemId} needs.`)
    }
    if (typeof kind.needs !== 'function') return null
    const good = this.deps.good(project, itemId, build)
    if ('problem' in good) throw new Error(good.problem)
    const key = JSON.stringify([project.id, itemId, good.number, this.deps.toolkitVersion(item.toolkit) ?? ''])
    let held = this.kept.get(key)
    if (!held) {
      held = this.start(key, project, item, kind, good)
      this.kept.set(key, held)
      // The oldest that is no longer under way: one that is has to stay where a release or a close finds it.
      for (const [old, one] of this.kept) {
        if (this.kept.size <= MOST_NEEDS_KEPT) break
        if (one.settled) this.kept.delete(old)
      }
    }
    // A copy, so that what a toolkit does with its answer changes nothing that is kept.
    return structuredClone(await held.answer)
  }

  /** The toolkit is released: its calls under way are told to stop, and its answers are dropped. */
  release(toolkit: string): void {
    this.endedAt.set(`toolkit:${toolkit}`, ++this.ends)
    this.end((held) => held.toolkit === toolkit, 'released')
  }

  /** The project is closed: the same for what was asked of its items. */
  closed(projectId: string): void {
    this.endedAt.set(`project:${projectId}`, ++this.ends)
    this.end((held) => held.projectId === projectId, 'closed')
  }

  private end(of: (held: Held) => boolean, why: 'released' | 'closed'): void {
    for (const [key, held] of [...this.kept]) {
      if (!of(held)) continue
      this.kept.delete(key)
      held.stop.abort(why)
    }
  }

  private log(toolkit: string, line: string): void {
    try {
      this.deps.log?.(toolkit, line)
    } catch (e) {
      console.error(e)
    }
  }

  private start(key: string, project: ProjectInfo, item: ItemInfo, kind: KindDef, build: CheckBuild): Held {
    const held: Held = { toolkit: item.toolkit, projectId: project.id, stop: new AbortController(), answer: undefined as never, settled: false }
    held.answer = this.call(held, project, item, kind, build).then(
      (answer) => ((held.settled = true), answer),
      (e: unknown) => {
        held.settled = true
        // Only answers are kept: this one's place is another's if the key was made again meanwhile.
        if (this.kept.get(key) === held) this.kept.delete(key)
        throw e
      }
    )
    return held
  }

  private async call(held: Held, project: ProjectInfo, item: ItemInfo, kind: KindDef, build: CheckBuild): Promise<ItemNeeds | null> {
    const wording = this.deps.toolkitName(item.toolkit)
    const limit = this.deps.timeoutMs ?? NEEDS_TIMEOUT_MS
    const time = new AbortController()
    const signal = AbortSignal.any([held.stop.signal, time.signal])
    const gone = (): Error => new Error(`${wording} was unloaded, or its project closed, while it said what ${item.id} needs.`)
    const ended = new Promise<never>((_, reject) => held.stop.signal.addEventListener('abort', () => reject(gone()), { once: true }))
    let done: { value: unknown } | null
    let read: ReturnType<typeof readNeeds> = null
    try {
      done = await Promise.race([within((async () => kind.needs!(item, { project: { ...project }, build: { ...build }, signal }))(), limit), ended])
      if (done && !held.stop.signal.aborted) {
        // Inside the same refusal: what a toolkit answers may throw as it is read, a getter or a proxy.
        let lasting: ((rest: string) => boolean) | undefined
        if (typeof kind.lasting === 'function') lasting = (rest) => kind.lasting!(rest)
        read = readNeeds(done.value, item.id, lasting)
      }
    } catch (e) {
      if (held.stop.signal.aborted) throw gone()
      this.log(item.toolkit, `what ${item.id} needs could not be said: ${said(e)}`)
      throw new Error(`${wording} could not say what ${item.id} needs: ${said(e)}`)
    }
    if (!done) {
      time.abort()
      this.log(item.toolkit, `what ${item.id} needs was not said within ${limit / 1000} s`)
      throw new Error(`${wording} did not say what ${item.id} needs within ${limit / 1000} s.`)
    }
    if (held.stop.signal.aborted) throw gone()
    if (read === null) {
      this.log(item.toolkit, `what ${item.id} needs was no list`)
      throw new Error(`${wording} answered what is no list of needs for ${item.id}.`)
    }
    return { build: build.number, needs: read.needs, ...(read.leftOut > 0 ? { leftOut: read.leftOut } : {}) }
  }
}
