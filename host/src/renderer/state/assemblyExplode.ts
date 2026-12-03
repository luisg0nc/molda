// The Assembly's explode: one switch with an amount, which moves each item that stands by itself out from the middle of
// those, and what stands on it with it. It is the window's, kept for the run and for each project, and is no scene
// control (those are an item's). A picture MOLDA takes for itself (`bare`) never has it. The host moves items and
// knows nothing of an item's parts: those are its toolkit's, which has its own Explode as a tool.

import type { Frame, Vec3 } from '@molda/sdk'
import type { ItemState } from '../../shared/items'
import { placedFor } from '../../shared/place'

export interface Explode {
  on: boolean
  /** From 0 to 1: how much of its distance from the middle an item is moved out by. */
  amount: number
}

/** What it is as the Assembly begins: off, and half way when it is turned on. */
export const EXPLODE_AT_FIRST: Explode = Object.freeze({ on: false, amount: 0.5 })

const kept = new Map<string, Explode>()
const listeners = new Set<() => void>()

/**
 * The items as the Assembly draws them: those that stand by themselves moved out from the middle of their places (the
 * mean of them), each by its distance from it times the amount, and each follower by what the item it stands on is
 * moved by. The same list when nothing moves. An item with no place is not moved, and one on the middle stays.
 */
export function explodedItems(items: ItemState[], { on, amount }: Explode): ItemState[] {
  if (!on || amount === 0) return items
  const alone = items.filter((item) => item.frame && !item.placedWith)
  if (alone.length === 0) return items
  const middle = [0, 1, 2].map((axis) => alone.reduce((sum, item) => sum + item.frame!.position[axis]!, 0) / alone.length)
  const by = (root: ItemState): Vec3 => [0, 1, 2].map((axis) => (root.frame!.position[axis]! - middle[axis]!) * amount) as Vec3
  return items.map((item) => {
    const { frame } = item
    if (!frame) return item
    const root = placedFor(items, item)
    if (!root.frame) return item
    const [dx, dy, dz] = by(root)
    const moved: Frame = { position: [frame.position[0] + dx, frame.position[1] + dy, frame.position[2] + dz], rotation: [...frame.rotation] }
    return { ...item, frame: moved }
  })
}

export const assemblyExplode = {
  of: (projectId: string): Explode => kept.get(projectId) ?? EXPLODE_AT_FIRST,
  set(projectId: string, change: Partial<Explode>): void {
    const was = assemblyExplode.of(projectId)
    const amount = change.amount === undefined || Number.isNaN(change.amount) ? was.amount : Math.min(1, Math.max(0, change.amount))
    const next: Explode = { on: change.on ?? was.on, amount }
    if (next.on === was.on && next.amount === was.amount) return
    kept.set(projectId, next)
    for (const listener of [...listeners]) listener()
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
  }
}
