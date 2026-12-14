// How the Map's board is looked at: a zoom and a pan, as arithmetic. A point of the board is on the screen, in px of
// the board's element, at `point * zoom + (x, y)`.

import { MAX_ZOOM, MIN_ZOOM } from '../../../shared/mapZoom'
import { GRID, type Point, type Rect } from './geometry'

export { MAX_ZOOM, MIN_ZOOM }
/** What one press of "+" or "-" multiplies or divides the zoom by. */
export const ZOOM_STEP = 1.2
/** How far one press of an arrow key moves the board. */
export const PAN_STEP = 4 * GRID

/** No word on the board is drawn under this, in px of the screen. */
export const LEAST_TEXT = 10
/** The smallest words of a card in its full form, in its own px (`styles/map.css`). */
export const SMALLEST_TEXT = 12
/** Under this zoom they would be too small: a card and a tag take their short form, at a size that is not. */
export const FAR_UNDER = LEAST_TEXT / SMALLEST_TEXT
/** Under this one, the short form of a link's tag has room for one line of its name alone. */
export const FARTHER_UNDER = 0.4

/** What the controls in the corner take of the board's height. */
const CONTROLS = 52
/** The least of the drawing that stays in sight. */
const KEPT = 120
/** The room left round what is brought into sight. */
const ROUND = 48

export interface View {
  zoom: number
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** A zoom within what there is; one a hair off 100 %, as steps out and back in leave it, is 100 %. */
export const clampZoom = (zoom: number): number => (Math.abs(zoom - 1) < 1e-9 ? 1 : Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)))

const within = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The view, moved as little as keeps something of what is drawn (`bounds`) in sight. */
export function hold(view: View, bounds: Rect, room: Size): View {
  const axis = (at: number, from: number, size: number, space: number): number => {
    const kept = Math.min(KEPT, size * view.zoom, space)
    return within(at, kept - (from + size) * view.zoom, space - kept - from * view.zoom)
  }
  return { zoom: view.zoom, x: axis(view.x, bounds.x, bounds.width, room.width), y: axis(view.y, bounds.y, bounds.height, room.height) }
}

export const pan = (view: View, dx: number, dy: number, bounds: Rect, room: Size): View => hold({ ...view, x: view.x + dx, y: view.y + dy }, bounds, room)

/** At another zoom, what is at `at` on the screen staying there. */
export function zoomAt(view: View, zoom: number, at: Point, bounds: Rect, room: Size): View {
  const to = clampZoom(zoom)
  return hold({ zoom: to, x: at.x - ((at.x - view.x) / view.zoom) * to, y: at.y - ((at.y - view.y) / view.zoom) * to }, bounds, room)
}

/**
 * Where a board is first shown at a zoom: in the middle where it all fits; else with `head`, the first card the keys go
 * to, as near the middle as shows no bare board.
 */
export function place(zoom: number, bounds: Rect, room: Size, head?: Point): View {
  const to = clampZoom(zoom)
  const axis = (from: number, size: number, space: number, wanted: number | undefined): number => {
    if (size * to <= space) return (space - size * to) / 2 - from * to
    return within(space / 2 - (wanted ?? from) * to, space - (from + size) * to, -from * to)
  }
  return { zoom: to, x: axis(bounds.x, bounds.width, room.width, head?.x), y: axis(bounds.y, bounds.height, room.height - CONTROLS, head?.y) }
}

/** The zoom at which all of what is drawn shows, never over 100 %. */
export const fitZoom = (bounds: Rect, room: Size): number =>
  bounds.width > 0 && bounds.height > 0 ? clampZoom(Math.min(1, room.width / bounds.width, (room.height - CONTROLS) / bounds.height)) : 1

/** The view, moved as little as brings a rectangle of the board into sight; of one larger than the room, its start. */
export function reveal(view: View, rect: Rect, room: Size): View {
  const shift = (at: number, size: number, space: number): number => {
    if (at < ROUND) return ROUND - at
    return at + size > space - ROUND ? Math.max(ROUND - at, space - ROUND - at - size) : 0
  }
  return {
    zoom: view.zoom,
    x: view.x + shift(rect.x * view.zoom + view.x, rect.width * view.zoom, room.width),
    y: view.y + shift(rect.y * view.zoom + view.y, rect.height * view.zoom, room.height)
  }
}

/** The pitch of the pegboard's dots as they are drawn at a zoom: every other one is left out where they would crowd. */
export function pitchAt(zoom: number): number {
  let pitch = GRID * zoom
  while (pitch < GRID / 2) pitch *= 2
  return pitch
}

/**
 * The zoom a board on show has to take because the one kept for its project was set elsewhere, as by the project's
 * panel; null where nothing is to be done. `was` and `kept` are the kept one before and now, `shown` the board's. The
 * board's own changes are on show as they are kept, and the first read (`was` undefined) places a board that nobody
 * has moved, and leaves one that somebody has.
 */
export const zoomedElsewhere = (was: number | undefined, kept: number | undefined, shown: number): number | null =>
  was === undefined || kept === undefined || kept === was || kept === shown ? null : kept
