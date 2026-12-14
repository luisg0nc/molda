// The line of an item's card on the Map, as its kind says (`KindDef.cardLine`). The host asks, at set moments, and a
// kind never pushes: so asks of one item never overlap, a reason that comes during an ask makes one more ask after it,
// and what a toolkit answers is held to the limits below. A line is kept in memory by project and item, and told only
// when it is another; an answer that comes after its asker has gone on (the limit, the toolkit's release, the
// project's close) is dropped.

import type { ItemInfo, KindDef, ProjectRef } from '@molda/sdk'
import { said, within } from '../shared/within'

/** The most characters of a line, the last being `…` where it was cut. */
export const CARD_LINE_LIMIT = 60
/** From when the kind is asked: `signal` aborts then, and there is no line. */
export const CARD_LINE_TIMEOUT_MS = 2_000

/** What a kind answered as one line of at most `CARD_LINE_LIMIT` characters; null for what is no text, or is empty. */
export function oneCardLine(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const line = value.replace(/\s+/g, ' ').trim()
  if (line === '') return null
  const chars = [...line]
  return chars.length > CARD_LINE_LIMIT ? `${chars.slice(0, CARD_LINE_LIMIT - 1).join('')}…` : line
}

export interface CardLinesDeps {
  /** The item and its kind, of the open project, if it is ready and its toolkit on; null else. */
  find(projectId: string, itemId: string): Promise<{ project: ProjectRef; item: ItemInfo; kind: KindDef } | null>
  log(toolkit: string, line: string): void
  /** From when a kind is asked: the limit of the Timeouts table. */
  timeoutMs?: number
}

/** An item's asks, from the first to the last one that came while it ran. */
interface Running {
  projectId: string
  itemId: string
  /** Known once the item is found. */
  toolkit?: string
  stop: AbortController
  again: boolean
}

export class CardLines {
  private readonly lines = new Map<string, { projectId: string; itemId: string; toolkit: string; line: string }>()
  private readonly running = new Map<string, Running>()
  private readonly runs = new Set<Promise<void>>()
  private readonly listeners = new Set<(projectId: string, itemId: string) => void>()
  private readonly logged = new Set<string>()
  /** When each toolkit was last released, by a count of releases, for an ask that had not found its toolkit yet. */
  private readonly releasedAt = new Map<string, number>()
  private releases = 0

  constructor(private readonly deps: CardLinesDeps) {}

  /** Asks the kind again: one runs at a time for an item, and one more follows what came while it ran. */
  ask(projectId: string, itemId: string): void {
    const key = keyOf(projectId, itemId)
    const under = this.running.get(key)
    if (under) {
      under.again = true
      return
    }
    const run: Running = { projectId, itemId, stop: new AbortController(), again: false }
    this.running.set(key, run)
    const done = this.loop(key, run)
      .catch((e: unknown) => console.error(e))
      .finally(() => {
        this.runs.delete(done)
        if (this.running.get(key) === run) this.running.delete(key)
      })
    this.runs.add(done)
  }

  /** The item's line; undefined for none. */
  of(projectId: string, itemId: string): string | undefined {
    return this.lines.get(keyOf(projectId, itemId))?.line
  }

