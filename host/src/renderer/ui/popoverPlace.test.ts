import { describe, expect, it } from 'vitest'
import { placePopover } from './popoverPlace'

const view = { w: 1000, h: 700 }
const size = { w: 290, h: 120 }

describe('placePopover', () => {
  it('stands below the anchor, centred on it, with its stem on the anchor', () => {
    const at = placePopover({ x: 400, y: 100, w: 80, h: 26 }, size, view, 'below')
    expect(at).toMatchObject({ side: 'below', x: 295, y: 136 })
    expect(at.stem).toBe(145)
  })

  it('stands above when asked to', () => {
    const at = placePopover({ x: 400, y: 300, w: 80, h: 26 }, size, view, 'above')
    expect(at.side).toBe('above')
    expect(at.y).toBe(300 - 10 - 120)
  })

  it('goes to the other side when its side has no room and the other has', () => {
    expect(placePopover({ x: 400, y: 640, w: 80, h: 26 }, size, view, 'below').side).toBe('above')
    expect(placePopover({ x: 400, y: 20, w: 80, h: 26 }, size, view, 'above').side).toBe('below')
  })

  it('is kept inside the view, and the stem still points at the anchor', () => {
    const left = placePopover({ x: 4, y: 100, w: 30, h: 26 }, size, view, 'below')
    expect(left.x).toBe(8)
    // No nearer a corner than the card's rounding lets a stem stand.
    expect(left.stem).toBe(26)
    const right = placePopover({ x: 970, y: 100, w: 24, h: 26 }, size, view, 'below')
    expect(right.x).toBe(1000 - 8 - 290)
    expect(right.stem).toBe(290 - 26)
  })

  it('is kept inside the view where neither side has room for it, or its anchor is out of the view', () => {
    const tall = { w: 300, h: 500 }
    expect(placePopover({ x: 400, y: 200, w: 260, h: 290 }, tall, view, 'below').y).toBeGreaterThanOrEqual(8)
    expect(placePopover({ x: 400, y: 200, w: 260, h: 290 }, tall, view, 'below').y).toBeLessThanOrEqual(700 - 8 - 500)
    expect(placePopover({ x: 400, y: 900, w: 80, h: 26 }, size, view, 'below').y).toBe(700 - 8 - 120)
  })

  it('keeps the stem on the card when the anchor is out past its corner', () => {
    const at = placePopover({ x: 990, y: 100, w: 4, h: 26 }, size, view, 'below')
    expect(at.stem).toBeLessThanOrEqual(size.w - 26)
  })

  it('hangs from the anchor\'s left edge when asked to, with its stem still on the anchor', () => {
    const at = placePopover({ x: 200, y: 20, w: 100, h: 34 }, size, view, 'below', 'start')
    expect([at.x, at.y, at.stem]).toEqual([200, 64, 50])
    // Still all in the window.
    expect(placePopover({ x: 900, y: 20, w: 100, h: 34 }, size, view, 'below', 'start').x).toBe(1000 - 8 - 290)
  })
})
