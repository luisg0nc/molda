// Which items have a place in the Assembly. An item with no frame is not placed: it is not drawn there. Here is where
// Place puts one, what the Assembly says with nothing in it, and what Claude is told of those not placed. Pure.

import { type Frame, frameMatrix, ORIGIN, type Vec3 } from '@molda/sdk'
import { toolName } from './app'
import type { ItemState } from './items'

/** The room Place leaves between what is placed and what it places, in mm. */
export const PLACE_GAP = 10
/** The most items named of those that are not placed. */
const MOST_NAMED = 10

/** A box with its sides along the axes, in mm. */
export interface Box {
  min: Vec3
  max: Vec3
}

/** The box, in the project, of what a placed item draws, given its box in its own frame; its place alone for nothing. */
export function boxAt(own: Box | null, frame: Frame): Box {
  if (!own) return { min: [...frame.position], max: [...frame.position] }
  const m = frameMatrix(frame)
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => {
    const [x, y, z] = [0, 1, 2].map((axis) => ((n >> axis) & 1 ? own.max : own.min)[axis]!) as Vec3
    // Column-major, as the SDK's matrix is.
    return [0, 1, 2].map((row) => m[row]! * x + m[4 + row]! * y + m[8 + row]! * z + m[12 + row]!) as Vec3
  })
  const along = (pick: (...values: number[]) => number): Vec3 => [0, 1, 2].map((axis) => pick(...corners.map((one) => one[axis]!))) as Vec3
  return { min: along(Math.min), max: along(Math.max) }
}

/** Up to the next thousandth of a mm; what a float is off by is no thousandth. */
const upToMicron = (value: number): number => Math.ceil(value * 1000 - 1e-6) / 1000

/**
 * Where Place puts an item: along +X, past what is placed by the gap, by the near side of its own box (`own`, in its
 * frame; null for an item that draws nothing, which counts as its origin). The origin when nothing is placed.
 */
export function besidePlaced(placed: readonly Box[], own: Box | null): Frame {
  if (placed.length === 0) return { position: [...ORIGIN.position], rotation: [...ORIGIN.rotation] }
  const edge = Math.max(...placed.map((one) => one.max[0]))
  return { position: [upToMicron(edge + PLACE_GAP - (own?.min[0] ?? 0)), 0, 0], rotation: [0, 0, 0] }
}

/**
 * Whether the Assembly draws a placed item, given what the person switched there (by item id): as they switched it, or
 * as it begins, which draws every one but those that stand on another and the references.
 */
export const drawnInAssembly = (item: ItemState, switched: ReadonlyMap<string, boolean>): boolean =>
  switched.get(item.id) ?? (!item.placedWith && item.reference !== true)

/**
 * Whether the person switched a placed item off there, which Show all takes back. An item that stands on another and a
 * reference begin off: they are not switched off until the person switches them, so they are none.
 */
export const switchedOffBy = (item: ItemState, switched: ReadonlyMap<string, boolean>): boolean =>
  item.frame !== null && !item.placedWith && switched.get(item.id) === false

/**
 * Whether an item waits for a place in the Assembly: it has none, it does not stand on another, and its kind draws
 * something (`KindDef.drawsNothing`). Every list of the items not placed asks this.
 */
export const awaitsPlace = (item: ItemState): boolean => !item.frame && !item.placedWith && !item.drawsNothing

/**
 * The items the Assembly draws, with what the person switched there, and those it lists as not placed yet. One that
 * stands on another is never listed as not placed, nor is one whose kind draws nothing, which is in neither list.
 */
export const assemblyOf = (items: ItemState[], switched: ReadonlyMap<string, boolean> = new Map()): { placed: ItemState[]; unplaced: ItemState[] } => ({
  placed: items.filter((item) => item.frame && !item.drawsNothing && drawnInAssembly(item, switched)),
  unplaced: items.filter(awaitsPlace)
})

/** The item that is placed for this one: itself, or the one it stands on through as many as there are. */
export function placedFor(items: ItemState[], item: ItemState): ItemState {
  // Main names no circle.
  const other = item.placedWith ? items.find((one) => one.id === item.placedWith) : undefined
  return other ? placedFor(items, other) : item
}

/** The line in the place of the Assembly's scene while nothing is placed; null when something is. */
export function assemblyEmptyLine(placed: number, built: boolean): string | null {
  if (placed > 0) return null
  return built ? 'Nothing is placed yet.' : 'Nothing is placed or built yet.'
}

/** What Claude is told of the items that are not placed; '' when all are. */
export function unplacedLine(ids: readonly string[]): string {
  if (ids.length === 0) return ''
  const more = ids.length - MOST_NAMED
  const named = `${ids.slice(0, MOST_NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
  return `Not placed in the Assembly yet: ${named}. ${toolName('item_place')} places one.`
}