  /** Told when an item's kept line is another, gone or new. */
  onChange(fn: (projectId: string, itemId: string) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** The toolkit is released: its asks under way are told to stop, and its lines are dropped. */
  release(toolkit: string): void {
    this.releasedAt.set(toolkit, ++this.releases)
    for (const [key, run] of [...this.running]) {
      if (run.toolkit !== toolkit) continue
      this.running.delete(key)
      run.stop.abort('released')
    }
    for (const key of [...this.logged]) if (key.startsWith(`${toolkit}\0`)) this.logged.delete(key)
    this.drop((one) => one.toolkit === toolkit)
  }

  /** The project is closed: the same for its items, and nobody is told, since nothing shows them. */
  closed(projectId: string): void {
    for (const [key, run] of [...this.running]) {
      if (run.projectId !== projectId) continue
      this.running.delete(key)
      run.stop.abort('closed')
    }
    for (const [key, one] of [...this.lines]) if (one.projectId === projectId) this.lines.delete(key)
  }

  /** Of the open project, the items that stay: the others have left `molda.json` or their toolkit is off, and lose their lines. */
  keep(projectId: string, stays: (itemId: string, toolkit: string) => boolean): void {
    for (const [key, run] of [...this.running]) {
      if (run.projectId !== projectId || run.toolkit === undefined || stays(run.itemId, run.toolkit)) continue
      this.running.delete(key)
      run.stop.abort('gone')
    }
    this.drop((one) => one.projectId === projectId && !stays(one.itemId, one.toolkit))
  }

  /** For tests: nothing runs. */
  async settled(): Promise<void> {
    while (this.runs.size > 0) await Promise.all([...this.runs])
  }

  private drop(which: (one: { projectId: string; itemId: string; toolkit: string }) => boolean): void {
    const gone: Array<[string, string]> = []
    for (const [key, one] of [...this.lines]) {
      if (!which(one)) continue
      this.lines.delete(key)
      gone.push([one.projectId, one.itemId])
    }
    for (const [projectId, itemId] of gone) this.tell(projectId, itemId)
  }

  private tell(projectId: string, itemId: string): void {
    for (const listener of this.listeners) {
      try {
        listener(projectId, itemId)
      } catch (e) {
        console.error(e)
      }
    }
  }

  private log(toolkit: string, kind: string, line: string): void {
    const key = `${toolkit}\0${kind}`
    if (this.logged.has(key)) return
    this.logged.add(key)
    try {
      this.deps.log(toolkit, line)
    } catch (e) {
      console.error(e)
    }
  }

  private async loop(key: string, run: Running): Promise<void> {
    do {
      run.again = false
      await this.once(key, run)
    } while (run.again && !run.stop.signal.aborted)
  }

  private async once(key: string, run: Running): Promise<void> {
    const { projectId, itemId, stop } = run
    const since = this.releases
    const found = await this.deps.find(projectId, itemId).catch((e: unknown) => (console.error(e), null))
    if (stop.signal.aborted) return
    if (found) {
      run.toolkit = found.item.toolkit
      // Released while it was being found: that release could not name this ask.
      if ((this.releasedAt.get(found.item.toolkit) ?? 0) > since) return
    }
    const kind = found?.kind
    if (!found || typeof kind?.cardLine !== 'function') {
      this.set(key, run, found?.item.toolkit, null)
      return
    }
    const { item } = found
    const limit = this.deps.timeoutMs ?? CARD_LINE_TIMEOUT_MS
    const time = new AbortController()
    const signal = AbortSignal.any([stop.signal, time.signal])
    const wording = `the card line of ${item.id}`
    let line: string | null = null
    try {
      const done = await within((async () => kind.cardLine!({ ...item }, { project: { ...found.project }, signal }))(), limit)
      if (!done) {
        time.abort()
        this.log(item.toolkit, kind.kind, `${wording} was not said within ${limit / 1000} s`)
      } else {
        line = oneCardLine(done.value)
        if (done.value !== null && typeof done.value !== 'string') this.log(item.toolkit, kind.kind, `${wording} was no text`)
      }
    } catch (e) {
      if (stop.signal.aborted) return
      this.log(item.toolkit, kind.kind, `${wording} could not be said: ${said(e)}`)
    }
    if (stop.signal.aborted) return
    this.set(key, run, item.toolkit, line)
  }

  /** Keeps the line, or none, and tells when that is another. */
  private set(key: string, run: Running, toolkit: string | undefined, line: string | null): void {
    const before = this.lines.get(key)
    if (line === null) {
      if (!before) return
      this.lines.delete(key)
    } else {
      if (before?.line === line) return
      this.lines.set(key, { projectId: run.projectId, itemId: run.itemId, toolkit: toolkit as string, line })
    }
    this.tell(run.projectId, run.itemId)
  }
}

const keyOf = (projectId: string, itemId: string): string => JSON.stringify([projectId, itemId])
