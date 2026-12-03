// The Map's layout in the window: how tall each card is, measured, and all the rest from `layoutMap`, which is worked
// out again only when something it is given changes, never at each draw.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { GRID } from './geometry'
import { CARD, joinsNothing, layoutMap, type LayoutItem, type LayoutLink, type MapLayout } from './ranks'

export interface MapOf {
  items: ReadonlyArray<Pick<LayoutItem, 'id' | 'placedWith' | 'reads'>>
  links: readonly LayoutLink[]
  /** Whether the ghost card, "New item", has a place. */
  ghost?: boolean
  /** One of the links is not made yet: this layout's order is not kept, so that without it all stands as before. */
  trying?: boolean
}

/** The order each project's Map was last laid in, for this run: a tie goes by it (`MapInput.before`). */
export const mapOrders = new Map<string, string[][]>()

/**
 * How tall a card would be with just what is on it: its parts, the room between them and its padding. The card itself
 * is as tall as the layout says, and its last part stands at its foot, so neither says what it needs.
 */
function needs(card: HTMLElement): number {
  const body = card.querySelector<HTMLElement>('.map-item-body')
  if (!body) return 0
  const parts = Array.from(body.children as HTMLCollectionOf<HTMLElement>, (part) => part.offsetHeight)
  const style = getComputedStyle(card)
  const gap = parseFloat(getComputedStyle(body).rowGap) || 0
  return parts.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, parts.length - 1) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
}

export function useMapLayout(world: RefObject<HTMLElement | null>, projectId: string, of: MapOf, /** Whether the zoom asks for the short form. */ far: boolean): { layout: MapLayout; short: boolean } {
  /** Of the cards taller than the least, up to the next dot. */
  const [heights, setHeights] = useState<Record<string, number>>({})
  /** The cards that have been measured in their full form. */
  const [measured, setMeasured] = useState<ReadonlySet<string>>(new Set())
  // A card in its short form says nothing of how tall it is: so while any has not been measured, all are drawn in full,
  // which is gone again before it is seen, and after that each keeps the height it had until the zoom comes back.
  const short = far && of.items.every((item) => measured.has(item.id))
  /** How wide the board is, whatever its zoom; undefined until measured. */
  const [width, setWidth] = useState<number>()
  const measure = useCallback(() => {
    const board = world.current?.parentElement
    if (board?.clientWidth) setWidth(board.clientWidth)
    const cards = world.current?.querySelectorAll<HTMLElement>('li.map-item')
    if (!cards || short) return
    const next: Record<string, number> = {}
    for (const card of cards) {
      const height = Math.ceil(needs(card) / GRID) * GRID
      if (height > CARD.height) next[card.dataset.item!] = height
    }
    setHeights((held) => (JSON.stringify(held) === JSON.stringify(next) ? held : next))
    setMeasured((held) => ([...cards].every((card) => held.has(card.dataset.item!)) ? held : new Set([...held, ...[...cards].map((card) => card.dataset.item!)])))
  }, [world, short])
  // After each draw, which is how what is on a card changes, and when a part of one changes its size with no draw of
  // the Map: its list of builds opening, or a font arriving.
  useLayoutEffect(() => {
    measure()
    if (!world.current || typeof ResizeObserver === 'undefined') return
    const watched = new ResizeObserver(measure)
    if (world.current.parentElement) watched.observe(world.current.parentElement)
    for (const part of world.current.querySelectorAll('.map-item-body > *')) watched.observe(part)
    return () => watched.disconnect()
  })

  const items = of.items.map(({ id, placedWith, reads = [] }) => ({ id, placedWith, reads, height: Object.hasOwn(heights, id) ? heights[id] : undefined }))
  const links = of.links.map(({ id, a, b, joined }) => ({ id, a, b, joined }))
  // The width is an input only where it counts: a resize of the board lays nothing else again.
  const across = joinsNothing(items, links) ? width : undefined
  const ghost = of.ghost === true
  const given = JSON.stringify([projectId, items, links, across, ghost])
  const layout = useMemo(() => layoutMap({ items, links, before: mapOrders.get(projectId), width: across, ghost }), [given])
  useEffect(() => {
    if (!of.trying) mapOrders.set(projectId, layout.units)
    const straight = [...layout.cables, ...layout.reads].filter((one) => one.run.straight).map((one) => one.key)
    if (straight.length) console.warn(`The Map found no way for ${straight.length} of its lines, which are drawn straight: ${straight.join(', ')}`)
  }, [layout])
  return { layout, short }
}
