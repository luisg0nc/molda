// What the bar's row of items holds as it is laid out now. The widths are read from a ruler that draws every item
// and the button, unseen, so that one behind the button is measured too.

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { rowFit } from './rowFit'

export interface RowRefs {
  /** All the room the row may take. */
  room: RefObject<HTMLDivElement | null>
  nav: RefObject<HTMLElement | null>
  /** The ruler's line: one element for each item (`data-ruler="item"`), then the button (`data-ruler="more"`). */
  ruler: RefObject<HTMLDivElement | null>
}

const px = (value: string): number => parseFloat(value) || 0
const wide = (element: Element): number => Math.ceil(element.getBoundingClientRect().width)

/** The places the row holds, or null before it has been measured, as with no window. */
function measure({ room, nav, ruler }: RowRefs, current: number): number[] | null {
  const rule = nav.current?.querySelector('.bar-pages-rule')
  if (!room.current || !nav.current || !ruler.current || !rule) return null
  const styles = getComputedStyle(nav.current)
  const gap = px(styles.columnGap)
  // From the row's start to the end of the rule between the pages that always stay and the items.
  const fixed = rule.getBoundingClientRect().right - nav.current.getBoundingClientRect().left + px(getComputedStyle(rule).marginRight)
  const more = ruler.current.querySelector('[data-ruler="more"]')!
  return rowFit(
    Array.from(ruler.current.querySelectorAll('[data-ruler="item"]'), wide),
    { room: room.current.clientWidth - Math.ceil(fixed) - gap - px(styles.paddingRight), more: wide(more), gap },
    current
  )
}

export function useRowFit(current: number): RowRefs & { held: number[] | null } {
  const room = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<number[] | null>(null)
  const latest = useRef(current)
  latest.current = current
  const again = useCallback(() => {
    const next = measure({ room, nav, ruler }, latest.current)
    setHeld((was) => (was?.join() === next?.join() ? was : next))
  }, [])
  // After each drawing: the items, how they stand and the one on show may be others.
  useLayoutEffect(again)
  // And when the room changes with the window, or the ruler does, as when the fonts arrive.
  useLayoutEffect(() => {
    const sized = new ResizeObserver(again)
    for (const element of [room.current, ruler.current]) if (element) sized.observe(element)
    return () => sized.disconnect()
  })
  return { room, nav, ruler, held }
}
