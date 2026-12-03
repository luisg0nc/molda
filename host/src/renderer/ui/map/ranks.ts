// Where all of the Map goes: ranks, left to right. What others are on is at the left, and what goes onto it is to its
// right.
//
// - A link "a ... b" puts b in a column left of a's. Which way never comes from the link's words. What an item reads is
//   left of it the same way. An item's column is the longest chain of these under it. The links are taken in order of
//   id, then what is read, and one that would close a circle counts for no column; it is drawn all the same.
// - What stands on another stands directly under it, in its column, and the two are placed as one.
// - Within a column the order goes by where what each is joined to is (the barycentre), a tie going to the order before,
//   where there was one in this run, and then to the id.
// - A link's tag hangs in a channel between its two items' columns.
// - What is joined to nothing stands in a column at the right, under a heading. Items that only refer, when there are
//   such, belong there too until a link joins them.
// - Where no item is joined to any other, as in a new project, there is no such column and no heading: the cards lie in
//   rows, in the same order, as many to a row as the board is wide at 100 %.
// - The ghost card, "New item", where there is one, takes the next free place after the cards and moves none of them:
//   the next of the rows, else the end of the side column, else a place right of all the rest, at the top.
//
// A known limit: a new link can move cards, those it does not join among them, since it can lengthen a chain.
//
// It is a pure function of what it is given, with no clock and no chance: the same project is laid the same however it
// is listed, and the zoom moves nothing. All in px of the board's own frame.

import { centre, GRID, type Rect, snap, spread } from './geometry'
import { type Crossing, routeAll, type Run, type Side, type Wire } from './router'

/** A card's width, and the least it is tall: one with more to show is taller. */
export const CARD = { width: 11 * GRID, height: 12 * GRID }
export const LINK_TAG = { width: 9 * GRID, height: 5 * GRID }
export const LOOSE_HEADING = 'Not joined to anything'

/** The room under a card for what stands on it, between two cards of a column, and between two of the side column. */
const UNDER = 3 * GRID
const APART = 4 * GRID
const LOOSE_APART = 2 * GRID
const TAGS_APART = 2 * GRID
/** The least and the most dots a channel has on each side of its tags, for the cables and lines to run in. */
const LEAST_PAD = 3
const MOST_PAD = 6
/** From the bounds' corner to the first card. */
const EDGE = 2 * GRID
/** How many cards a row holds while the board has not been measured. */
const ROW_UNMEASURED = 3

export interface LayoutItem {
  id: string
  placedWith: string | null
  /** The items its build reads. */
  reads?: readonly string[]
  /** How tall its card is drawn, once that is measured. */
  height?: number
}

export interface LayoutLink {
  id: string
  a: string
  b: string
  /** Both its items are in the project: it has a cable from each. */
  joined: boolean
}

export interface MapInput {
  items: readonly LayoutItem[]
  links: readonly LayoutLink[]
  /** The columns of the layout before this one in this run (`MapLayout.units`), which a tie goes by. */
  before?: ReadonlyArray<readonly string[]>
  /** How wide the board is, in px of the screen. It counts only where nothing is joined (`joinsNothing`). */
  width?: number
  /** Whether the ghost card, "New item", has a place. */
  ghost?: boolean
}

export interface ReadsOf {
  reader: string
  read: string
  /** `<reader> reads <read>`, or `<reader> stands on <read>`. */
  words: string
}

export interface MapCable {
  key: string
  link: string
  /** Which of the link's items the cable leaves. */
  side: 'a' | 'b'
  run: Run
}

export interface MapRead extends ReadsOf {
  key: string
  run: Run
}

