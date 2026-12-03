import { describe, expect, test } from 'vitest'
import { rowFit } from './rowFit'

/** Items of 100 px, 2 px apart, and a button of 80. */
const fit = (count: number, room: number, current = -1) => rowFit(Array.from({ length: count }, () => 100), { room, more: 80, gap: 2 }, current)

describe('which items the row holds', () => {
  test('all of them where they fit, with no room kept for the button', () => {
    expect(fit(4, 406)).toEqual([0, 1, 2, 3])
  })

  test('the first ones in their order, with room for the button, where they do not', () => {
    expect(fit(4, 405)).toEqual([0, 1, 2])
    expect(fit(30, 600)).toEqual([0, 1, 2, 3, 4])
  })

  test('the one on show in the last place before the button when it would be past the edge', () => {
    expect(fit(30, 600, 20)).toEqual([0, 1, 2, 3, 20])
    expect(fit(30, 600, 5)).toEqual([0, 1, 2, 3, 5])
    // One that fits where it stands moves nothing.
    expect(fit(30, 600, 4)).toEqual([0, 1, 2, 3, 4])
  })

  test('gives up as many places as a wide one on show takes', () => {
    expect(rowFit([100, 100, 100, 100, 100, 300], { room: 590, more: 80, gap: 2 }, 5)).toEqual([0, 1, 5])
  })

  test('only the one on show, or none, where fewer than three would fit beside the button', () => {
    // Room for two items and the button, then for three.
    expect(fit(30, 286)).toEqual([])
    expect(fit(30, 286, 20)).toEqual([20])
    expect(fit(30, 286, 0)).toEqual([0])
    expect(fit(30, 388)).toEqual([0, 1, 2])
    expect(rowFit([100, 100, 100, 100, 100, 300], { room: 500, more: 80, gap: 2 }, 5)).toEqual([5])
    // Two that are all there is are not fewer than fit.
    expect(fit(2, 202)).toEqual([0, 1])
  })

  test('keeps the one on show where there is no room even for it, which the sheet then cuts short', () => {
    expect(fit(5, 90, 3)).toEqual([3])
    expect(fit(5, 90)).toEqual([])
  })
})
