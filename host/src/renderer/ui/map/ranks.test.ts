import { describe, expect, test, vi } from 'vitest'
import { MOST_LINKS } from '../../../shared/links'
import { GRID, type Rect } from './geometry'
import { CARD, joinsNothing, layoutMap, LINK_TAG, type LayoutItem, type LayoutLink, type MapInput, type MapLayout } from './ranks'
import { BUDGET, type Routed } from './router'
import { brokenRules } from './routeRules'

/** What the router answered the last layout, which keeps its count of steps to itself. The router is the real one. */
const router = vi.hoisted(() => ({ last: null as unknown }))
vi.mock('./router', async (original) => {
  const real = await original<typeof import('./router')>()
  const routeAll: typeof real.routeAll = (...args) => {
    const routed = real.routeAll(...args)
    router.last = routed
    return routed
  }
  return { ...real, routeAll }
})
/** A layout, with what the router answered it. */
const counted = (input: MapInput): { laid: MapLayout; routed: Routed } => {
  router.last = null
  const laid = layoutMap(input)
  return { laid, routed: router.last as Routed }
}

const item = (id: string, over: Partial<LayoutItem> = {}): LayoutItem => ({ id, placedWith: null, reads: [], ...over })
const link = (id: string, a: string, b: string, over: Partial<LayoutLink> = {}): LayoutLink => ({ id, a, b, joined: true, ...over })
const lay = (items: Array<LayoutItem | string>, links: LayoutLink[] = [], before?: string[][]): MapLayout =>
  layoutMap({ items: items.map((one) => (typeof one === 'string' ? item(one) : one)), links, before })

/** The items of each column from the left, each column top to bottom. */
const columnsOf = (laid: MapLayout, ids = laid.order.ranked): string[][] => {
  const xs = [...new Set(ids.map((id) => laid.cards[id]!.x))].sort((a, b) => a - b)
  return xs.map((x) => ids.filter((id) => laid.cards[id]!.x === x).sort((a, b) => laid.cards[a]!.y - laid.cards[b]!.y))
}

const boxesOf = (laid: MapLayout): Rect[] => [...Object.values(laid.cards), ...Object.values(laid.tags), ...(laid.heading ? [laid.heading] : [])]
const runsOf = (laid: MapLayout) => Object.fromEntries([...laid.cables, ...laid.reads].map((one) => [one.key, one.run]))
const overlapping = (boxes: Rect[]): boolean =>
  boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))

