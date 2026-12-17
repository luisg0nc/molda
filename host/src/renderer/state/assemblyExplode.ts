// The Assembly's explode: one switch with an amount and a way, which moves each item that stands by itself out from the
// middle of those (or along one axis only), and what stands on it with it. It is the window's, kept for the run and for
// each project, and is no scene control (those are an item's). The scene draws each item moved (`Scene.setItemMoves`),
// and everything that reads where an item stands reads its frame, where it is. A picture MOLDA takes for itself (`bare`)
// never has it. An item's parts are moved apart on its own page (`partsExplode.ts`).

import type { Frame, Vec3 } from '@molda/sdk'
import type { ItemState } from '../../shared/items'
import { placedFor } from '../../shared/place'
import { EXPLODE_WAYS, type ExplodeWay } from './partsExplode'

/** Out from the middle, or along one axis of the project only: the ways of an item's parts too. */
export type { ExplodeWay }

export interface Explode {
  on: boolean
  /** From 0 to 1: how much of its distance from the middle an item is moved out by. */
  amount: number
  way: ExplodeWay
}

/** What it is as the Assembly begins: off, and half way from the middle when it is turned on. */
export const EXPLODE_AT_FIRST: Explode = Object.freeze({ on: false, amount: 0.5, way: 'middle' })

const kept = new Map<string, Explode>()
const listeners = new Set<() => void>()

/** Which axes a way moves along. */
export const axesOf = (way: ExplodeWay): readonly (0 | 1 | 2)[] => (way === 'middle' ? [0, 1, 2] : [({ x: 0, y: 1, z: 2 } as const)[way]])

/**
 * How far each item is drawn from where it stands: those that stand by themselves out from the middle of their places
 * (the mean of them), each by its distance from it times the amount, along the way's axes, and each follower by what the
 * item it stands on is moved by. Empty when nothing moves. An item with no place is not moved, and one on the middle
 * stays.
 */
export function explodeMoves(items: readonly ItemState[], { on, amount, way }: Explode): Record<string, Vec3> {
  if (!on || amount === 0) return {}
  const alone = items.filter((item) => item.frame && !item.placedWith)
  if (alone.length === 0) return {}
  const middle = [0, 1, 2].map((axis) => alone.reduce((sum, item) => sum + item.frame!.position[axis]!, 0) / alone.length)
  const axes = axesOf(way)
  const by = (root: ItemState): Vec3 => [0, 1, 2].map((axis) => (axes.includes(axis as 0 | 1 | 2) ? (root.frame!.position[axis]! - middle[axis]!) * amount : 0)) as Vec3
  const moves: Record<string, Vec3> = {}
  for (const item of items) {
    if (!item.frame) continue
    const root = placedFor(items as ItemState[], item)
    if (!root.frame) continue
    const move = by(root)
    if (move.some((n) => n !== 0)) moves[item.id] = move
  }
  return moves
}

/** The items as the Assembly draws them, each frame moved as `explodeMoves` says: for a picture. The same list when nothing moves. */
export function explodedItems(items: ItemState[], explode: Explode): ItemState[] {
  const moves = explodeMoves(items, explode)
  if (Object.keys(moves).length === 0) return items
  return items.map((item) => {
    const move = Object.hasOwn(moves, item.id) ? moves[item.id]! : null
    if (!move || !item.frame) return item
    const { position, rotation } = item.frame
    const moved: Frame = { position: [position[0] + move[0], position[1] + move[1], position[2] + move[2]], rotation: [...rotation] }
    return { ...item, frame: moved }
  })
}

export const assemblyExplode = {
  of: (projectId: string): Explode => kept.get(projectId) ?? EXPLODE_AT_FIRST,
  set(projectId: string, change: Partial<Explode>): void {
    const was = assemblyExplode.of(projectId)
    const amount = change.amount === undefined || Number.isNaN(change.amount) ? was.amount : Math.min(1, Math.max(0, change.amount))
    const way = change.way !== undefined && EXPLODE_WAYS.includes(change.way) ? change.way : was.way
    const next: Explode = { on: change.on ?? was.on, amount, way }
    if (next.on === was.on && next.amount === was.amount && next.way === was.way) return
    kept.set(projectId, next)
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
