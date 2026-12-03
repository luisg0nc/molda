import { useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { layoutMap, type MapLayout } from './ranks'
import { mapOrders, useMapLayout, type MapOf } from './useMapLayout'

// The real one, watched.
vi.mock('./ranks', async (original) => {
  const real = await original<typeof import('./ranks')>()
  return { ...real, layoutMap: vi.fn(real.layoutMap) }
})

const of = (over: Partial<MapOf> = {}): MapOf => ({
  items: [{ id: 'box', placedWith: null }, { id: 'lid', placedWith: null, reads: [] }],
  links: [{ id: 'one', a: 'lid', b: 'box', joined: true }],
  ...over
})

/** Whether the cards were drawn short, at each draw. */
const shorts: boolean[] = []

/**
 * The layouts of a Map drawn with each of these in turn: the harness holds the hook and draws itself again, which is
 * how a component is rendered again with no window.
 */
function drawn(all: MapOf[], project = 'p1', far = false): MapLayout[] {
  vi.mocked(layoutMap).mockClear()
  const seen: MapLayout[] = []
  function Harness() {
    const [i, setI] = useState(0)
    const world = useRef<HTMLDivElement>(null)
    const { layout, short } = useMapLayout(world, project, all[i]!, far)
    seen[i] = layout
    shorts[i] = short
    if (i < all.length - 1) setI(i + 1)
    return <div ref={world} />
  }
  renderToStaticMarkup(<Harness />)
  return seen
}

describe('the layout of the Map in the window', () => {
  beforeEach(() => mapOrders.clear())

  test('is worked out once for the same inputs, however often the Map is drawn and whatever objects carry them', () => {
    const [first, , third] = drawn([of(), of(), of()])
    expect(layoutMap).toHaveBeenCalledTimes(1)
    expect(third).toBe(first)
  })

  test.each<[string, Partial<MapOf>]>([
    ['an item', { items: [...of().items, { id: 'lamp', placedWith: null }] }],
    ['what an item stands on', { items: [{ id: 'box', placedWith: null }, { id: 'lid', placedWith: 'box' }] }],
    ['what an item reads', { items: [{ id: 'box', placedWith: null, reads: ['lid'] }, { id: 'lid', placedWith: null }] }],
    ['a link', { links: [] }],
    ['whether a link has both its items', { links: [{ id: 'one', a: 'lid', b: 'box', joined: false }] }]
  ])('is worked out again when %s changes', (_, changed) => {
    drawn([of(), of(changed)])
    expect(layoutMap).toHaveBeenCalledTimes(2)
  })

  test('takes the board’s width only where nothing is joined, so that a resize lays nothing else again', () => {
    drawn([of()])
    expect(vi.mocked(layoutMap).mock.calls[0]![0].width).toBeUndefined()
  })

  test('is the same far and near: the zoom moves nothing', () => {
    expect(drawn([of()], 'p1', true)).toEqual(drawn([of()], 'p1', false))
  })

  test('draws no card short before its height has been measured in full', () => {
    drawn([of()], 'p1', true)
    expect(shorts[0]).toBe(false)
  })

  test('keeps the order of the layout before, for this run, in each project of its own', () => {
    mapOrders.set('p1', [['y', 'x'], ['top']])
    const links = [{ id: '1', a: 'top', b: 'x', joined: true }, { id: '2', a: 'top', b: 'y', joined: true }]
    const items = ['top', 'x', 'y'].map((id) => ({ id, placedWith: null }))
    const [mine] = drawn([of({ items, links })])
    expect(mine!.units[0]).toEqual(['y', 'x'])
    const [other] = drawn([of({ items, links })], 'p2')
    expect(other!.units[0]).toEqual(['x', 'y'])
  })
})
