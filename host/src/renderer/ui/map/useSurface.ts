// The Map's board as a surface the person moves over: Ctrl+scroll (Cmd+scroll on a Mac) and a pinch zoom at the
// pointer, a scroll moves, a drag on the ground pans, and the keys zoom and move while the focus is on the board. What
// the keys go to is brought into sight. The arithmetic is `view.ts`'s.

import { type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject, type UIEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pressed, which } from '../../state/keys'
import { isMac } from '../../state/platform'
import type { Point, Rect } from './geometry'
import { fitZoom, hold, pan, PAN_STEP, place, reveal, type Size, type View, ZOOM_STEP, zoomAt, zoomedElsewhere } from './view'

/** How much one unit of a scroll with Ctrl, which a pinch on a touchpad comes as, zooms; and the most one event does. */
const PINCH = 0.0032
const MOST_OF_ONE = 1.5

/** How far each key of the row `board.move` moves what is drawn, in the row's order: the board is looked further that way. */
const MOVES: ReadonlyArray<readonly [number, number]> = [
  [PAN_STEP, 0],
  [-PAN_STEP, 0],
  [0, PAN_STEP],
  [0, -PAN_STEP]
]

/** Whether a scroll zooms: with Ctrl, as a pinch comes on every platform, and on a Mac with Cmd too. */
export const wheelZooms = (e: { ctrlKey: boolean; metaKey: boolean }, mac: boolean): boolean => e.ctrlKey || (mac && e.metaKey)

/** What stands on the board, where a press of the pointer is its own and no drag of the ground. */
const BOXES = '.map-item, .map-link, .map-link-menu, .map-ghost'

/** A field, which keeps its own keys. A checkbox or a button writes nothing, and keeps none of the board's. */
export const takesKeys =(target: EventTarget): boolean =>
  target instanceof HTMLElement && (target.matches('textarea, select') || (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type)))

export interface SurfaceOf {
  board: RefObject<HTMLDivElement | null>
  view: View | null
  setView: (view: View) => void
  /** All that is drawn, in the board's own px. */
  bounds: Rect
  /** The middle of the first card the keys go to, which a board too large for its room is first shown about. */
  head: Point | undefined
  /** The zoom kept for the project; undefined while none is, or while it is not read yet. */
  kept: number | undefined
  /** The person changed the zoom. */
  onZoom: (zoom: number) => void
}