export interface MapLayout {
  cards: Record<string, Rect>
  tags: Record<string, Rect>
  /** Where the side column's heading goes; null where nothing is joined to nothing. */
  heading: Rect | null
  /** Where the ghost card goes, which no wire enters; null where none was asked for. */
  ghost: Rect | null
  /** The cards of the columns and of the side column, and the tags, each by column then down: the order of the tabs. */
  order: { ranked: string[]; loose: string[]; links: string[] }
  /** The items placed by themselves, by column then down, without what stands on them. */
  units: string[][]
  cables: MapCable[]
  reads: MapRead[]
  crossings: Crossing[]
  /** All that is drawn, with a dot to spare on each side. */
  bounds: Rect
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const mean = (list: number[]): number => list.reduce((sum, one) => sum + one, 0) / list.length

/** One for each item an item reads or stands on, of those that are listed. */
export function readsOf(items: ReadonlyArray<Pick<LayoutItem, 'id' | 'placedWith' | 'reads'>>): ReadsOf[] {
  const ids = new Set(items.map((item) => item.id))
  return items.flatMap(({ id, reads = [], placedWith }) => {
    const all = placedWith && !reads.includes(placedWith) ? [placedWith, ...reads] : reads
    return all
      .filter((read) => ids.has(read) && read !== id)
      .map((read) => ({ reader: id, read, words: `${id} ${read === placedWith ? 'stands on' : 'reads'} ${read}` }))
  })
}

/** Whether no item is joined to any other: by a link with both its items there, by standing on one or by reading one. */
export function joinsNothing(items: MapInput['items'], links: MapInput['links']): boolean {
  const ids = new Set(items.map((item) => item.id))
  return (
    !links.some((link) => link.joined && ids.has(link.a) && ids.has(link.b)) &&
    !items.some((item) => item.placedWith !== null && item.placedWith !== item.id && ids.has(item.placedWith)) &&
    readsOf(items).length === 0
  )
}

/**
 * What is placed as one: an item that stands on none, its head, and all that stands on it, in the order they go under
 * one another. Of items that stand on each other in a circle, which main names none of, one heads the rest.
 */
function unitsOf(items: readonly LayoutItem[]): Map<string, string[]> {
  const ids = new Set(items.map((item) => item.id))
  const on = new Map<string, string[]>()
  for (const { id, placedWith } of items) {
    if (placedWith === null || !ids.has(placedWith)) continue
    on.set(placedWith, [...(on.get(placedWith) ?? []), id])
  }
  const units = new Map<string, string[]>()
  const taken = new Set<string>()
  const take = (id: string, into: string[]): void => {
    if (taken.has(id)) return
    taken.add(id)
    into.push(id)
    for (const one of on.get(id) ?? []) take(one, into)
  }
  const head = (id: string): void => {
    if (taken.has(id)) return
    const members: string[] = []
    take(id, members)
    units.set(id, members)
  }
  for (const item of items) if (item.placedWith === null || !ids.has(item.placedWith)) head(item.id)
  for (const item of items) head(item.id)
  return units
}

/** That `right` goes in a column after `left`'s. */
interface Rank {
  right: string
  left: string
}

/** Each unit's column: the longest chain of what is left of it, the ones that would close a circle left out. */
function columnsOf(units: readonly string[], ranks: readonly Rank[]): Map<string, number> {
  const under = new Map<string, string[]>(units.map((unit) => [unit, []]))
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>()
    const walk = (at: string): boolean => at === to || (!seen.has(at) && (seen.add(at), under.get(at)!.some(walk)))
    return walk(from)
  }
  for (const { right, left } of ranks) if (!reaches(left, right)) under.get(right)!.push(left)
  const columns = new Map<string, number>()
  const columnOf = (unit: string): number => {
    let column = columns.get(unit)
    if (column === undefined) {
      column = Math.max(0, ...under.get(unit)!.map((one) => columnOf(one) + 1))
      columns.set(unit, column)
    }
    return column
  }
  for (const unit of units) columnOf(unit)
  return columns
}

interface Joined {
  link: LayoutLink
  channel: number
}

/**
 * The channel of each link's tag, the one after a column: between its items' columns, the emptiest, and of those the
 * one by the item that does. Of two items of one column it is the one after that column.
 */
function channelsOf(links: readonly LayoutLink[], rankOf: (item: string) => number, count: number): { channels: Joined[][]; through: number[] } {
  const channels: Joined[][] = Array.from({ length: count }, () => [])
  const through = new Array<number>(count).fill(0)
  for (const link of links) {
    const [low, high] = [rankOf(link.a), rankOf(link.b)].sort((a, b) => a - b) as [number, number]
    const last = Math.max(low, high - 1)
    let channel = last
    for (let at = last - 1; at >= low; at--) if (channels[at]!.length < channels[channel]!.length) channel = at
    channels[channel]!.push({ link, channel })
    for (let at = low; at < high; at++) if (at !== channel) through[at]! += 1
  }
  return { channels, through }
}

