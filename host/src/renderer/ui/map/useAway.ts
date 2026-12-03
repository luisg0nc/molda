// A press outside a card that stands over the Map puts it away.

import { type RefObject, useEffect, useRef } from 'react'

export function useAway(inside: RefObject<HTMLElement | null>, /** A press on it is not outside either: it is what put the card up. */ anchor: HTMLElement | null, onAway: () => void, off = false): void {
  const away = useRef(onAway)
  away.current = onAway
  useEffect(() => {
    if (off) return
    const press = (e: PointerEvent): void => {
      const on = e.target as Node
      if (!inside.current?.contains(on) && !anchor?.contains(on)) away.current()
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [inside, anchor, off])
}
