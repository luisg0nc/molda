import { afterEach, describe, expect, test, vi } from 'vitest'
import { between, type CameraState, CameraMove, MOVE_MS, swings } from './cameraMoves'

describe('whether the camera swings', () => {
  afterEach(() => void vi.unstubAllGlobals())

  test('it does, but where reduced motion is asked for, which is asked each time', () => {
    let reduce = false
    const asked: string[] = []
    vi.stubGlobal('matchMedia', (query: string) => {
      asked.push(query)
      return { matches: reduce && query === '(prefers-reduced-motion: reduce)' }
    })
    expect(swings()).toBe(true)
    reduce = true
    expect(swings()).toBe(false)
    reduce = false
    expect(swings()).toBe(true)
    expect(asked).toEqual(Array(3).fill('(prefers-reduced-motion: reduce)'))
  })

  test('with nothing to ask, it does', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(swings()).toBe(true)
  })
})

const from: CameraState = { position: [10, 0, 0], target: [0, 0, 0], fov: 30 }
const to: CameraState = { position: [0, 40, 0], target: [0, 0, 0], fov: 30 }
const length = (v: number[]) => Math.hypot(...v)

describe("the camera's swing", () => {
  test('goes round the target rather than straight across, its distance changing by a ratio', () => {
    const half = between(from, to, 0.5)
    expect(length(half.position)).toBeCloseTo(20)
    expect(half.position[0]).toBeCloseTo(half.position[1])
    expect(half.target).toEqual([0, 0, 0])
  })

  test(`takes ${MOVE_MS} ms and ends where it was sent`, () => {
    const move = new CameraMove()
    expect(move.step(0)).toBeNull()
    move.begin(from, to, 1000)
    expect(move.under).toBe(true)
    expect(move.step(1000)!.position[0]).toBeCloseTo(10)
    expect(move.step(1000 + MOVE_MS / 2)!.position[1]).toBeGreaterThan(0)
    expect(move.step(1000 + MOVE_MS)).toEqual(to)
    expect(move.under).toBe(false)
    expect(move.step(2000)).toBeNull()
  })

  test('of an orthographic camera changes its zoom by a ratio too, and one in perspective says none', () => {
    expect(between({ ...from, zoom: 1 }, { ...to, zoom: 4 }, 0.5).zoom).toBeCloseTo(2)
    // A swing that goes to a zoom from a camera that said none starts at 1.
    expect(between(from, { ...to, zoom: 4 }, 0.5).zoom).toBeCloseTo(2)
    expect(between(from, to, 0.5)).not.toHaveProperty('zoom')
  })

  test('can be given up where it is, and says where it was going until it is', () => {
    const goal = new CameraMove()
    goal.begin(from, to, 0)
    expect(goal.goal).toEqual(to)
    goal.drop()
    expect(goal.goal).toBeNull()
  })

  test('can be given up where it is', () => {
    const move = new CameraMove()
    move.begin(from, to, 0)
    move.drop()
    expect(move.step(100)).toBeNull()
  })
})
