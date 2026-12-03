import { describe, expect, test } from 'vitest'
import { compareView, defaultPair, notKept, readCompareView } from './compare'

const build = (number: number, status: 'ok' | 'failed' = 'ok', kept = true) => ({ number, status, kept })

describe('the builds Compare takes unless it is told', () => {
  test('are the newest good one and the good one before it, of newest first', () => {
    expect(defaultPair([build(5, 'failed'), build(4), build(3, 'failed'), build(2), build(1)])).toEqual({ from: 2, to: 4 })
  })

  test('pass over a build whose folder is gone', () => {
    expect(defaultPair([build(9), build(8, 'ok', false), build(7)])).toEqual({ from: 7, to: 9 })
  })

  test('take the one that is named, and the good one before it', () => {
    const list = [build(4), build(3), build(2), build(1)]
    expect(defaultPair(list, { to: 3 })).toEqual({ from: 2, to: 3 })
    expect(defaultPair(list, { from: 1 })).toEqual({ from: 1, to: 4 })
  })

  test('are not there with fewer than two good ones', () => {
    expect(defaultPair([])).toEqual({ from: undefined, to: undefined })
    expect(defaultPair([build(2, 'failed'), build(1)])).toEqual({ from: undefined, to: 1 })
  })
})

describe("Compare's view name", () => {
  test('is the item and the two builds, and reads back', () => {
    expect(compareView('box', 3, 7)).toBe('box@3..7')
    expect(readCompareView('box@3..7')).toEqual({ item: 'box', from: 3, to: 7 })
  })

  test('is no other name', () => {
    for (const view of ['map', 'box', 'box/scene', 'box@3', 'box@..7', 'box@0..7', 'box@3..7/scene', 'Box@3..7', 'box@3..7 ']) {
      expect(readCompareView(view), view).toBeNull()
    }
  })
})

test('a build whose folder is gone is refused in these words', () => {
  expect(notKept(7)).toBe('#7 is no longer kept: the newest 5 and the newest good one are')
})
