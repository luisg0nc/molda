import { describe, expect, test } from 'vitest'
import { FAR_UNDER, fitZoom, hold, LEAST_TEXT, MAX_ZOOM, MIN_ZOOM, pan, place, pitchAt, reveal, SMALLEST_TEXT, zoomAt, type View, zoomedElsewhere } from './view'

const room = { width: 800, height: 600 }
const small = { x: 0, y: 0, width: 400, height: 300 }
const big = { x: -48, y: 0, width: 3000, height: 2000 }
/** Where a point of the board is on the screen. */
const shown = (view: View, x: number, y: number) => [x * view.zoom + view.x, y * view.zoom + view.y]

describe('the zoom of the Map', () => {
  test('goes from 20 to 150 %', () => {
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.2, 1.5])
    expect(zoomAt(place(1, big, room), 9, { x: 0, y: 0 }, big, room).zoom).toBe(1.5)
    expect(zoomAt(place(1, big, room), 0.01, { x: 0, y: 0 }, big, room).zoom).toBe(0.2)
  })

  test('takes the short form where the smallest words of a card would be under 10 px', () => {
    expect(SMALLEST_TEXT * FAR_UNDER).toBe(LEAST_TEXT)
    expect(LEAST_TEXT).toBe(10)
  })

  test('steps out and back in to 100 % exactly', () => {
    const out = zoomAt(zoomAt(place(1, big, room), 1 / 1.2, { x: 0, y: 0 }, big, room), 1 / 1.44, { x: 0, y: 0 }, big, room)
    expect(zoomAt(zoomAt(out, out.zoom * 1.2, { x: 0, y: 0 }, big, room), out.zoom * 1.2 * 1.2, { x: 0, y: 0 }, big, room).zoom).toBe(1)
  })

  test('keeps what is under the pointer under it', () => {
    const from = place(1, big, room)
    const at = { x: 300, y: 200 }
    const world = { x: (at.x - from.x) / from.zoom, y: (at.y - from.y) / from.zoom }
    const to = zoomAt(from, 0.6, at, big, room)
    expect(shown(to, world.x, world.y)).toEqual([expect.closeTo(300, 6), expect.closeTo(200, 6)])
  })

  test('places a drawing that fits in the middle, above the room of the controls', () => {
    const view = place(1, small, room)
    expect(shown(view, 0, 0)).toEqual([200, 124])
  })

  test('places one that does not fit with the first card as near the middle as shows no bare board', () => {
    // The first card is at the left: the drawing's left edge is the room's.
    expect(shown(place(1, big, room, { x: 180, y: 1000 }), -48, 0)[0]).toBe(0)
    // One far in is brought to the middle.
    expect(shown(place(1, big, room, { x: 1500, y: 1000 }), 1500, 1000)).toEqual([400, 274])
  })

  test('"Fit all" is the zoom at which all of it shows, never over 100 % nor under the least', () => {
    expect(fitZoom(small, room)).toBe(1)
    expect(fitZoom(big, room)).toBeCloseTo(800 / 3000, 6)
    expect(fitZoom({ x: 0, y: 0, width: 90_000, height: 100 }, room)).toBe(MIN_ZOOM)
  })

  test('something of the drawing stays in sight however far it is dragged', () => {
    const view = pan(place(1, big, room), 1e6, 1e6, big, room)
    // Its left and top edges stop short of the far side of the room.
    expect(shown(view, -48, 0)).toEqual([680, 480])
    const back = pan(place(1, big, room), -1e6, -1e6, big, room)
    expect(shown(back, 2952, 2000)).toEqual([120, 120])
    expect(hold(view, big, room)).toEqual(view)
  })

  test('brings what the keys went to into sight, with room around it, and leaves one in sight where it is', () => {
    const view: View = { zoom: 0.5, x: 0, y: 0 }
    expect(reveal(view, { x: 200, y: 200, width: 264, height: 288 }, room)).toEqual(view)
    const to = reveal(view, { x: 2000, y: -400, width: 264, height: 288 }, room)
    expect(shown(to, 2264, -400)).toEqual([752, 48])
    // One larger than the room shows its start.
    expect(shown(reveal({ zoom: 1.5, x: 0, y: 0 }, { x: 0, y: 900, width: 264, height: 600 }, room), 0, 900)[1]).toBe(48)
  })

  test("draws the pegboard's dots no closer than half their pitch", () => {
    expect(pitchAt(1)).toBe(24)
    expect(pitchAt(0.5)).toBe(12)
    expect(pitchAt(0.2)).toBeCloseTo(19.2)
  })
})

describe('a zoom set from outside the board, as by the project\'s panel', () => {
  test('is taken where the kept one changed and is not the one on show', () => {
    expect(zoomedElsewhere(0.8, 1, 0.8)).toBe(1)
  })

  test('is not taken for the board\'s own change, which is on show as it is kept', () => {
    expect(zoomedElsewhere(0.8, 0.7, 0.7)).toBeNull()
  })

  test('is not taken at the first read, which places a board nobody has moved and leaves one that was', () => {
    expect(zoomedElsewhere(undefined, 0.6, 1)).toBeNull()
  })

  test('is not taken where the kept one did not change, as after a fit', () => {
    expect(zoomedElsewhere(0.8, 0.8, 0.5)).toBeNull()
  })
})
