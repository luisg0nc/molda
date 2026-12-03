// Making a link on the Map, the part of it that is arithmetic and words: the cable that follows the pointer out of a
// card, and what "Link to…" lists.

import type { ItemState } from '../../../shared/items'
import { found } from '../pickerList'
import type { Point } from './geometry'
import type { View } from './view'

/** Where a point of the window is on the board, whose box starts at `box`, seen as `view` has it. */
export const worldPoint = (at: Point, box: { left: number; top: number }, view: View): Point => ({
  x: (at.x - box.left - view.x) / view.zoom,
  y: (at.y - box.top - view.y) / view.zoom
})

/** The least a dragged cable runs level from its card before it turns to the pointer. */
const LEAST_RUN = 48

/** The cable as it is dragged: out of its card to the right, whatever side the pointer is on. */
export function livePath(from: Point, to: Point): string {
  const run = Math.max(LEAST_RUN, Math.abs(to.x - from.x) / 2)
  return `M ${from.x} ${from.y} C ${from.x + run} ${from.y}, ${to.x - run} ${to.y}, ${to.x} ${to.y}`
}

/** What is said while a cable is dragged: what a drop here would do. */
export const dragWords = (from: string, over: string | null): string =>
  `${over === null ? `Drop on another card to link ${from} to it.` : `Drop on ${over} to link ${from} to it.`} Esc or a drop on bare board cancels.`

/** The items "Link to…" lists: every other one, in the project's order, that has each word typed in its id or kind. */
export function linkTargets(items: readonly ItemState[], from: string, typed: string): ItemState[] {
  const words = typed.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return items.filter((item) => item.id !== from && found(item, words))
}
