import { describe, expect, test } from 'vitest'
import { breakOn, GAP, pathOf, saddleOn } from './wirePath'

const L = [
  { x: 0, y: 0 },
  { x: 96, y: 0 },
  { x: 96, y: 96 }
]

describe('the path of a routed wire', () => {
  test('is level and upright runs, round at each corner', () => {
    expect(pathOf(L)).toBe('M 0 0 H 78 Q 96 0 96 18 V 96')
  })

  test('a corner is no wider than its runs have room for', () => {
    // The upright run is shared by the two corners: 12 each.
    expect(pathOf([{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 24 }, { x: 48, y: 24 }])).toBe('M 0 0 H 12 Q 24 0 24 12 Q 24 24 36 24 H 48')
  })

  test('has a gap where it goes under another, whichever way it runs', () => {
    expect(pathOf([{ x: 0, y: 0 }, { x: 96, y: 0 }], [{ x: 48, y: 0 }])).toBe(`M 0 0 H ${48 - GAP} M ${48 + GAP} 0 H 96`)
    expect(pathOf([{ x: 0, y: 96 }, { x: 0, y: 0 }], [{ x: 0, y: 48 }])).toBe(`M 0 96 V ${48 + GAP} M 0 ${48 - GAP} V 0`)
  })

  test('two gaps of one run come in the order it passes them, and one elsewhere is none of its', () => {
    const d = pathOf([{ x: 96, y: 0 }, { x: 0, y: 0 }], [{ x: 24, y: 0 }, { x: 72, y: 0 }, { x: 48, y: 48 }])
    expect(d).toBe(`M 96 0 H ${72 + GAP} M ${72 - GAP} 0 H ${24 + GAP} M ${24 - GAP} 0 H 0`)
  })

  test('a corner beside a gap is tighter, so that the gap stays on the straight', () => {
    const d = pathOf(L, [{ x: 72, y: 0 }])
    // The gap ends where the corner begins.
    expect(d).toBe(`M 0 0 H ${72 - GAP} M ${72 + GAP} 0 Q 96 0 96 ${24 - GAP} V 96`)
  })

  test('a straight line may be askew', () => {
    expect(pathOf([{ x: 0, y: 0 }, { x: 40, y: 30 }])).toBe('M 0 0 L 40 30')
  })
})

describe("a cable's saddle clip", () => {
  test('is 48 along the first run, where that is long enough and nothing crosses', () => {
    expect(saddleOn([{ x: 0, y: 0 }, { x: 0, y: 120 }], [])).toEqual({ x: 0, y: 48, upright: true })
    expect(saddleOn([{ x: 0, y: 0 }, { x: -120, y: 0 }], [])).toEqual({ x: -48, y: 0, upright: false })
    expect(saddleOn([{ x: 0, y: 0 }, { x: 0, y: 72 }], [])).toBeNull()
    expect(saddleOn([{ x: 0, y: 0 }, { x: 0, y: 120 }], [{ x: 0, y: 48 }])).toBeNull()
    expect(saddleOn([{ x: 0, y: 0 }, { x: 90, y: 90 }], [])).toBeNull()
  })
})

describe("a failing cable's break", () => {
  test('is half way along its longest run, turned the way the run goes', () => {
    expect(breakOn([{ x: 0, y: 0 }, { x: 48, y: 0 }, { x: 48, y: 240 }], [])).toEqual({ x: 48, y: 120, angle: 90 })
    expect(breakOn([{ x: 240, y: 0 }, { x: 0, y: 0 }], [])).toEqual({ x: 120, y: 0, angle: 0 })
    expect(breakOn([{ x: 0, y: 0 }, { x: 100, y: 100 }], [])).toEqual({ x: 50, y: 50, angle: 45 })
  })

  test('keeps off a crossing', () => {
    expect(breakOn([{ x: 0, y: 0 }, { x: 240, y: 0 }], [{ x: 120, y: 0 }])).toEqual({ x: 84, y: 0, angle: 0 })
  })
})