describe('the columns of the Map', () => {
  test('a link says "a ... b": b is to the left of a, whatever the words say', () => {
    for (const [a, b] of [['lid', 'box'], ['box', 'lid']] as const) {
      const laid = lay(['box', 'lid'], [link('one', a, b)])
      expect(laid.cards[b]!.x).toBeLessThan(laid.cards[a]!.x)
    }
  })

  test('an item’s column is the longest chain of links under it', () => {
    // d is on c and straight on a too: it stays right of c.
    const laid = lay(['a', 'b', 'c', 'd', 'e'], [link('1', 'b', 'a'), link('2', 'c', 'b'), link('3', 'd', 'c'), link('4', 'd', 'a'), link('5', 'e', 'a')])
    expect(columnsOf(laid).map((column) => [...column].sort())).toEqual([['a'], ['b', 'e'], ['c'], ['d']])
  })

  test('links are taken in order of id, and one that would close a circle counts for no column', () => {
    const links = [link('3', 'a', 'c'), link('1', 'b', 'a'), link('2', 'c', 'b')]
    // "3" says a is on c, which is on b, which is on a: it comes last by its id, so it is the one left out.
    expect(columnsOf(lay(['a', 'b', 'c'], links))).toEqual([['a'], ['b'], ['c']])
    expect(lay(['a', 'b', 'c'], links).cables).toHaveLength(6)
  })

  test('what an item reads is left of it, as under a link; what it stands on is not counted so', () => {
    const laid = lay([item('study', { reads: ['part'] }), item('part')])
    expect(columnsOf(laid)).toEqual([['part'], ['study']])
    expect(laid.reads.map((one) => one.words)).toEqual(['study reads part'])
  })

  test('a follower sits directly under what it stands on, one under the other, and its own links count for the two', () => {
    const items = [item('s2', { placedWith: 'bracket' }), item('lid'), item('bracket'), item('s1', { placedWith: 'bracket', reads: ['bracket'] }), item('on-s1', { placedWith: 's1' })]
    const laid = lay(items, [link('1', 'lid', 's2')])
    expect(columnsOf(laid)).toEqual([['bracket', 's1', 'on-s1', 's2'], ['lid']])
    const under = (top: string, low: string) => expect(laid.cards[low]!.y).toBe(laid.cards[top]!.y + laid.cards[top]!.height + 3 * GRID)
    under('bracket', 's1')
    under('s1', 'on-s1')
    under('on-s1', 's2')
    expect(laid.reads.map((one) => one.words)).toEqual(['on-s1 stands on s1', 's1 stands on bracket', 's2 stands on bracket'])
  })

  test('items that stand on each other in a circle are all still laid', () => {
    const laid = lay([item('a', { placedWith: 'gone' }), item('b', { placedWith: 'c' }), item('c', { placedWith: 'b' })])
    expect(Object.keys(laid.cards).sort()).toEqual(['a', 'b', 'c'])
    expect(overlapping(boxesOf(laid))).toBe(false)
  })

  test('what is joined to nothing stands in a column at the right, under its heading', () => {
    const laid = lay(['zeta', 'box', 'alone', 'lid'], [link('1', 'lid', 'box')])
    expect(laid.order).toMatchObject({ ranked: ['box', 'lid'], loose: ['alone', 'zeta'] })
    const rightmost = Math.max(...['box', 'lid'].map((id) => laid.cards[id]!.x + laid.cards[id]!.width), ...Object.values(laid.tags).map((tag) => tag.x + tag.width))
    expect(laid.heading!.x).toBeGreaterThan(rightmost)
    for (const id of ['alone', 'zeta']) {
      expect(laid.cards[id]!.x).toBe(laid.heading!.x)
      expect(laid.cards[id]!.y).toBeGreaterThan(laid.heading!.y + laid.heading!.height)
    }
    expect(lay(['box', 'lid'], [link('1', 'lid', 'box')]).heading).toBeNull()
  })

  describe('where nothing is joined to anything', () => {
    const seven = ['g', 'c', 'a', 'f', 'b', 'e', 'd']
    const rows = (width: number | undefined, items: Array<LayoutItem | string> = seven, links: LayoutLink[] = []): MapLayout =>
      layoutMap({ items: items.map((one) => (typeof one === 'string' ? item(one) : one)), links, width })
    /** The ids of each row from the top, each row left to right. */
    const rowsOf = (laid: MapLayout): string[][] => {
      const ys = [...new Set(laid.order.loose.map((id) => laid.cards[id]!.y))].sort((a, b) => a - b)
      return ys.map((y) => laid.order.loose.filter((id) => laid.cards[id]!.y === y).sort((a, b) => laid.cards[a]!.x - laid.cards[b]!.x))
    }
    /** The least a board must be wide to hold this many cards beside each other. */
    const holds = (across: number): number => across * CARD.width + (across - 1) * 2 * GRID + 2 * GRID

    test('the cards lie in rows by id, with no heading and no side column', () => {
      const laid = rows(holds(3))
      expect(laid.heading).toBeNull()
      expect(rowsOf(laid)).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['g']])
      expect(laid.order).toMatchObject({ ranked: [], loose: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })
      expect(overlapping(boxesOf(laid))).toBe(false)
    })

    test('a row holds as many as the board is wide at 100 %, all that is drawn within it, and one at the least', () => {
      for (const across of [1, 2, 3, 5]) {
        expect(rowsOf(rows(holds(across)))[0]).toHaveLength(across)
        expect(rows(holds(across)).bounds.width).toBeLessThanOrEqual(holds(across))
        expect(rowsOf(rows(holds(across + 1) - 1))[0]).toHaveLength(across)
      }
      expect(rowsOf(rows(40)).map((row) => row.length)).toEqual([1, 1, 1, 1, 1, 1, 1])
    })

    test('before the board has been measured, a row holds three', () => {
      expect(rowsOf(rows(undefined))[0]).toHaveLength(3)
    })

    test('a row begins under the tallest card of the one above', () => {
      const laid = rows(holds(2), [item('a'), item('b', { height: 400 }), item('c'), item('d')])
      expect(laid.cards.b!.height).toBe(408)
      expect([laid.cards.c!.y, laid.cards.d!.y]).toEqual([laid.cards.b!.y + 408 + 2 * GRID, laid.cards.b!.y + 408 + 2 * GRID])
    })

    test('the order before in this run holds, as it does in the side column', () => {
      expect(rowsOf(layoutMap({ items: ['a', 'b', 'c'].map((id) => item(id)), links: [], before: [['c', 'a']], width: holds(2) }))).toEqual([['c', 'a'], ['b']])
    })

    test('a link with only one item there joins nothing: its tag lies under the rows', () => {
      const laid = rows(holds(3), seven, [link('1', 'a', 'gone', { joined: false }), link('2', 'b', 'gone', { joined: false })])
      expect(laid.heading).toBeNull()
      const lowest = Math.max(...Object.values(laid.cards).map((card) => card.y + card.height))
      for (const tag of Object.values(laid.tags)) expect(tag.y).toBeGreaterThan(lowest)
      expect(overlapping(boxesOf(laid))).toBe(false)
    })

    test.each<[string, Array<LayoutItem | string>, LayoutLink[]]>([
      ['a link', ['a', 'b', 'c'], [link('1', 'b', 'a')]],
      ['one that stands on another', [item('a'), item('b', { placedWith: 'a' }), 'c'], []],
      ['one that reads another', [item('a'), item('b', { reads: ['a'] }), 'c'], []]
    ])('with %s, what is left stands in the side column under its heading, however wide the board', (_, items, links) => {
      const laid = rows(holds(5), items, links)
      expect(laid.heading).not.toBeNull()
      expect(laid.order.loose).toEqual(['c'])
      expect(laid).toEqual(rows(holds(1), items, links))
      expect(joinsNothing(items.map((one) => (typeof one === 'string' ? item(one) : one)), links)).toBe(false)
    })

    test('is what `joinsNothing` says, which is when the width counts', () => {
      expect(joinsNothing(seven.map((id) => item(id)), [])).toBe(true)
      expect(joinsNothing([item('a', { reads: ['gone'] }), item('b', { placedWith: 'gone' })], [link('1', 'a', 'gone', { joined: false })])).toBe(true)
    })
  })

  test('within a column the order goes by where what each joins is, so that cables need not cross', () => {
    // By their ids, p would stand over q, though p is on b, which is under a: the two links would cross.
    const laid = lay(['a', 'b', 'p', 'q'], [link('1', 'p', 'b'), link('2', 'q', 'a')])
    const [first, second] = columnsOf(laid)
    expect(second!.indexOf('q') < second!.indexOf('p')).toBe(first!.indexOf('a') < first!.indexOf('b'))
    expect(laid.crossings).toEqual([])
  })

  test('a tie goes to the order before, and then to the id', () => {
    const links = [link('1', 'top', 'x'), link('2', 'top', 'y')]
    expect(columnsOf(lay(['top', 'y', 'x'], links))[0]).toEqual(['x', 'y'])
    expect(columnsOf(lay(['top', 'y', 'x'], links, [['y', 'x'], ['top']]))[0]).toEqual(['y', 'x'])
    expect(lay(['n', 'm'], [], [['n', 'm']]).order.loose).toEqual(['n', 'm'])
    expect(lay(['n', 'm']).order.loose).toEqual(['m', 'n'])
  })

  test('says its own order, which is the next one’s order before', () => {
    const links = [link('1', 'top', 'x'), link('2', 'top', 'y')]
    expect(lay(['top', 'y', 'x'], links).units).toEqual([['x', 'y'], ['top']])
  })

  test('a link’s tag hangs in the channel between its two items’ columns', () => {
    const laid = lay(['a', 'b'], [link('1', 'b', 'a')])
    const tag = laid.tags['1']!
    expect(tag).toMatchObject({ width: LINK_TAG.width, height: LINK_TAG.height })
    expect(tag.x).toBeGreaterThan(laid.cards.a!.x + laid.cards.a!.width)
    expect(tag.x + tag.width).toBeLessThan(laid.cards.b!.x)
    expect(laid.cables.map((one) => [one.link, one.side, one.run.from, one.run.to])).toEqual([['1', 'a', 'left', 'right'], ['1', 'b', 'right', 'left']])
  })

  test('a link with an item that is gone has a tag, clear of all else, and no cable', () => {
    for (const items of [['box', 'lid'], ['box']]) {
      const laid = lay(items, [link('1', 'box', 'lamp', { joined: false })])
      expect(laid.tags['1']).toBeDefined()
      expect(laid.cables).toEqual([])
      expect(overlapping(boxesOf(laid))).toBe(false)
    }
  })

  test('a card is as tall as it is said to be, up to the next dot, and never lower than the least', () => {
    const laid = lay([item('a', { height: 100 }), item('b', { height: 401 })])
    expect(laid.cards.a!.height).toBe(CARD.height)
    expect(laid.cards.b!.height).toBe(408)
    expect(overlapping(boxesOf(laid))).toBe(false)
  })

  test('tabs go through the cards by column then down, and through the tags the same way', () => {
    const laid = lay(['a', 'b', 'c', 'd'], [link('z', 'b', 'a'), link('a', 'd', 'c'), link('m', 'c', 'b')])
    const byPlace = <T,>(ids: T[], at: (id: T) => Rect): T[] => [...ids].sort((p, q) => at(p).x - at(q).x || at(p).y - at(q).y)
    expect(laid.order.ranked).toEqual(byPlace(laid.order.ranked, (id) => laid.cards[id]!))
    expect(laid.order.links).toEqual(byPlace(laid.order.links, (id) => laid.tags[id]!))
  })

  test('nothing at all is nothing', () => {
    expect(lay([])).toMatchObject({ cards: {}, tags: {}, cables: [], reads: [], heading: null })
  })
})

