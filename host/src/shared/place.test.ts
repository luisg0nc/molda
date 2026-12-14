import { ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { ItemState } from './items'
import { assemblyEmptyLine, assemblyOf, awaitsPlace, besidePlaced, type Box, boxAt, drawnInAssembly, PLACE_GAP, unplacedLine } from './place'

const box = (min: number, max: number): Box => ({ min: [min, -5, 0], max: [max, 5, 10] })

describe('where Place puts an item', () => {
  test('at the origin when nothing is placed, whatever its own bounds', () => {
    expect(besidePlaced([], box(-40, 40))).toEqual({ position: [0, 0, 0], rotation: [0, 0, 0] })
    expect(besidePlaced([], null)).toEqual(ORIGIN)
  })

  test('along +X, 10 mm past the furthest of two placed items, by its own bounds', () => {
    expect(PLACE_GAP).toBe(10)
    // The placed ones reach to x = 25 and to x = 90: its near side, 15 mm before its origin, stands at 100.
    expect(besidePlaced([box(-25, 25), box(60, 90)], box(-15, 15))).toEqual({ position: [115, 0, 0], rotation: [0, 0, 0] })
    expect(besidePlaced([box(60, 90), box(-25, 25)], box(5, 20))).toEqual({ position: [95, 0, 0], rotation: [0, 0, 0] })
  })

  test("with nothing of its own to measure, its origin goes past the gap", () => {
    expect(besidePlaced([box(0, 30)], null).position).toEqual([40, 0, 0])
  })

  test('to a thousandth of a millimetre, never closer than the gap', () => {
    expect(besidePlaced([box(0, 10.00000001)], box(-1, 1)).position[0]).toBe(21.001)
    expect(besidePlaced([box(0, 0.1 + 0.2)], null).position[0]).toBe(10.3)
  })
})

describe('the box of a placed item in the project', () => {
  test('is its own box, turned and moved by its frame', () => {
    const turned = boxAt({ min: [0, 0, 0], max: [20, 4, 1] }, { position: [100, 0, 0], rotation: [0, 0, 90] })
    expect(turned.min.map(Math.round)).toEqual([96, 0, 0])
    expect(turned.max.map(Math.round)).toEqual([100, 20, 1])
  })

  test('is the point where it stands, for one that draws nothing', () => {
    expect(boxAt(null, { position: [7, 8, 9], rotation: [0, 0, 45] })).toEqual({ min: [7, 8, 9], max: [7, 8, 9] })
  })
})

describe('what Claude is told of the items that are not placed', () => {
  test('is nothing when all are', () => expect(unplacedLine([])).toBe(''))

  test('names them, and the tool that places one', () => {
    expect(unplacedLine(['lid', 'ctl'])).toBe('Not placed in the Assembly yet: lid, ctl. mcp__molda__item_place places one.')
  })

  test('names ten at most, and counts the rest', () => {
    const many = Array.from({ length: 13 }, (_, i) => `p${i}`)
    expect(unplacedLine(many)).toBe('Not placed in the Assembly yet: p0, p1, p2, p3, p4, p5, p6, p7, p8, p9 and 3 more. mcp__molda__item_place places one.')
  })
})

describe('the Assembly with nothing in it', () => {
  test('has no line while something is placed: the scene speaks for what is placed', () => {
    expect(assemblyEmptyLine(1, false)).toBeNull()
    expect(assemblyEmptyLine(1, true)).toBeNull()
  })

  test('says in one line that nothing is placed, and whether anything is built', () => {
    expect(assemblyEmptyLine(0, false)).toBe('Nothing is placed or built yet.')
    expect(assemblyEmptyLine(0, true)).toBe('Nothing is placed yet.')
  })
})

const stands = (id: string, over: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: { position: [0, 0, 0], rotation: [0, 0, 0] }, placedWith: null, state: 'ready', views: [], ...over
})

describe('whether the Assembly draws a reference', () => {
  test('its switch begins off, as that of an item that stands on another does, and every other begins on', () => {
    expect(drawnInAssembly(stands('rig', { reference: true }), new Map())).toBe(false)
    expect(drawnInAssembly(stands('rig'), new Map())).toBe(true)
    expect(drawnInAssembly(stands('rig', { placedWith: 'lid' }), new Map())).toBe(false)
  })

  test('is as the person switched it, either way', () => {
    expect(drawnInAssembly(stands('rig', { reference: true }), new Map([['rig', true]]))).toBe(true)
    expect(drawnInAssembly(stands('rig'), new Map([['rig', false]]))).toBe(false)
  })

  test('a placed reference is not among those drawn until switched on, and a bare picture (no switches) leaves it out', () => {
    const items = [stands('rig', { reference: true }), stands('lid')]
    expect(assemblyOf(items).placed.map((one) => one.id)).toEqual(['lid'])
    expect(assemblyOf(items, new Map([['rig', true]])).placed.map((one) => one.id)).toEqual(['rig', 'lid'])
  })

  test('one that is not placed is listed as not placed, as any is, switch or none', () => {
    const items = [stands('rig', { reference: true, frame: null }), stands('lid')]
    expect(assemblyOf(items).unplaced.map((one) => one.id)).toEqual(['rig'])
    expect(assemblyOf(items, new Map([['rig', true]])).unplaced.map((one) => one.id)).toEqual(['rig'])
    expect(assemblyOf(items).placed.map((one) => one.id)).toEqual(['lid'])
  })
})

describe('an item whose kind draws nothing', () => {
  const sum = stands('sum', { frame: null, drawsNothing: true })

  test('never awaits a place, and an item with none that draws something does', () => {
    expect(awaitsPlace(sum)).toBe(false)
    expect(awaitsPlace(stands('lid', { frame: null }))).toBe(true)
    expect(awaitsPlace(stands('lid'))).toBe(false)
    expect(awaitsPlace(stands('s1', { frame: null, placedWith: 'lid' }))).toBe(false)
  })

  test('is neither drawn in the Assembly nor listed as not placed, whatever the switches or its frame say', () => {
    const items = [sum, stands('lid', { frame: null })]
    expect(assemblyOf(items).unplaced.map((one) => one.id)).toEqual(['lid'])
    expect(assemblyOf(items).placed).toEqual([])
    const odd = stands('odd', { drawsNothing: true })
    expect(assemblyOf([odd], new Map([['odd', true]])).placed).toEqual([])
  })
})
