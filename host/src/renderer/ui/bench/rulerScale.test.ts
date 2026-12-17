import { describe, expect, test } from 'vitest'
import { keyedPlace, placeWords, RULER_PAD, rulerScale, rulerTicks, typedPlace } from './rulerScale'

describe('the ruler', () => {
  test('puts the reach between its pads, and reads a pixel back as a place', () => {
    const scale = rulerScale(-50, 150, 432)
    expect(scale.x(-50)).toBe(RULER_PAD)
    expect(scale.x(150)).toBe(432 - RULER_PAD)
    expect(scale.at(scale.x(37.5))).toBeCloseTo(37.5)
    // A reach of nothing is a millimetre about it.
    const flat = rulerScale(4, 4, 100)
    expect([flat.lo, flat.hi]).toEqual([3.5, 4.5])
  })

  test('has ticks no closer than a few pixels, numbered on whole steps of them, in mm with no float noise', () => {
    const scale = rulerScale(-95, 98, 600)
    const ticks = rulerTicks(scale)
    const gap = (ticks[1]!.at - ticks[0]!.at) * scale.k
    expect(gap).toBeGreaterThanOrEqual(7)
    expect(ticks[0]!.at).toBeGreaterThanOrEqual(-95)
    expect(ticks.at(-1)!.at).toBeLessThanOrEqual(98)
    const labels = ticks.filter((one) => one.label).map((one) => one.at)
    expect(labels.length).toBeGreaterThan(1)
    expect((labels[1]! - labels[0]!) * scale.k).toBeGreaterThanOrEqual(56)
    expect(labels).toContain(0)
    // A small part: tenths of a millimetre, written as such.
    const small = rulerTicks(rulerScale(0, 2.4, 600))
    expect(small.some((one) => one.at === 0.3)).toBe(true)
    // Ticks of 2 are numbered every 10, not every 5.
    const twos = rulerScale(0, 200, 16 * 2 + 400)
    const twosTicks = rulerTicks(twos)
    const step = twosTicks[1]!.at - twosTicks[0]!.at
    for (const one of twosTicks.filter((tick) => tick.label)) expect((one.at / step) % 1).toBe(0)
  })

  test('writes a place to a tenth', () => {
    expect([placeWords(12), placeWords(-0.04), placeWords(3.25)]).toEqual(['12.0', '0.0', '3.3'])
  })

  test('moves the needle by a millimetre a key, ten with Shift, to the ends with Home and End, held within', () => {
    expect(keyedPlace('ArrowRight', false, 5, 0, 20)).toBe(6)
    expect(keyedPlace('ArrowLeft', true, 5, 0, 20)).toBe(0)
    expect(keyedPlace('ArrowUp', true, 15, 0, 20)).toBe(20)
    expect(keyedPlace('Home', false, 5, -3, 20)).toBe(-3)
    expect(keyedPlace('End', false, 5, -3, 20)).toBe(20)
    expect(keyedPlace('a', false, 5, 0, 20)).toBeNull()
  })

  test('takes a typed place with a comma or a point, and mm or not', () => {
    expect([typedPlace('12,5'), typedPlace(' -3.25 mm'), typedPlace('.5'), typedPlace('7')]).toEqual([12.5, -3.25, 0.5, 7])
    expect([typedPlace(''), typedPlace('abc'), typedPlace('1,2,3'), typedPlace('1e5')]).toEqual([null, null, null, null])
  })
})
