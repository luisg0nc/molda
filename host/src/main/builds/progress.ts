// What each running build says it is doing (`BuildContext.progress`): the newest line and how far it is, held in memory
// until the build ends. Who listens is told of an item at most 4 times a second, the last of what was said among them.

import type { BuildState } from '@molda/sdk'

/** The most characters kept of a line. */
export const PROGRESS_LINE_LIMIT = 200
/** The least between two times an item is told of. */
export const PROGRESS_EVERY_MS = 250

type Noted = NonNullable<BuildState['progress']>

interface Held {
  number: number
  noted: Noted
  toldAt: number
  /** Set while what was noted last waits to be told. */
  waiting?: ReturnType<typeof setTimeout>
}

const keyOf = (projectId: string, item: string): string => `${projectId}/${item}`

export class BuildProgress {
  private readonly held = new Map<string, Held>()

  constructor(private readonly told: (projectId: string, item: string) => void = () => {}) {}

  /**
   * A line of the item's build of this number, and how far it is, 0 to 1. A line that is no text, or an empty one, is
   * passed over. Whether the build still runs is for who calls to see to.
   */
  note(projectId: string, item: string, number: number, line: string, fraction?: number): void {
    // From a toolkit, which may hand over anything.
    if (typeof line !== 'string') return
    const whole = line.replace(/\s+/g, ' ').trim()
    if (!whole) return
    const said = whole.length > PROGRESS_LINE_LIMIT ? `${whole.slice(0, PROGRESS_LINE_LIMIT - 1)}…` : whole
    const key = keyOf(projectId, item)
    let held = this.held.get(key)
    if (held && held.number !== number) {
      this.clear(projectId, item)
      held = undefined
    }
    const noted: Noted = {
      line: said,
      ...(typeof fraction === 'number' && Number.isFinite(fraction) ? { fraction: Math.min(1, Math.max(0, fraction)) } : {}),
      since: held?.noted.line === said ? held.noted.since : new Date().toISOString()
    }
    if (!held) this.held.set(key, (held = { number, noted, toldAt: -Infinity }))
    held.noted = noted
    if (held.waiting !== undefined) return
    const wait = held.toldAt + PROGRESS_EVERY_MS - Date.now()
    if (wait <= 0) return this.tell(projectId, item, held)
    held.waiting = setTimeout(() => {
      held.waiting = undefined
      this.tell(projectId, item, held)
    }, wait)
  }

  /** The newest of what was noted of the item's build; undefined for nothing. */
  of(projectId: string, item: string): Noted | undefined {
    const held = this.held.get(keyOf(projectId, item))
    return held && { ...held.noted }
  }

  /** The item's build has ended. */
  clear(projectId: string, item: string): void {
    const key = keyOf(projectId, item)
    clearTimeout(this.held.get(key)?.waiting)
    this.held.delete(key)
  }

  private tell(projectId: string, item: string, held: Held): void {
    held.toldAt = Date.now()
    this.told(projectId, item)
  }
}
