import type { Frame } from '@molda/sdk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import { assemblyExplode, explodedItems } from './assemblyExplode'

beforeEach(() => assemblyExplode.reset())

const at = (x: number, y = 0, z = 0): Frame => ({ position: [x, y, z], rotation: [0, 90, 0] })
const item = (id: string, frame: Frame | null, placedWith: string | null = null): ItemState =>
  ({ id, toolkit: 't', kind: 'k', kindName: 'K', state: 'ready', frame, placedWith }) as unknown as ItemState
const positions = (items: ItemState[]): Record<string, number[]> => Object.fromEntries(items.map((one) => [one.id, one.frame ? [...one.frame.position] : []]))

describe('what the person set for the Assembly, for the run', () => {
  test('is off at first, then what they set, for each project by itself', () => {
    expect(assemblyExplode.of('p1')).toEqual({ on: false, amount: 0.5 })
    assemblyExplode.set('p1', { on: true })
    assemblyExplode.set('p1', { amount: 0.8 })
    expect(assemblyExplode.of('p1')).toEqual({ on: true, amount: 0.8 })
    expect(assemblyExplode.of('p2')).toEqual({ on: false, amount: 0.5 })
  })

  test('keeps the amount between 0 and 1, and holds the same object until it changes', () => {
    assemblyExplode.set('p1', { amount: 7 })
    expect(assemblyExplode.of('p1').amount).toBe(1)
    assemblyExplode.set('p1', { amount: -2 })
    expect(assemblyExplode.of('p1').amount).toBe(0)
    const before = assemblyExplode.of('p1')
    assemblyExplode.set('p1', { amount: 0 })
    expect(assemblyExplode.of('p1')).toBe(before)
  })

  test('tells who listens of a change, and of none that changes nothing', () => {
    const told = vi.fn()
    const off = assemblyExplode.subscribe(told)
    assemblyExplode.set('p1', { on: true })
    assemblyExplode.set('p1', { on: true })
    expect(told).toHaveBeenCalledTimes(1)
    off()
    assemblyExplode.set('p1', { on: false })
    expect(told).toHaveBeenCalledTimes(1)
  })
})

describe('explodedItems', () => {
  const items = [item('a', at(0)), item('b', at(100)), item('c', at(0, 100)), item('d', at(100, 100))]

  test('with the switch off, or an amount of nothing, is the items as they are', () => {
    expect(explodedItems(items, { on: false, amount: 1 })).toBe(items)
    expect(explodedItems(items, { on: true, amount: 0 })).toBe(items)
  })

  test('moves each item that stands by itself out from the centre of those, by the amount of its distance from it', () => {
    const out = explodedItems(items, { on: true, amount: 1 })
    // The centre is (50, 50): each is twice as far from it.
    expect(positions(out)).toEqual({ a: [-50, -50, 0], b: [150, -50, 0], c: [-50, 150, 0], d: [150, 150, 0] })
    expect(positions(explodedItems(items, { on: true, amount: 0.5 })).a).toEqual([-25, -25, 0])
  })

  test('keeps what else a frame says, and does not change the items it was given', () => {
    const out = explodedItems(items, { on: true, amount: 1 })
    expect(out[0]!.frame!.rotation).toEqual([0, 90, 0])
    expect(out[0]).toMatchObject({ id: 'a', toolkit: 't', kind: 'k' })
    expect(items[0]!.frame!.position).toEqual([0, 0, 0])
  })

  test('moves a follower with what it stands on, by the same, however long the chain', () => {
    const chain = [...items, item('lid', at(0), 'a'), item('knob', at(0), 'lid')]
    const out = positions(explodedItems(chain, { on: true, amount: 1 }))
    expect(out.lid).toEqual(out.a)
    expect(out.knob).toEqual(out.a)
    // Followers are no part of the centre: the same as without them.
    expect(out.b).toEqual([150, -50, 0])
  })

  test('leaves alone an item that is not placed, and a follower of one that is not', () => {
    const more = [...items, item('free', null), item('rider', null, 'free')]
    const out = explodedItems(more, { on: true, amount: 1 })
    expect(out.find((one) => one.id === 'free')!.frame).toBeNull()
    expect(out.find((one) => one.id === 'rider')!.frame).toBeNull()
  })

  test('moves an item that is on the centre nowhere, and a lone item too', () => {
    expect(positions(explodedItems([item('only', at(5, 5, 5))], { on: true, amount: 1 }))).toEqual({ only: [5, 5, 5] })
  })
})