export function useSurface({ board, view, setView, bounds, head, kept, onZoom }: SurfaceOf) {
  const [room, setRoom] = useState<Size | null>(null)
  const [panning, setPanning] = useState(false)
  /** Whether "Fit all" was the last thing done. */
  const [fitted, setFitted] = useState(false)
  /** Whether the person has moved or zoomed: until then the board is placed anew as it changes. */
  const moved = useRef(false)
  const now = useRef({ view, bounds, head, room, onZoom })
  now.current = { view, bounds, head, room, onZoom }

  useLayoutEffect(() => {
    const el = board.current
    if (!el) return
    const measure = (): void =>
      setRoom((held) => (held && held.width === el.clientWidth && held.height === el.clientHeight ? held : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watched = new ResizeObserver(measure)
    watched.observe(el)
    return () => watched.disconnect()
  }, [board])

  useLayoutEffect(() => {
    if (!room) return
    const held = now.current.view
    const next = moved.current && held ? hold(held, bounds, room) : place(kept ?? 1, bounds, room, head)
    if (held && held.zoom === next.zoom && held.x === next.x && held.y === next.y) return
    now.current.view = next
    setView(next)
  }, [room, bounds.x, bounds.y, bounds.width, bounds.height, head?.x, head?.y, kept])

  // Set from outside the board, about the middle of what is on show.
  const keptBefore = useRef(kept)
  useLayoutEffect(() => {
    const was = keptBefore.current
    keptBefore.current = kept
    const held = now.current.view
    if (!room || !held) return
    const to = zoomedElsewhere(was, kept, held.zoom)
    if (to === null) return
    const next = zoomAt(held, to, { x: room.width / 2, y: room.height / 2 }, bounds, room)
    now.current.view = next
    setView(next)
    setFitted(false)
  }, [kept])

  /** Makes the person's own change of the view, from what it is now. */
  const change = (how: (view: View, bounds: Rect, room: Size) => View, fit = false): void => {
    const { view: from, bounds: all, room: space, onZoom: told } = now.current
    if (!from || !space) return
    const to = how(from, all, space)
    moved.current = true
    // At once, since many events of a scroll or a drag may come before the next draw.
    now.current.view = to
    setView(to)
    setFitted(fit)
    if (to.zoom !== from.zoom) told(to.zoom)
  }
  const middle = (space: Size): Point => ({ x: space.width / 2, y: space.height / 2 })
  const zoomBy = (factor: number): void => change((from, all, space) => zoomAt(from, from.zoom * factor, middle(space), all, space))
  const full = (): void => change((from, all, space) => zoomAt(from, 1, middle(space), all, space))
  const fit = (): void => change((_, all, space) => place(fitZoom(all, space), all, space, now.current.head), true)
  const move = (dx: number, dy: number): void => change((from, all, space) => pan(from, dx, dy, all, space))

  // Heard by hand: React's own listener for a wheel cannot keep the page from taking it too.
  useEffect(() => {
    const el = board.current
    if (!el) return
    const wheel = (e: WheelEvent): void => {
      if (wheelZooms(e, isMac())) {
        e.preventDefault()
        const box = el.getBoundingClientRect()
        const factor = Math.min(MOST_OF_ONE, Math.max(1 / MOST_OF_ONE, Math.exp(-e.deltaY * PINCH)))
        change((from, all, space) => zoomAt(from, from.zoom * factor, { x: e.clientX - box.left, y: e.clientY - box.top }, all, space))
        return
      }
      // A list on a card that has more than it shows keeps its own scroll.
      const list = e.target instanceof Element ? e.target.closest('.build-list') : null
      if (list && list.scrollHeight > list.clientHeight) return
      e.preventDefault()
      const sideways = e.shiftKey && !e.deltaX
      move(-(sideways ? e.deltaY : e.deltaX), sideways ? 0 : -e.deltaY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [board])

  /** Where the pointer was at the last event of a drag. */
  const drag = useRef<Point | null>(null)
  const drop = (): void => {
    drag.current = null
    setPanning(false)
  }

  return {
    panning,
    fitted,
    zoomIn: (): void => zoomBy(ZOOM_STEP),
    zoomOut: (): void => zoomBy(1 / ZOOM_STEP),
    full,
    fit,
    keys(e: KeyboardEvent): void {
      if (takesKeys(e.target) || !board.current?.parentElement?.contains(e.target as Node)) return
      const way = which(e, 'board.move')
      if (pressed(e, 'board.in')) zoomBy(ZOOM_STEP)
      else if (pressed(e, 'board.out')) zoomBy(1 / ZOOM_STEP)
      else if (pressed(e, 'board.fit')) fit()
      else if (pressed(e, 'board.full')) full()
      else if (way >= 0) move(...(MOVES[way] as [number, number]))
      else return
      e.preventDefault()
    },
    /**
     * The page scrolls what takes the focus into sight, by scrolling the board's box. That is made a move of the view,
     * so that there is one way the board is moved.
     */
    scrolled(e: UIEvent<HTMLElement>): void {
      const el = e.currentTarget
      const [dx, dy] = [el.scrollLeft, el.scrollTop]
      if (e.target !== el || (!dx && !dy)) return
      el.scrollLeft = 0
      el.scrollTop = 0
      move(-dx, -dy)
    },
    /** What the keys go to is brought into sight: its card or tag, and then itself. */
    focused(e: FocusEvent): void {
      const el = board.current
      const target = e.target as HTMLElement
      if (!el || !el.contains(target) || target === el || !target.matches(':focus-visible')) return
      el.scrollLeft = 0
      el.scrollTop = 0
      const card = target.closest<HTMLElement>(BOXES)
      if (!card) return
      change((from, all, space) => {
        const rect = (one: HTMLElement, at: View): Rect => {
          const [box, whole] = [one.getBoundingClientRect(), el.getBoundingClientRect()]
          return { x: (box.left - whole.left - from.x) / from.zoom, y: (box.top - whole.top - from.y) / from.zoom, width: box.width / at.zoom, height: box.height / at.zoom }
        }
        const first = reveal(from, rect(card, from), space)
        return hold(reveal(first, rect(target, from), space), all, space)
      })
    },
    pointerDown(e: PointerEvent<HTMLElement>): void {
      const on = e.target as Element
      // On the ground alone, with the main button; with the middle one anywhere. A popover drawn outside is not on it.
      if (!e.currentTarget.contains(on) || (e.button !== 1 && (e.button !== 0 || on.closest(BOXES)))) return
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x: e.clientX, y: e.clientY }
      setPanning(true)
    },
    pointerMove(e: PointerEvent): void {
      const from = drag.current
      if (!from) return
      drag.current = { x: e.clientX, y: e.clientY }
      move(e.clientX - from.x, e.clientY - from.y)
    },
    drop
  }
}
