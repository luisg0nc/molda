import type { Frame } from '@molda/sdk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import { assemblyExplode, type Explode, type ExplodeWay, explodeMoves } from './assemblyExplode'

beforeEach(() => assemblyExplode.reset())

const at = (x: number, y = 0, z = 0): Frame => ({ position: [x, y, z], rotation: [0, 90, 0] })
const item = (id: string, frame: Frame | null, placedWith: string | null = null): ItemState =>
  ({ id, toolkit: 't', kind: 'k', kindName: 'K', state: 'ready', frame, placedWith }) as unknown as ItemState
const positions = (items: ItemState[]): Record<string, number[]> => Object.fromEntries(items.map((one) => [one.id, one.frame ? [...one.frame.position] : []]))
const ex = (on: boolean, amount: number, way: ExplodeWay = 'middle'): Explode => ({ on, amount, way })

/** The items as the Assembly's scene draws them, each frame moved by `explodeMoves`; the same list when nothing moves. */
function explodedItems(items: ItemState[], explode: Explode): ItemState[] {
  const moves = explodeMoves(items, explode)
  if (Object.keys(moves).length === 0) return items
  return items.map((one) => {
    const move = Object.hasOwn(moves, one.id) ? moves[one.id]! : null
    if (!move || !one.frame) return one
    const { position, rotation } = one.frame
    return { ...one, frame: { position: [position[0] + move[0], position[1] + move[1], position[2] + move[2]], rotation: [...rotation] } }
  })
}

describe('what the person set for the Assembly, for the run', () => {
  test('is off at first, then what they set, for each project by itself', () => {
    expect(assemblyExplode.of('p1')).toEqual({ on: false, amount: 0.5, way: 'middle' })
    assemblyExplode.set('p1', { on: true })
    assemblyExplode.set('p1', { amount: 0.8 })
    assemblyExplode.set('p1', { way: 'z' })
    expect(assemblyExplode.of('p1')).toEqual({ on: true, amount: 0.8, way: 'z' })
    expect(assemblyExplode.of('p2')).toEqual({ on: false, amount: 0.5, way: 'middle' })
  })

  test('keeps the amount between 0 and 1, a way it knows, and holds the same object until it changes', () => {
    assemblyExplode.set('p1', { amount: 7 })
    expect(assemblyExplode.of('p1').amount).toBe(1)
    assemblyExplode.set('p1', { amount: -2 })
    expect(assemblyExplode.of('p1').amount).toBe(0)
    assemblyExplode.set('p1', { way: 'w' as ExplodeWay })
    expect(assemblyExplode.of('p1').way).toBe('middle')
    const before = assemblyExplode.of('p1')
    assemblyExplode.set('p1', { amount: 0 })
    expect(assemblyExplode.of('p1')).toBe(before)
  })

  test('tells who listens of a change, and of none that changes nothing; a project closed is forgotten', () => {
    const told = vi.fn()
    const off = assemblyExplode.subscribe(told)
    assemblyExplode.set('p1', { on: true })
    assemblyExplode.set('p1', { on: true })
    expect(told).toHaveBeenCalledTimes(1)
    assemblyExplode.forget('p1')
    expect(told).toHaveBeenCalledTimes(2)
    expect(assemblyExplode.of('p1').on).toBe(false)
    off()
    assemblyExplode.set('p1', { on: false })
    expect(told).toHaveBeenCalledTimes(2)
  })
})

describe('explodeMoves and explodedItems', () => {
  const items = [item('a', at(0)), item('b', at(100)), item('c', at(0, 100)), item('d', at(100, 100))]

  test('with the switch off, or an amount of nothing, move nothing', () => {
    expect(explodedItems(items, ex(false, 1))).toBe(items)
    expect(explodedItems(items, ex(true, 0))).toBe(items)
    expect(explodeMoves(items, ex(false, 1))).toEqual({})
  })

  test('move each item that stands by itself out from the centre of those, by the amount of its distance from it', () => {
    const out = explodedItems(items, ex(true, 1))
    // The centre is (50, 50): each is twice as far from it.
    expect(positions(out)).toEqual({ a: [-50, -50, 0], b: [150, -50, 0], c: [-50, 150, 0], d: [150, 150, 0] })
    expect(positions(explodedItems(items, ex(true, 0.5))).a).toEqual([-25, -25, 0])
    expect(explodeMoves(items, ex(true, 1))).toEqual({ a: [-50, -50, 0], b: [50, -50, 0], c: [-50, 50, 0], d: [50, 50, 0] })
  })

  test('along one axis, move along it alone, and an item on the middle of that axis not at all', () => {
    expect(explodeMoves(items, ex(true, 1, 'x'))).toEqual({ a: [-50, 0, 0], b: [50, 0, 0], c: [-50, 0, 0], d: [50, 0, 0] })
    expect(explodeMoves(items, ex(true, 1, 'y'))).toEqual({ a: [0, -50, 0], b: [0, -50, 0], c: [0, 50, 0], d: [0, 50, 0] })
    // All four stand at z 0: nothing moves up.
    expect(explodeMoves(items, ex(true, 1, 'z'))).toEqual({})
  })

  test('keep what else a frame says, and do not change the items given', () => {
    const out = explodedItems(items, ex(true, 1))
    expect(out[0]!.frame!.rotation).toEqual([0, 90, 0])
    expect(out[0]).toMatchObject({ id: 'a', toolkit: 't', kind: 'k' })
    expect(items[0]!.frame!.position).toEqual([0, 0, 0])
  })

  test('move a follower with what it stands on, by the same, however long the chain', () => {
    const chain = [...items, item('lid', at(0), 'a'), item('knob', at(0), 'lid')]
    const out = positions(explodedItems(chain, ex(true, 1)))
    expect(out.lid).toEqual(out.a)
    expect(out.knob).toEqual(out.a)
    // Followers are no part of the centre: the same as without them.
    expect(out.b).toEqual([150, -50, 0])
    expect(explodeMoves(chain, ex(true, 1)).knob).toEqual([-50, -50, 0])
  })

  test('leave alone an item that is not placed, and a follower of one that is not', () => {
    const more = [...items, item('free', null), item('rider', null, 'free')]
    const out = explodedItems(more, ex(true, 1))
    expect(out.find((one) => one.id === 'free')!.frame).toBeNull()
    expect(out.find((one) => one.id === 'rider')!.frame).toBeNull()
    expect(Object.keys(explodeMoves(more, ex(true, 1)))).toEqual(['a', 'b', 'c', 'd'])
  })

  test('move an item that is on the centre nowhere, and a lone item too', () => {
    expect(positions(explodedItems([item('only', at(5, 5, 5))], ex(true, 1)))).toEqual({ only: [5, 5, 5] })
  })
})