describe('the ghost card, which "New item" is', () => {
  const holds = (across: number): number => across * CARD.width + (across - 1) * 2 * GRID + 2 * GRID
  const ghostly = (over: Partial<MapInput> & { ids?: Array<LayoutItem | string> } = {}): MapLayout => {
    const { ids = [], ...rest } = over
    return layoutMap({ items: ids.map((one) => (typeof one === 'string' ? item(one) : one)), links: [], ghost: true, ...rest })
  }
  const clear = (laid: MapLayout): boolean => !overlapping([...boxesOf(laid), laid.ghost!])

  test('there is none unless asked for', () => {
    expect(lay(['a']).ghost).toBeNull()
    expect(lay([]).ghost).toBeNull()
  })

  test('is as large as a card, and alone on an empty board, which it makes the bounds of', () => {
    const laid = ghostly()
    expect(laid.ghost).toMatchObject(CARD)
    expect(laid.bounds.width).toBeGreaterThanOrEqual(CARD.width)
    expect(laid.bounds.x).toBeLessThan(laid.ghost!.x)
  })

  test('where nothing is joined it takes the next place of the rows', () => {
    const beside = ghostly({ ids: ['a', 'b'], width: holds(3) })
    expect(beside.ghost!.y).toBe(beside.cards.a!.y)
    expect(beside.ghost!.x).toBe(2 * beside.cards.b!.x - beside.cards.a!.x)
    const next = ghostly({ ids: ['a', 'b', 'c'], width: holds(3) })
    expect(next.ghost!.x).toBe(next.cards.a!.x)
    expect(next.ghost!.y).toBe(next.cards.a!.y + CARD.height + 2 * GRID)
    for (const laid of [beside, next]) expect(clear(laid)).toBe(true)
  })

  test('the cards and their order are as they are without it', () => {
    const ids = ['a', 'b', 'c', 'd']
    const links = [link('1', 'b', 'a')]
    const without = lay(ids, links)
    const with_ = ghostly({ ids, links })
    expect(with_.cards).toEqual(without.cards)
    expect(with_.tags).toEqual(without.tags)
    expect(with_.order).toEqual(without.order)
  })

  test('ends the side column, under its last card', () => {
    const laid = ghostly({ ids: ['a', 'b', 'c', 'd'], links: [link('1', 'b', 'a')] })
    const last = laid.cards[laid.order.loose.at(-1)!]!
    expect(laid.ghost).toMatchObject({ x: last.x, y: last.y + last.height + 2 * GRID })
    expect(clear(laid)).toBe(true)
  })

  test('with nothing in a side column it stands right of all the rest, at the top', () => {
    const laid = ghostly({ ids: ['a', 'b'], links: [link('1', 'b', 'a')] })
    const rightmost = Math.max(...boxesOf(laid).map((box) => box.x + box.width))
    expect(laid.ghost!.x).toBeGreaterThan(rightmost)
    expect(laid.ghost!.y).toBe(Math.min(...boxesOf(laid).map((box) => box.y)))
    expect(laid.heading).toBeNull()
    expect(laid.bounds.x + laid.bounds.width).toBeGreaterThan(laid.ghost!.x + laid.ghost!.width)
  })

  test.each<[string, Array<LayoutItem | string>, LayoutLink[]]>([
    ['rows', ['a'], [link('1', 'a', 'gone', { joined: false })]],
    ['a side column', ['a', 'b', 'c'], [link('1', 'b', 'a'), link('2', 'gone', 'never', { joined: false })]],
    ['no items', [], [link('1', 'x', 'y', { joined: false })]]
  ])('a tag with no card of its own is clear of it: %s', (_, ids, links) => {
    expect(clear(ghostly({ ids, links }))).toBe(true)
  })
})

