import type { Vec3 } from '@molda/sdk'
import { afterEach, describe, expect, test } from 'vitest'
import { sceneControls } from '../scene/controls'
import { nothingApart, offsetWords, ONE_PART, type PartBox, partsExplode, partsOffsets, SHARED_MIDDLE } from './partsExplode'

afterEach(() => {
  partsExplode.reset()
  sceneControls.reset()
})

const box = (ref: string, min: Vec3, max: Vec3): PartBox => ({ ref, min, max })
/** Three parts in a row along X, each 10 wide: their box is 50 by 10 by 10. */
const ROW = [box('lamp/a', [0, 0, 0], [10, 10, 10]), box('lamp/b', [20, 0, 0], [30, 10, 10]), box('lamp/c', [40, 0, 0], [50, 10, 10])]
/** Half the diagonal of that box. */
const REACH = Math.hypot(50, 10, 10) / 2

const near = (offsets: Record<string, Vec3>): Record<string, number[]> =>
  Object.fromEntries(Object.entries(offsets).map(([ref, by]) => [ref, by.map((n) => Math.round(n * 1000) / 1000 + 0)]))

describe('where the parts go', () => {
  test('from the middle: each away along the line through its own middle, the furthest by the reach times the amount', () => {
    const offsets = partsOffsets(ROW, { way: 'middle', amount: 1 })
    // The middle one is at the middle: it stays.
    expect(Object.keys(offsets).sort()).toEqual(['lamp/a', 'lamp/c'])
    expect(offsets['lamp/a']![0]).toBeCloseTo(-REACH)
    expect(offsets['lamp/c']![0]).toBeCloseTo(REACH)
    expect(near(partsOffsets(ROW, { way: 'middle', amount: 0.5 }))['lamp/c']![0]).toBeCloseTo(REACH / 2, 2)
  })

  test('along an axis: in order along it and spread evenly about the middle one, or up from the lowest for Z', () => {
    const along = partsOffsets(ROW, { way: 'x', amount: 1 })
    expect(along['lamp/a']![0]).toBeCloseTo(-REACH)
    expect(along['lamp/b']).toBeUndefined()
    expect(along['lamp/c']![0]).toBeCloseTo(REACH)
    // Along Y they all stand at one place: they are spread in the order they were given.
    const across = partsOffsets(ROW, { way: 'y', amount: 1 })
    expect([across['lamp/a']![1], across['lamp/c']![1]].map((n) => Math.sign(n))).toEqual([-1, 1])
    const up = partsOffsets(ROW, { way: 'z', amount: 1 })
    expect(up['lamp/a']).toBeUndefined()
    expect(up['lamp/b']![2]).toBeCloseTo(REACH / 2)
    expect(up['lamp/c']![2]).toBeCloseTo(REACH)
  })

  test('none for one part, an amount of nothing, or parts that share a middle, which say why', () => {
    expect(partsOffsets(ROW.slice(0, 1), { way: 'middle', amount: 1 })).toEqual({})
    expect(partsOffsets(ROW, { way: 'x', amount: 0 })).toEqual({})
    expect(nothingApart(ROW.slice(0, 1), 'x')).toBe(ONE_PART)
    const nested = [box('lamp/out', [0, 0, 0], [10, 10, 10]), box('lamp/in', [4, 4, 4], [6, 6, 6])]
    expect(nothingApart(nested, 'middle')).toBe(SHARED_MIDDLE)
    expect(nothingApart(nested, 'z')).toBeNull()
    expect(nothingApart(ROW, 'middle')).toBeNull()
  })
})

describe('whose offsets they are', () => {
  test('its own are those it set; another set meanwhile turns it off, and they stay', () => {
    partsExplode.set('p', 'lamp', { on: true })
    partsExplode.move('p', 'lamp', { 'lamp/a': [-5, 0, 0] })
    expect(partsExplode.owns('p', 'lamp')).toBe(true)
    expect(partsExplode.apart('p', 'lamp')).toBe(true)
    sceneControls.set('p', 'lamp', { offsets: { 'lamp/a': [0, 0, 9] } })
    expect(partsExplode.of('p', 'lamp').on).toBe(false)
    expect(partsExplode.owns('p', 'lamp')).toBe(false)
    expect(sceneControls.get('p', 'lamp').offsets).toEqual({ 'lamp/a': [0, 0, 9] })
  })

  test("a Clear of another's (none at all) turns it off too", () => {
    partsExplode.set('p', 'lamp', { on: true })
    partsExplode.move('p', 'lamp', { 'lamp/a': [-5, 0, 0] })
    sceneControls.set('p', 'lamp', { offsets: {} })
    expect(partsExplode.of('p', 'lamp').on).toBe(false)
  })

  test("turned on, it takes another's offsets over, and empties the item's cut", () => {
    sceneControls.set('p', 'lamp', { offsets: { 'lamp/a': [0, 0, 9] }, clip: { at: [0, 0, 1], normal: [0, 0, 1] } })
    partsExplode.set('p', 'lamp', { on: true })
    expect(sceneControls.get('p', 'lamp').clip).toBeNull()
    expect(partsExplode.owns('p', 'lamp')).toBe(true)
    expect(partsExplode.of('p', 'lamp').on).toBe(true)
  })

  test('a cut set while it is on turns it off and puts its own parts back', () => {
    partsExplode.set('p', 'lamp', { on: true })
    partsExplode.move('p', 'lamp', { 'lamp/a': [-5, 0, 0] })
    sceneControls.set('p', 'lamp', { clip: { at: [0, 0, 1], normal: [0, 0, 1] } })
    expect(partsExplode.of('p', 'lamp').on).toBe(false)
    expect(sceneControls.get('p', 'lamp').offsets).toEqual({})
    expect(sceneControls.get('p', 'lamp').clip).not.toBeNull()
  })

  test("a project's close takes its own off and leaves another's", () => {
    partsExplode.set('p', 'lamp', { on: true })
    partsExplode.move('p', 'lamp', { 'lamp/a': [-5, 0, 0] })
    partsExplode.set('p', 'fan', { on: true })
    partsExplode.move('p', 'fan', { 'fan/a': [-5, 0, 0] })
    sceneControls.set('p', 'fan', { offsets: { 'fan/a': [0, 0, 9] } })
    partsExplode.forget('p')
    expect(sceneControls.get('p', 'lamp').offsets).toEqual({})
    expect(sceneControls.get('p', 'fan').offsets).toEqual({ 'fan/a': [0, 0, 9] })
    expect(partsExplode.of('p', 'lamp').on).toBe(false)
  })

  test('words of offsets are the same for the same moves in any order, and leave out a move of nothing', () => {
    expect(offsetWords({ b: [1, 0, 0], a: [0, 2, 0], c: [0, 0, 0] })).toBe(offsetWords({ a: [0, 2, 0], b: [1, 0, 0] }))
  })
})
