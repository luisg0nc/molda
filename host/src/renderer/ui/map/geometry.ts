// What the Map's layout and its router both measure with. All in px of the board's own frame, before any zoom.

import type { Point } from '../kit/wirePath'

export type { Point }

/** The pitch of the pegboard's dots (`--grid`): they lie where x and y are both its multiples. */
export const GRID = 24

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** The nearest dot. */
export const snap = (value: number): number => Math.round(value / GRID) * GRID

export const centre = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

export interface Placing {
  /** Where its start would be, alone. */
  want: number
  /** How much of the line it takes. */
  size: number
}

/**
 * Places boxes along a line, in the order given, each as near the start it wants as the others let it, `gap` or more
 * apart: those that would overlap stand as one block, about where each would. Held within `low` and `high` where the
 * block fits there. Each block starts on a dot.
 */
export function spread(list: readonly Placing[], gap: number, low = -Infinity, high = Infinity): number[] {
  const blocks: Array<{ sum: number; count: number; length: number; sizes: number[] }> = []
  const startOf = (block: { sum: number; count: number; length: number }): number => Math.max(low, Math.min(block.sum / block.count, high - block.length))
  for (const one of list) {
    let block = { sum: one.want, count: 1, length: one.size, sizes: [one.size] }
    for (let before = blocks.at(-1); before && startOf(before) + before.length + gap > startOf(block); before = blocks.at(-1)) {
      blocks.pop()
      const shift = before.length + gap
      block = { sum: before.sum + block.sum - block.count * shift, count: before.count + block.count, length: shift + block.length, sizes: [...before.sizes, ...block.sizes] }
    }
    blocks.push(block)
  }
  return blocks.flatMap((block) => {
    let at = snap(startOf(block))
    return block.sizes.map((size) => {
      const here = at
      at += size + gap
      return here
    })
  })
}