/** All of it, from what is on the Map (the top of this file). */
export function layoutMap(input: MapInput): MapLayout {
  const items = [...input.items].sort((a, b) => byId(a.id, b.id))
  const links = [...input.links].sort((a, b) => byId(a.id, b.id))
  const reads = readsOf(items).sort((a, b) => byId(a.reader, b.reader) || byId(a.read, b.read))
  const heightOf = new Map(items.map((item) => [item.id, Math.max(CARD.height, Math.ceil((item.height ?? 0) / GRID) * GRID)]))

  const units = unitsOf(items)
  const headOf = new Map([...units].flatMap(([head, members]) => members.map((id) => [id, head] as const)))
  const joinedLinks = links.filter((link) => link.joined && headOf.has(link.a) && headOf.has(link.b))
  const standsOn = new Map(items.map((item) => [item.id, item.placedWith]))
  const ranks: Rank[] = [
    ...joinedLinks.map((link) => ({ right: headOf.get(link.a)!, left: headOf.get(link.b)! })),
    ...reads.filter((one) => standsOn.get(one.reader) !== one.read).map((one) => ({ right: headOf.get(one.reader)!, left: headOf.get(one.read)! }))
  ]
  /** What each unit is joined to, by anything, whether or not it counts for a column. */
  const near = new Map<string, Set<string>>()
  for (const { right, left } of ranks) {
    for (const [one, other] of [[right, left], [left, right]] as const) {
      const set = near.get(one) ?? new Set<string>()
      set.add(other)
      near.set(one, set)
    }
  }
  const heads = [...units.keys()].sort(byId)
  const isLoose = (head: string): boolean => !near.has(head) && units.get(head)!.length === 1
  const ranked = heads.filter((head) => !isLoose(head))

  const before = new Map((input.before ?? []).flat().map((id, n) => [id, n]))
  const was = (id: string): number => before.get(id) ?? Number.MAX_SAFE_INTEGER
  const tie = (a: string, b: string): number => was(a) - was(b) || byId(a, b)

  const columnOf = columnsOf(ranked, ranks.filter((one) => one.right !== one.left))
  const columns: string[][] = Array.from({ length: Math.max(0, ...[...columnOf.values()].map((column) => column + 1)) }, () => [])
  for (const head of ranked) columns[columnOf.get(head)!]!.push(head)

  // Up and down: each column starts about the middle, and is then put in the order of what it joins, each unit as near
  // its neighbours as the column lets it, sweeping from each side in turn.
  const tallOf = (head: string): number => units.get(head)!.reduce((sum, id) => sum + heightOf.get(id)! + UNDER, -UNDER)
  const top = new Map<string, number>()
  for (const column of columns) {
    column.sort(tie)
    let y = -column.reduce((sum, head) => sum + tallOf(head) + APART, -APART) / 2
    for (const head of column) {
      top.set(head, y)
      y += tallOf(head) + APART
    }
  }
  const middleOf = (head: string): number => top.get(head)! + heightOf.get(head)! / 2
  for (let sweep = 0; sweep < 8; sweep++) {
    for (const column of sweep % 2 ? [...columns].reverse() : columns) {
      const want = new Map(
        column.map((head) => {
          const others = [...(near.get(head) ?? [])].filter((one) => one !== head)
          return [head, others.length ? mean(others.sort(byId).map(middleOf)) - heightOf.get(head)! / 2 : top.get(head)!]
        })
      )
      column.sort((a, b) => want.get(a)! - want.get(b)! || tie(a, b))
      spread(column.map((head) => ({ want: want.get(head)!, size: tallOf(head) })), APART).forEach((y, n) => top.set(column[n]!, y))
    }
  }

  const rankOf = (item: string): number => columnOf.get(headOf.get(item)!)!
  const { channels, through } = channelsOf(joinedLinks, rankOf, columns.length)
  const cards: Record<string, Rect> = {}
  const channelX: number[] = []
  const columnX: number[] = []
  const pads = channels.map((list, n) => GRID * Math.min(MOST_PAD, Math.max(LEAST_PAD, Math.ceil((list.length + through[n]!) / 2) + 1)))
  let x = 0
  columns.forEach((column, n) => {
    columnX[n] = x
    channelX[n] = x + CARD.width + pads[n]!
    for (const head of column) {
      let y = top.get(head)!
      for (const id of units.get(head)!) {
        cards[id] = { x, y, width: CARD.width, height: heightOf.get(id)! }
        y += heightOf.get(id)! + UNDER
      }
    }
    // The last column has a channel only where something hangs after it.
    x += CARD.width + (n < columns.length - 1 || channels[n]!.length ? pads[n]! * 2 + LINK_TAG.width : 0)
  })

  const tags: Record<string, Rect> = {}
  /** Hangs the tags of one column of tags, each as near the height it wants as the others let it. */
  const hang = (at: number, list: Array<{ id: string; want: number }>): void => {
    list.sort((a, b) => a.want - b.want || byId(a.id, b.id))
    spread(list.map((one) => ({ want: one.want, size: LINK_TAG.height })), TAGS_APART).forEach((y, n) => (tags[list[n]!.id] = { x: at, y, ...LINK_TAG }))
  }
  const level = (items_: string[]): number => mean(items_.map((id) => centre(cards[id]!).y)) - LINK_TAG.height / 2
  // A link with an item that is gone hangs beside the one that is there, in the channel after its column.
  const stray: LayoutLink[] = []
  const beside: Array<Array<{ id: string; want: number }>> = columns.map(() => [])
  for (const link of links.filter((one) => !joinedLinks.includes(one))) {
    const there = [link.a, link.b].find((id) => columnOf.has(headOf.get(id) ?? ''))
    if (there === undefined) stray.push(link)
    else beside[rankOf(there)]!.push({ id: link.id, want: level([there]) })
  }
  columns.forEach((_, n) => {
    hang(channelX[n]!, [...channels[n]!.map(({ link }) => ({ id: link.id, want: level([link.a, link.b]) })), ...beside[n]!])
  })

  const placed = [...Object.values(cards), ...Object.values(tags)]
  const highest = placed.length ? snap(Math.min(...placed.map((r) => r.y))) : 0
  const rightmost = placed.length ? Math.max(...placed.map((r) => r.x + r.width)) : null
  const loose = heads.filter(isLoose).sort(tie)
  const sideX = rightmost === null ? 0 : rightmost + APART
  let heading: Rect | null = null
  let ghost: Rect | null = null
  let low = highest
  if (loose.length && ranked.length) {
    heading = { x: sideX, y: highest, width: CARD.width, height: GRID }
    low = highest + 2 * GRID
    for (const id of loose) {
      cards[id] = { x: sideX, y: low, width: CARD.width, height: heightOf.get(id)! }
      low += heightOf.get(id)! + LOOSE_APART
    }
    if (input.ghost) {
      ghost = { x: sideX, y: low, ...CARD }
      low += CARD.height + LOOSE_APART
    }
  } else if (!ranked.length) {
    // All of it, in rows: as many to each as show on the board with the room the bounds keep round them (`EDGE`). The
    // ghost card is the last of them.
    const across = input.width === undefined ? ROW_UNMEASURED : Math.max(1, Math.floor((input.width - EDGE + LOOSE_APART) / (CARD.width + LOOSE_APART)))
    const places: Array<string | null> = input.ghost ? [...loose, null] : loose
    for (let from = 0; from < places.length; from += across) {
      const row = places.slice(from, from + across)
      row.forEach((id, n) => {
        const box = { x: n * (CARD.width + LOOSE_APART), y: low, width: CARD.width, height: id === null ? CARD.height : heightOf.get(id)! }
        if (id === null) ghost = box
        else cards[id] = box
      })
      low += Math.max(...row.map((id) => (id === null ? CARD.height : heightOf.get(id)!))) + LOOSE_APART
    }
  } else if (input.ghost) {
    ghost = { x: sideX, y: highest, ...CARD }
    low = highest + CARD.height + LOOSE_APART
  }
  // With no item of theirs on the Map's columns, tags go under the side column.
  stray.forEach((link, n) => {
    tags[link.id] = { x: sideX, y: low + n * (LINK_TAG.height + TAGS_APART), ...LINK_TAG }
  })

  // All on whole dots from the same corner.
  const all = [...Object.values(cards), ...Object.values(tags), ...(heading ? [heading] : []), ...(ghost ? [ghost as Rect] : [])]
  const dx = all.length ? EDGE - snap(Math.min(...all.map((r) => r.x))) : 0
  const dy = all.length ? EDGE - snap(Math.min(...all.map((r) => r.y))) : 0
  for (const r of all) {
    r.x += dx
    r.y += dy
  }

  // Each cable leaves its card by the side that faces its tag, and each line of what is read by the sides that face
  // each other; between two of a column, down or up where one is right under the other, else round by the left.
  const wires: Wire[] = []
  const cables: Array<Omit<MapCable, 'run'>> = []
  for (const { link, channel } of channels.flat()) {
    for (const side of ['a', 'b'] as const) {
      const card = cards[link[side]]!
      const tag = tags[link.id]!
      const leftOfTag = rankOf(link[side]) <= channel
      const key = `${link.id} ${side}`
      cables.push({ key, link: link.id, side })
      wires.push({
        key,
        from: { box: card, side: leftOfTag ? 'right' : 'left', want: tag.y + 2 * GRID },
        to: { box: tag, side: leftOfTag ? 'left' : 'right', want: centre(card).y }
      })
    }
  }
  const lines: Array<Omit<MapRead, 'run'>> = []
  for (const one of reads) {
    const [from, to] = [cards[one.reader]!, cards[one.read]!]
    let sides: [Side, Side]
    if (from.x !== to.x) sides = from.x > to.x ? ['left', 'right'] : ['right', 'left']
    else if (from.y === to.y + to.height + UNDER) sides = ['top', 'bottom']
    else if (to.y === from.y + from.height + UNDER) sides = ['bottom', 'top']
    else sides = ['left', 'left']
    // Beside the middle, where no cable goes first.
    const want = (side: Side, other: Rect): number => (side === 'top' || side === 'bottom' ? centre(other).x - 3 * GRID : other.y + 4 * GRID)
    const key = `read ${one.reader} ${one.read}`
    lines.push({ key, ...one })
    wires.push({ key, from: { box: from, side: sides[0], want: want(sides[0], to) }, to: { box: to, side: sides[1], want: want(sides[1], from) } })
  }
  const routed = routeAll(wires, all)

  const order = (of: Record<string, Rect>, ids: string[]): string[] => ids.sort((a, b) => of[a]!.x - of[b]!.x || of[a]!.y - of[b]!.y)
  const drawn = [...all, ...Object.values(routed.runs).flatMap((run) => run.points.map((point) => ({ ...point, width: 0, height: 0 })))]
  const bound = (from: (r: Rect) => number, pick: (...of: number[]) => number): number => (drawn.length ? pick(...drawn.map(from)) : 0)
  const corner = { x: bound((r) => r.x, Math.min) - GRID, y: bound((r) => r.y, Math.min) - GRID }

  return {
    cards,
    tags,
    heading,
    ghost,
    order:{ ranked: order(cards, ranked.flatMap((head) => units.get(head)!)), loose, links: order(tags, links.map((link) => link.id)) },
    units: [...columns, ...(loose.length ? [loose] : [])],
    cables: cables.map((one) => ({ ...one, run: routed.runs[one.key]! })),
    reads: lines.map((one) => ({ ...one, run: routed.runs[one.key]! })),
    crossings: routed.crossings,
    bounds: drawn.length
      ? { ...corner, width: bound((r) => r.x + r.width, Math.max) + GRID - corner.x, height: bound((r) => r.y + r.height, Math.max) + GRID - corner.y }
      : { x: 0, y: 0, width: 0, height: 0 }
  }
}
