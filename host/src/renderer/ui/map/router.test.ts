import { describe, expect, test } from 'vitest'
import { GRID, type Rect } from './geometry'
import { routeAll, type Side, type Wire } from './router'
import { brokenRules } from './routeRules'

const box = (x: number, y: number, width = 264, height = 288): Rect => ({ x: x * GRID, y: y * GRID, width, height })
const wire = (key: string, from: [Rect, Side, number?], to: [Rect, Side, number?]): Wire => ({
  key,
  from: { box: from[0], side: from[1], want: from[2] ?? from[0].y + 96 },
  to: { box: to[0], side: to[1], want: to[2] ?? to[0].y + 48 }
})

describe('the router', () => {
  const left = box(2, 2)
  const right = box(30, 2)

  test('lays a wire from a side of one box into a side of another, level and upright on the dots', () => {
    const { runs } = routeAll([wire('a', [left, 'right'], [right, 'left'])], [left, right])
    const run = runs.a!
    expect(run.straight).toBe(false)
    expect([run.from, run.to]).toEqual(['right', 'left'])
    expect(run.points[0]!.x).toBe(left.x + left.width)
    expect(run.points.at(-1)!.x).toBe(right.x)
    for (const point of run.points) expect([point.x % GRID, point.y % GRID]).toEqual([0, 0])
    expect(brokenRules(runs, [left, right])).toEqual([])
  })

  test('goes round what stands between', () => {
    const wall = box(18, 0, 96, 480)
    const { runs } = routeAll([wire('a', [left, 'right'], [right, 'left'])], [left, right, wall])
    expect(runs.a!.straight).toBe(false)
    expect(brokenRules(runs, [left, right, wall])).toEqual([])
  })

  test('gives the wires of one side a port each, in the order of where they want to be', () => {
    const wires = [
      wire('low', [left, 'right', left.y + 200], [right, 'left', right.y + 200]),
      wire('high', [left, 'right', left.y + 40], [right, 'left', right.y + 40])
    ]
    const { runs } = routeAll(wires, [left, right])
    expect(runs.high!.points[0]!.y).toBeLessThan(runs.low!.points[0]!.y)
    expect(brokenRules(runs, [left, right])).toEqual([])
  })

  test('two wires that must meet do so only at a straight crossing, which it names', () => {
    const north = box(16, -14, 96, 96)
    const south = box(16, 26, 96, 96)
    const wires = [wire('level', [left, 'right'], [right, 'left']), wire('upright', [north, 'bottom', north.x + 48], [south, 'top', south.x + 48])]
    const { runs, crossings } = routeAll(wires, [left, right, north, south])
    expect(brokenRules(runs, [left, right, north, south])).toEqual([])
    expect(crossings).toHaveLength(1)
    expect(crossings[0]).toMatchObject({ level: 'level', upright: 'upright' })
  })

  test('a wire with no way on the sides asked takes others', () => {
    // Walled in on the right of the first box: only another side leads out.
    const wall: Rect = { x: left.x + left.width + GRID, y: left.y, width: GRID, height: left.height }
    const { runs } = routeAll([wire('a', [left, 'right'], [right, 'left'])], [left, right, wall])
    expect(runs.a!.straight).toBe(false)
    expect(runs.a!.from).not.toBe('right')
    expect(brokenRules(runs, [left, right, wall])).toEqual([])
  })

  test('a wire with no way at all is a straight line between its two boxes, said to be one', () => {
    // A ring round the first box, a dot off every side.
    const ring: Rect[] = [
      { x: left.x - GRID, y: left.y - GRID, width: left.width + 2 * GRID, height: 0 },
      { x: left.x - GRID, y: left.y + left.height + GRID, width: left.width + 2 * GRID, height: 0 },
      { x: left.x - GRID, y: left.y - GRID, width: 0, height: left.height + 2 * GRID },
      { x: left.x + left.width + GRID, y: left.y - GRID, width: 0, height: left.height + 2 * GRID }
    ]
    const { runs } = routeAll([wire('a', [left, 'right'], [right, 'left'])], [left, right, ...ring])
    expect(runs.a!.straight).toBe(true)
    expect(runs.a!.points).toHaveLength(2)
    expect([runs.a!.points[0]!.x, runs.a!.points[1]!.x]).toEqual([left.x + left.width, right.x])
  })

  test('with more wires than a side has ports, none shares one', () => {
    const wires = Array.from({ length: 30 }, (_, n) => wire(`w${n}`, [left, 'right'], [box(40, n * 8, 216, 120), 'left']))
    const rects = [left, ...wires.map((one) => one.to.box)]
    const { runs } = routeAll(wires, rects)
    expect(Object.keys(runs)).toHaveLength(30)
    expect(brokenRules(runs, rects)).toEqual([])
  })

  test('past its budget it stops, and what is left is straight', () => {
    const wires = [wire('a', [left, 'right'], [right, 'left']), wire('b', [left, 'right', left.y + 200], [right, 'left', right.y + 200])]
    const { runs, spent } = routeAll(wires, [left, right], 0)
    expect(spent).toBe(0)
    expect([runs.a!.straight, runs.b!.straight]).toEqual([true, true])
  })

  test('answers the same for the same', () => {
    const wires = [wire('a', [left, 'right'], [right, 'left']), wire('b', [right, 'left', right.y + 200], [left, 'right', left.y + 200])]
    expect(routeAll(wires, [left, right])).toEqual(routeAll(wires, [left, right]))
  })
})
