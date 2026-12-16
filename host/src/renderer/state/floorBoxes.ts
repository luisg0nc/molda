// Compare's two sides stand on one floor: each says the box of what it draws, and lays its floor under both, so that the
// two have one height and one step. For the run, in this window.

import type { FloorBox } from '../scene/Scene'

export type Side = 'from' | 'to'

const boxes = new Map<Side, FloorBox | null>()
const listeners = new Set<() => void>()

export const floorBoxes = {
  /** What one side draws, or null for nothing. */
  set(side: Side, box: FloorBox | null): void {
    if (boxes.get(side) === box) return
    boxes.set(side, box)
    for (const listener of [...listeners]) listener()
  },
  /** What the other side draws. */
  other(side: Side): FloorBox | null {
    return boxes.get(side === 'from' ? 'to' : 'from') ?? null
  },
  /** A side that goes says nothing more. */
  forget(side: Side): void {
    floorBoxes.set(side, null)
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    boxes.clear()
    listeners.clear()
  }
}