/** Numbers from a seed, the same for the same one (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A project made up from a seed: some items stand on others, some read others, some cards are taller. */
function project(seed: number, items: number, links: number): MapInput {
  const next = random(seed)
  const below = (n: number): number => Math.floor(next() * n)
  const ids = Array.from({ length: items }, (_, n) => `i${n}`)
  const made = ids.map((id, n): LayoutItem => {
    const placedWith = n > 0 && next() < 0.1 ? ids[below(n)]! : null
    const reads = n > 0 && next() < 0.12 ? [ids[below(n)]!] : []
    return { id, placedWith, reads: placedWith && next() < 0.5 ? [placedWith, ...reads] : reads, ...(next() < 0.15 ? { height: CARD.height + below(200) } : {}) }
  })
  const joins: LayoutLink[] = []
  for (let n = 0; n < links && items > 1; n++) {
    const a = below(items)
    const b = (a + 1 + below(items - 1)) % items
    joins.push({ id: `l${String(n).padStart(3, '0')}`, a: ids[a]!, b: next() < 0.03 ? 'gone' : ids[b]!, joined: true })
  }
  return { items: made, links: joins.map((one) => (one.b === 'gone' ? { ...one, joined: false } : one)) }
}

describe('many made-up projects', () => {
  /** Mostly of the size a project has, and some up to the most links there may be. */
  const projects = Array.from({ length: 300 }, (_, seed) => {
    const next = random(seed + 7000)
    const items = seed % 25 === 0 ? 40 + Math.floor(next() * 21) : 1 + Math.floor(next() * 14)
    const links = seed % 25 === 0 ? 50 + Math.floor(next() * 51) : Math.floor(next() * Math.min(16, items * 2))
    return project(seed, items, links)
  })

  test('no routed cable or line shares a stretch, meets another but straight across, or enters a card, a tag or the heading', () => {
    const wrong: string[] = []
    for (const [seed, input] of projects.entries()) {
      const laid = layoutMap(input)
      if (overlapping(boxesOf(laid))) wrong.push(`${seed}: boxes overlap`)
      wrong.push(...brokenRules(runsOf(laid), boxesOf(laid)).map((rule) => `${seed}: ${rule}`))
      const wires = input.links.filter((one) => one.joined).length * 2
      if (laid.cables.length !== wires) wrong.push(`${seed}: ${laid.cables.length} cables for ${wires}`)
    }
    expect(wrong.slice(0, 10)).toEqual([])
  }, 60_000)

  test('in a project of the usual size hardly any wire is left straight', () => {
    let wires = 0
    let straight = 0
    for (const [seed, input] of projects.entries()) {
      if (seed % 25 === 0) continue
      const runs = Object.values(runsOf(layoutMap(input)))
      wires += runs.length
      straight += runs.filter((run) => run.straight).length
    }
    expect(wires).toBeGreaterThan(2000)
    expect(straight / wires).toBeLessThan(0.01)
  }, 60_000)

  test('at 60 items and the most links there may be, the router takes no more steps than its budget, the same each time', () => {
    const over: string[] = []
    const other: string[] = []
    let most = 0
    for (let seed = 0; seed < projects.length; seed++) {
      const input = project(seed, 60, MOST_LINKS)
      const { spent } = counted(input).routed
      most = Math.max(most, spent)
      if (spent > BUDGET) over.push(`${seed}: ${spent}`)
      const again = counted(input).routed.spent
      if (again !== spent) other.push(`${seed}: ${spent}, then ${again}`)
    }
    expect({ over, other }).toEqual({ over: [], other: [] })
    // Some of them use it all: the budget is what stops them, and the count is the router's own.
    expect(most).toBe(BUDGET)
  }, 300_000)

  test('a graph with more wires than its budget routes stops at it: the rest are straight, and what is routed keeps the rules', () => {
    // The most links, and each item reading two others too, each of which is a line more to route.
    const base = project(2, 60, MOST_LINKS)
    const items = base.items.map((one, n) => ({ ...one, placedWith: null, reads: [`i${(n + 7) % 60}`, `i${(n + 20) % 60}`] }))
    const { laid, routed } = counted({ items, links: base.links })
    expect(routed.spent).toBe(BUDGET)
    const runs = runsOf(laid)
    // Every wire is drawn, as a route or as a straight line from one end to the other.
    expect(Object.keys(runs).sort()).toEqual(Object.keys(routed.runs).sort())
    expect(laid.cables).toHaveLength(2 * base.links.filter((one) => one.joined).length)
    expect(laid.reads).toHaveLength(2 * items.length)
    const straight = Object.values(runs).filter((run) => run.straight)
    expect(straight.length).toBeGreaterThan(0)
    expect(straight.length).toBeLessThan(Object.keys(runs).length)
    for (const run of straight) expect(run.points).toHaveLength(2)
    expect(brokenRules(runs, boxesOf(laid))).toEqual([])
  })

  test('with the ghost card too, nothing enters it, and no box lies over it', () => {
    const wrong: string[] = []
    for (const [seed, input] of projects.entries()) {
      const laid = layoutMap({ ...input, ghost: true })
      const boxes = [...boxesOf(laid), laid.ghost!]
      if (overlapping(boxes)) wrong.push(`${seed}: boxes overlap`)
      wrong.push(...brokenRules(runsOf(laid), boxes).map((rule) => `${seed}: ${rule}`))
    }
    expect(wrong.slice(0, 10)).toEqual([])
  }, 60_000)

  // The time of the rest of a layout: its ranks, the order within them and the gaps at the crossings. What bounds the
  // router is its budget of steps, which the two tests above count: this one does not guard that limit.
  test('with 60 items and the most links there may be, 100, a project is laid in under 300 ms, however busy the machine', () => {
    layoutMap(project(1, 60, 100))
    for (const seed of [2, 3, 4, 5, 6]) {
      const input = project(seed, 60, 100)
      // An idle desktop takes under half of 150 ms. A wall clock cannot hold even that on a machine with other work, so
      // the bound is 300: still the end of a layout several times as slow.
      // The quickest of five: a pause that is the machine's own says nothing of the layout.
      const took = Math.min(
        ...Array.from({ length: 5 }, () => {
          const from = performance.now()
          layoutMap(input)
          return performance.now() - from
        })
      )
      expect(took, `seed ${seed}`).toBeLessThan(300)
    }
  }, 60_000)

  test('the same project is laid the same, however its items and links are listed', () => {
    for (const seed of [0, 11, 25, 50]) {
      const input = projects[seed]!
      expect(layoutMap({ items: [...input.items].reverse(), links: [...input.links].reverse() })).toEqual(layoutMap(input))
    }
  })
})
