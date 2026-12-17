// The Explode of an item's own view: its parts moved apart along a way, by an amount. It is the window's, for the run, by
// project and item, and written to no file. It moves the parts through the item's `SceneControls.offsets`, which every
// picture and the agent see too.

export type ExplodeWay = 'middle' | 'x' | 'y' | 'z'

export interface PartsExplode {
  on: boolean
  way: ExplodeWay
  /** From 0 to 1. */
  amount: number
}

export const PARTS_EXPLODE_AT_FIRST: PartsExplode = Object.freeze({ on: false, way: 'middle', amount: 0.5 })

const kept = new Map<string, Map<string, PartsExplode>>()
const listeners = new Set<() => void>()

export const partsExplode = {
  of: (projectId: string, item: string): PartsExplode => kept.get(projectId)?.get(item) ?? PARTS_EXPLODE_AT_FIRST,

  set(projectId: string, item: string, change: Partial<PartsExplode>): void {
    const was = partsExplode.of(projectId, item)
    const amount = change.amount === undefined || Number.isNaN(change.amount) ? was.amount : Math.min(1, Math.max(0, change.amount))
    const next: PartsExplode = { on: change.on ?? was.on, way: change.way ?? was.way, amount }
    if (next.on === was.on && next.way === was.way && next.amount === was.amount) return
    let items = kept.get(projectId)
    if (!items) kept.set(projectId, (items = new Map()))
    items.set(item, next)
    for (const listener of [...listeners]) listener()
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },

  forget(projectId: string): void {
    if (kept.delete(projectId)) for (const listener of [...listeners]) listener()
  },

  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
  }
}
