// What is lit on the Map with what is pointed at or focused: its cables and lines, and what they reach. It shows by
// weight (`styles/map.css`): thicker, darker, an outline in ink, and the rest quieter. Never by the accent.

import type { MapLayout } from './ranks'

/** A card or a tag. */
export type Target = { item: string } | { link: string }

export interface Lit {
  items: ReadonlySet<string>
  links: ReadonlySet<string>
  /** The keys of the cables and lines. */
  wires: ReadonlySet<string>
  /** How a card or a tag is lit: as what is pointed at, as what it reaches, or not at all. */
  of: (kind: 'item' | 'link', id: string) => 'source' | 'lit' | undefined
}

/** Null with nothing pointed at, or what is no longer on the Map. */
export function litBy(target: Target | null, links: ReadonlyArray<{ id: string; a: string; b: string }>, layout: MapLayout): Lit | null {
  if (!target) return null
  if ('item' in target ? !Object.hasOwn(layout.cards, target.item) : !Object.hasOwn(layout.tags, target.link)) return null
  const mine = links.filter((link) => ('item' in target ? link.a === target.item || link.b === target.item : link.id === target.link))
  const reads = 'item' in target ? layout.reads.filter((one) => one.reader === target.item || one.read === target.item) : []
  const items = new Set(
    [...('item' in target ? [target.item] : []), ...mine.flatMap((link) => [link.a, link.b]), ...reads.flatMap((one) => [one.reader, one.read])].filter((id) => Object.hasOwn(layout.cards, id))
  )
  const lit = new Set(mine.map((link) => link.id))
  const wires = new Set([...layout.cables.filter((one) => lit.has(one.link)), ...reads].map((one) => one.key))
  return {
    items,
    links: lit,
    wires,
    of: (kind, id) => {
      if (!(kind === 'item' ? items : lit).has(id)) return undefined
      return (kind === 'item' ? 'item' in target && target.item === id : 'link' in target && target.link === id) ? 'source' : 'lit'
    }
  }
}
