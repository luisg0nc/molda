import { describe, expect, test } from 'vitest'
import { emptyLine, notDrawn, selectionOfClick } from './sceneWords'

describe("the words and the rules of a scene's view", () => {
  test('an item that is not drawn is listed with why', () => {
    expect(notDrawn({ id: 'box', problem: 'the .glb is not a glTF binary' })).toBe('box: Nothing to draw (the .glb is not a glTF binary)')
  })

  test('one with nothing built says so, and no fault', () => {
    expect(notDrawn({ id: 'box', problem: 'there is nothing to draw yet', empty: true })).toBe('box: Nothing built yet')
  })

  test('a scene that draws nothing because nothing is built says it in one line', () => {
    const nothing = { id: 'box', problem: 'there is nothing to draw yet', empty: true as const }
    expect(emptyLine({ drawn: [], problems: [nothing], loading: false })).toBe('Nothing built yet.')
    expect(emptyLine({ drawn: [], problems: [nothing, { ...nothing, id: 'lid' }], loading: false })).toBe('Nothing built yet.')
    // Something drawn, something wrong, something still on its way, or nothing asked of it: no such line.
    expect(emptyLine({ drawn: ['lid'], problems: [nothing], loading: false })).toBeNull()
    expect(emptyLine({ drawn: [], problems: [nothing, { id: 'lid', problem: 'the .glb is not there' }], loading: false })).toBeNull()
    expect(emptyLine({ drawn: [], problems: [nothing], loading: true })).toBeNull()
    expect(emptyLine({ drawn: [], problems: [], loading: false })).toBeNull()
  })

  test('a click selects the ref there, else the item there, and off every item selects nothing', () => {
    expect(selectionOfClick({ ref: 'todo/title', item: 'todo', point: [0, 0, 0] })).toEqual(['todo/title'])
    expect(selectionOfClick({ ref: null, item: 'todo', point: [0, 0, 0] })).toEqual(['todo'])
    expect(selectionOfClick({ ref: null, item: null, point: null })).toEqual([])
  })
})
