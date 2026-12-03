// A cable dragged out of a card's handle: where the pointer is, which card is under it, and what the release does. A
// press on the handle that does not move is no drag. Escape and a release on bare board let go of it. Cards never move.

import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { pressed } from '../../../shared/keys'
import type { Point } from './geometry'

/** How far the pointer moves before a press on a handle is a drag, in px of the screen. */
const MOVES_AT = 4

export interface LinkDrag {
  from: string
  /** Where the pointer is, in the window's px. */
  pointer: Point
  moved: boolean
  /** The card under the pointer that a release would link to. */
  over: string | null
}

export interface LinkDragOf {
  board: RefObject<HTMLElement | null>
  /** The handle was released over another card. */
  onDrop: (from: string, to: string) => void
  /** The handle was pressed and released where it was. */
  onPress: (from: string) => void
}

export function useLinkDrag({ board, onDrop, onPress }: LinkDragOf) {
  const [drag, setDrag] = useState<LinkDrag | null>(null)
  const held = useRef<(LinkDrag & { start: Point }) | null>(null)
  const set = (next: (LinkDrag & { start: Point }) | null): void => {
    held.current = next
    setDrag(next)
  }
  const cardAt = (x: number, y: number, from: string): string | null => {
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('li.map-item')
    const id = card && board.current?.contains(card) ? card.dataset.item : undefined
    return id !== undefined && id !== from ? id : null
  }

  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    // Before anything else hears it: while a cable is held, Escape is its.
    const leave = (e: KeyboardEvent): void => {
      if (!pressed(e, 'board.drop')) return
      e.preventDefault()
      e.stopPropagation()
      set(null)
    }
    window.addEventListener('keydown', leave, true)
    return () => window.removeEventListener('keydown', leave, true)
  }, [dragging])

  return {
    drag,
    /** What a card's handle listens to. */
    handle: (from: string) => ({
      onPointerDown(e: PointerEvent<HTMLElement>): void {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        // The press moves no focus, so words being typed on a tag are left by hand, which keeps them.
        const typing = document.activeElement as HTMLElement | null
        if (typing?.classList.contains('map-link-field')) typing.blur()
        e.currentTarget.setPointerCapture(e.pointerId)
        const pointer = { x: e.clientX, y: e.clientY }
        set({ from, pointer, start: pointer, moved: false, over: null })
      },
      onPointerMove(e: PointerEvent<HTMLElement>): void {
        const now = held.current
        if (!now) return
        const pointer = { x: e.clientX, y: e.clientY }
        const moved = now.moved || Math.hypot(pointer.x - now.start.x, pointer.y - now.start.y) >= MOVES_AT
        set({ ...now, pointer, moved, over: moved ? cardAt(pointer.x, pointer.y, from) : null })
      },
      onPointerUp(e: PointerEvent<HTMLElement>): void {
        const now = held.current
        if (!now) return
        set(null)
        if (!now.moved) return onPress(from)
        const over = cardAt(e.clientX, e.clientY, from)
        if (over !== null) onDrop(from, over)
      },
      onPointerCancel: (): void => set(null),
      onLostPointerCapture: (): void => set(null)
    })
  }
}

export type HandleProps = ReturnType<ReturnType<typeof useLinkDrag>['handle']>
