// The handle on a column's inner edge: dragged, or moved by the arrow keys (faster with Shift), and put back to the
// default by a double click or Home. A drag draws once a frame, whatever the pointer says in between, and is kept when
// it is let go. The chat's is one (`chatResize.tsx`), and an item's panels have another.

import { type KeyboardEvent, type MutableRefObject, type PointerEvent, useRef } from 'react'

const STEP = 16
const BIG_STEP = 64

/** Which way the pointer goes to widen the column: left (-1) for one that ends at the window's right, right (1) for the other. */
export type Grows = -1 | 1

/** The width a key asks for, from this one: null for the default, undefined for a key that is not the handle's. */
export function columnKey(key: string, shift: boolean, width: number, grows: Grows, held: (width: number) => number): number | null | undefined {
  if (key === 'Home') return null
  const by = key === 'ArrowRight' ? grows : key === 'ArrowLeft' ? -grows : 0
  return by === 0 ? undefined : held(width + by * (shift ? BIG_STEP : STEP))
}

export interface Frames {
  request(fn: () => void): number
  cancel(id: number): void
}

const OF_THE_WINDOW: Frames = { request: (fn) => requestAnimationFrame(fn), cancel: (id) => cancelAnimationFrame(id) }

export interface ColumnDrag {
  /** The pointer is here now. */
  move(x: number): void
  /** It was let go: draws where it is, and answers the width to keep, or null if the column never moved. */
  end(): number | null
}

/** A drag that began with the pointer at `from.x` and the column `from.width` wide. */
export function columnDrag(from: { x: number; width: number }, grows: Grows, held: (width: number) => number, show: (width: number) => void, frames: Frames = OF_THE_WINDOW): ColumnDrag {
  let drawn = from.width
  let wanted = from.width
  let waiting = 0
  let moved = false
  const draw = (): void => {
    waiting = 0
    if (wanted === drawn) return
    drawn = wanted
    moved = true
    show(drawn)
  }
  return {
    move(x) {
      wanted = held(from.width + grows * (x - from.x))
      waiting ||= frames.request(draw)
    },
    end() {
      if (waiting) frames.cancel(waiting)
      draw()
      return moved ? drawn : null
    }
  }
}

export interface ResizerProps {
  /** The name of the handle, for a screen reader and for what it says on hover. */
  label: string
  title: string
  className: string
  /** The width the column has now, and the least and the greatest it may have. */
  width: number
  least: number
  most: number
  grows: Grows
  /** A width asked for, held to what may be drawn. */
  held: (width: number) => number
  /** Draws the column this wide, and keeps nothing. */
  onShow: (width: number) => void
  /** The width the person chose, to draw and keep; null for the default. */
  onKeep: (width: number | null) => void
}

/** The handle, with the drag under way held by whoever draws it. */
export function resizerOf({ label, title, className, width, least, most, grows, held, onShow, onKeep }: ResizerProps, drag: MutableRefObject<ColumnDrag | null>) {
  const let_go = (): void => {
    const now = drag.current
    drag.current = null
    const chosen = now?.end()
    if (typeof chosen === 'number') onKeep(chosen)
  }
  return (
    <div
      className={className}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={least}
      aria-valuemax={most}
      aria-valuetext={`${width} pixels`}
      title={title}
      tabIndex={0}
      onKeyDown={(e: KeyboardEvent) => {
        const asked = columnKey(e.key, e.shiftKey, width, grows, held)
        if (asked === undefined) return
        e.preventDefault()
        onKeep(asked)
      }}
      onDoubleClick={() => onKeep(null)}
      onPointerDown={(e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return
        // No text is selected on the way; the focus, which this holds back too, is taken.
        e.preventDefault()
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = columnDrag({ x: e.clientX, width }, grows, held, onShow)
      }}
      onPointerMove={(e: PointerEvent) => drag.current?.move(e.clientX)}
      onPointerUp={let_go}
      onPointerCancel={let_go}
      onLostPointerCapture={let_go}
    />
  )
}

export function ColumnResizer(props: ResizerProps) {
  return resizerOf(props, useRef<ColumnDrag | null>(null))
}
