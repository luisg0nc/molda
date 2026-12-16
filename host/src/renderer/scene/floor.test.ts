import type { Vec3 } from '@molda/sdk'
import { Color, type LineBasicMaterial, type LineSegments, Raycaster, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { type Floor, FloorGrid, floorOf, stepWords } from './floor'
import { OVERLAY } from './picking'

const box = (min: Vec3, max: Vec3) => ({ min, max })
const wide = (x: number, y = 0) => box([0, 0, 0], [x, y, 10])

describe('the floor grid', () => {
  test('steps by 1, 2 or 5 times a power of ten, the least that is a twentieth of the larger side or more', () => {
    expect(floorOf(wide(196))!.step).toBe(10)
    expect(floorOf(wide(200))!.step).toBe(10)
    expect(floorOf(wide(201))!.step).toBe(20)
    expect(floorOf(wide(3))!.step).toBe(0.2)
    expect(floorOf(wide(90))!.step).toBe(5)
    expect(floorOf(wide(10, 1999))!.step).toBe(100)
    expect(floorOf(wide(20_000))!.step).toBe(1000)
  })

  test('lies on the lowest point, reaches a quarter past the larger side in whole fives of steps, centred on fives', () => {
    const floor = floorOf(box([-20, 4, -7], [180, 40, 30]))!
    expect(floor.step).toBe(10)
    expect(floor.z).toBe(-7)
    // 1.25 of 200 is 250: the first multiple of 50 at least that.
    expect(floor.half).toBe(250)
    // The middle is (80, 22), at 50 a step of five.
    expect(floor.centre).toEqual([100, 0])
  })

  test('has a finite step for a flat box, a single point and a stick', () => {
    for (const one of [box([0, 0, 5], [0, 0, 5]), box([3, 3, 0], [3, 3, 40]), box([0, 0, 0], [50, 50, 0])]) {
      const floor = floorOf(one)!
      expect(Number.isFinite(floor.step) && floor.step > 0).toBe(true)
      expect(Number.isFinite(floor.half) && floor.half > 0).toBe(true)
      expect(floor.half % (5 * floor.step)).toBeCloseTo(0)
    }
    expect(floorOf(box([0, 0, 5], [0, 0, 5]))!.z).toBe(5)
  })

  test('is none for nothing drawn', () => {
    expect(floorOf(null)).toBeNull()
    expect(floorOf(box([Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]))).toBeNull()
  })

  test('says its step in millimetres', () => {
    expect(stepWords(floorOf(wide(196))!)).toBe('grid 10 mm')
    expect(stepWords(floorOf(wide(3))!)).toBe('grid 0.2 mm')
    expect(stepWords(floorOf(wide(20_000))!)).toBe('grid 1000 mm')
  })
})

describe("the floor grid's lines", () => {
  const floor: Floor = { z: -2, step: 10, half: 50, centre: [100, 0] }
  const linesOf = (grid: FloorGrid) => grid.object.children as LineSegments[]
  const ends = (line: LineSegments) => {
    const at = line.geometry.getAttribute('position')
    return Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)])
  }

  test('are a fine set and a strong one for every fifth, at the floor, over its whole size, and none twice', () => {
    const grid = new FloorGrid()
    grid.set(floor, '#202020')
    expect(grid.object.visible).toBe(true)
    const [fine, strong] = linesOf(grid)
    // From 50 to 150 across and -50 to 50 along: 11 lines each way, 3 of them strong.
    expect(ends(strong!).length).toBe(2 * 2 * 3)
    expect(ends(fine!).length).toBe(2 * 2 * 8)
    for (const [x, y, z] of [...ends(fine!), ...ends(strong!)]) {
      expect(z).toBe(-2)
      expect(x).toBeGreaterThanOrEqual(50)
      expect(x).toBeLessThanOrEqual(150)
      expect(Math.abs(y!)).toBeLessThanOrEqual(50)
    }
    // A line along y has both its ends at one x.
    const points = ends(strong!)
    const along = points.filter((point, i) => point[0] === points[i ^ 1]![0]).map(([x]) => x!)
    expect([...new Set(along)].sort((a, b) => a - b)).toEqual([50, 100, 150])
    grid.dispose()
  })

  test('are faint, in the ink given, write no depth, and are overlay that is never hit', () => {
    const grid = new FloorGrid()
    grid.set(floor, '#336699')
    const [fine, strong] = linesOf(grid)
    for (const [line, opacity] of [[fine!, 0.09], [strong!, 0.24]] as const) {
      const material = line.material as LineBasicMaterial
      expect(material.opacity).toBe(opacity)
      expect(material.transparent).toBe(true)
      expect(material.depthWrite).toBe(false)
      expect(material.color.getHexString()).toBe(new Color('#336699').getHexString())
      expect(line.userData[OVERLAY]).toBe(true)
    }
    expect(grid.object.userData[OVERLAY]).toBe(true)
    grid.object.updateMatrixWorld(true)
    const ray = new Raycaster(new Vector3(100, 0, 100), new Vector3(0, 0, -1))
    ray.params.Line = { threshold: 100 }
    expect(ray.intersectObject(grid.object, true)).toEqual([])
    grid.set(floor, '#ffffff')
    expect((linesOf(grid)[0]!.material as LineBasicMaterial).color.getHexString()).toBe('ffffff')
    grid.dispose()
  })

  test('are hidden for no floor and come back for one', () => {
    const grid = new FloorGrid()
    grid.set(null, '#000000')
    expect(grid.object.visible).toBe(false)
    grid.set(floor, '#000000')
    expect(grid.object.visible).toBe(true)
    grid.set({ ...floor, z: 7 }, '#000000')
    expect(ends(linesOf(grid)[0]!).every(([, , z]) => z === 7)).toBe(true)
    grid.dispose()
  })
})
