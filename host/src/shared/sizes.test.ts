import { applyFrame, type Frame, ORIGIN, type Vec3 } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { between, placed, round, type SizeFace, sizeText, type Surface, wall } from './sizes'

const plane = (at: Vec3, normal: Vec3): Surface => ({ type: 'plane', at, normal })
const cylinder = (at: Vec3, direction: Vec3, radius: number): Surface => ({ type: 'cylinder', at, direction, radius })
const face = (surface: Surface, point: Vec3, exact = true): SizeFace => ({ surface, point, exact })
/** A face of an item that stands at `frame`, said in the item's own frame. */
const inFrame = (frame: Frame, surface: Surface, point: Vec3, exact = true): SizeFace =>
  face(placed(surface, frame), applyFrame(frame, point), exact)

const near = (actual: readonly number[], wanted: readonly number[], places = 9): void => {
  expect(actual).toHaveLength(wanted.length)
  wanted.forEach((n, i) => expect(actual[i]).toBeCloseTo(n, places))
}
const turn = (degrees: number): [number, number] => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]

const TURNED: Frame = { position: [100, -40, 7], rotation: [0, 0, 30] }
const TILTED: Frame = { position: [5000, -7000, 11000], rotation: [30, -45, 120] }

describe('placed', () => {
  test('moves a point of a face and only turns its way out', () => {
    const frame: Frame = { position: [10, 20, 30], rotation: [0, 0, 90] }
    const put = placed(plane([1, 0, 0], [1, 0, 0]), frame)
    expect(put.type).toBe('plane')
    if (put.type !== 'plane') return
    near(put.at, [10, 21, 30])
    near(put.normal, [0, 1, 0])
  })

  test('moves an axis, turns its direction and keeps its radius', () => {
    const put = placed(cylinder([0, 2, 0], [0, 1, 0], 4), { position: [1, 1, 1], rotation: [90, 0, 0] })
    expect(put.type).toBe('cylinder')
    if (put.type !== 'cylinder') return
    near(put.at, [1, 1, 3])
    near(put.direction, [0, 0, 1])
    expect(put.radius).toBe(4)
  })
})

describe('between two flat faces', () => {
  const low = plane([0, 0, 0], [0, 0, -1])
  const high = plane([50, 50, 61], [0, 0, 1])

  test('is the distance between parallel ones, with a point on each', () => {
    const sized = between(face(low, [3, 4, 0]), face(high, [40, 9, 61]))
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBeCloseTo(61, 9)
    // Along the first face's normal from the pressed point.
    near(sized.points[0], [3, 4, 0])
    near(sized.points[1], [3, 4, 61])
    expect(sized.exact).toBe(true)
  })

  test('is the same with both items turned and moved', () => {
    for (const frame of [TURNED, TILTED]) {
      const sized = between(inFrame(frame, low, [3, 4, 0]), inFrame(frame, high, [40, 9, 61]))
      expect(sized.measure).toBe('distance')
      expect(sized.value).toBeCloseTo(61, 8)
      near(sized.points[0], applyFrame(frame, [3, 4, 0]), 8)
      near(sized.points[1], applyFrame(frame, [3, 4, 61]), 8)
    }
  })

  test('is taken between two items each in its own place, turned on its side too', () => {
    // The second item lies on its side, 200 mm along X: its own top face looks along the project's -X.
    const onItsSide: Frame = { position: [200, 0, 0], rotation: [0, -90, 0] }
    const first = face(plane([30, 0, 0], [1, 0, 0]), [30, 5, 5])
    const second = inFrame(onItsSide, plane([0, 0, 10], [0, 0, 1]), [2, 3, 10])
    const sized = between(first, second)
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBeCloseTo(160, 9)
    near(sized.points[0], [30, 5, 5])
    near(sized.points[1], [190, 5, 5])
  })

  test('is a distance, never 180 degrees, for faces that look opposite ways', () => {
    const sized = between(face(plane([0, 0, 0], [1, 0, 0]), [0, 0, 0]), face(plane([5, 0, 0], [-1, 0, 0]), [5, 0, 0]))
    expect(sized).toMatchObject({ measure: 'distance', value: 5 })
  })

  test('is 0 between two faces in one plane', () => {
    const sized = between(face(plane([0, 0, 2], [0, 0, 1]), [1, 1, 2]), face(plane([9, 9, 2], [0, 0, 1]), [9, 9, 2]))
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBe(0)
  })

  test('takes a pressed point that lies a little off an exact plane as on it', () => {
    // As a corner of a mesh in float32 is off the face it was made from.
    const sized = between(face(low, [3, 4, Math.fround(0.1) - 0.1]), face(high, [40, 9, 61.000004]))
    expect(sized.value).toBe(61)
    expect(sized.points[0][2]).toBe(0)
    expect(sized.points[1][2]).toBe(61)
  })

  test('asks for no normal of one length', () => {
    const sized = between(face(plane([0, 0, 0], [0, 0, 8]), [0, 0, 0]), face(plane([0, 0, 3], [0, 0, -0.5]), [0, 0, 3]))
    expect(sized).toMatchObject({ measure: 'distance', value: 3 })
  })

  test('is the angle between their outward normals where they are not parallel', () => {
    const right = between(face(plane([0, 0, 0], [0, 0, 1]), [1, 2, 0]), face(plane([10, 0, 0], [1, 0, 0]), [10, 3, 4]))
    expect(right.measure).toBe('angle')
    expect(right.value).toBeCloseTo(90, 9)
    near(right.points[0], [1, 2, 0])
    near(right.points[1], [10, 3, 4])
    const [c, s] = turn(150)
    const sharp = between(face(plane([0, 0, 0], [1, 0, 0]), [0, 0, 0]), face(plane([0, 0, 0], [c, s, 0]), [0, 0, 0]))
    expect(sharp.measure).toBe('angle')
    expect(sharp.value).toBeCloseTo(150, 9)
  })

  test.each([0.005, 0.05, 0.5])('counts faces %f degrees apart as parallel by how they were found', (degrees) => {
    for (const way of [degrees, 180 - degrees]) {
      const [c, s] = turn(way)
      const first = (exact: boolean): SizeFace => face(plane([0, 0, 0], [1, 0, 0]), [0, 0, 0], exact)
      const second = (exact: boolean): SizeFace => face(plane([10, 0, 0], [c, s, 0]), [10, 0, 0], exact)
      // Within 0.01 degrees where both are exact, 0.1 where either is the mesh's.
      expect(between(first(true), second(true)).measure).toBe(degrees <= 0.01 ? 'distance' : 'angle')
      for (const [a, b] of [[true, false], [false, true], [false, false]]) {
        const sized = between(first(a), second(b))
        expect(sized.measure).toBe(degrees <= 0.1 ? 'distance' : 'angle')
        expect(sized.exact).toBe(false)
      }
    }
  })

  test('measures faces that are a little out of parallel along the first one, from the pressed point', () => {
    const [c, s] = turn(0.05)
    // The second plane passes through (10, 0, 0) and leans, so at y = 100 it is not at x = 10.
    const sized = between(face(plane([0, 0, 0], [1, 0, 0]), [0, 100, 0], false), face(plane([10, 0, 0], [c, s, 0]), [10, 0, 0], false))
    expect(sized.value).toBeCloseTo(10 - (100 * s) / c, 9)
    near(sized.points[1], [sized.value, 100, 0])
  })
})

describe('between a flat face and an axis', () => {
  const floor = face(plane([0, 0, 0], [0, 0, 1]), [1, 2, 0])
  const rod = face(cylinder([0, 20, 12.5], [1, 0, 0], 4), [7, 20, 16.5])

  test('is the distance from the axis where it lies along the face', () => {
    const sized = between(floor, rod)
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBeCloseTo(12.5, 9)
    // One end on the face, one on the axis, level with the pressed point of the first.
    near(sized.points[0], [1, 20, 0])
    near(sized.points[1], [1, 20, 12.5])
  })

  test('is the same with the axis first', () => {
    const sized = between({ ...rod, axis: true }, floor)
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBeCloseTo(12.5, 9)
    near(sized.points[0], [7, 20, 12.5])
    near(sized.points[1], [7, 20, 0])
  })

  test('is the angle of the axis to the face where it leans, 0 to 90', () => {
    for (const [degrees, wanted] of [[30, 30], [150, 30], [90, 90], [-60, 60]]) {
      const [c, s] = turn(degrees)
      const sized = between(floor, face(cylinder([0, 0, 5], [c, 0, s], 4), [0, 0, 5]))
      expect(sized.measure).toBe('angle')
      expect(sized.value).toBeCloseTo(wanted, 9)
    }
  })

  test('is the angle of a skew axis and face, both turned and moved', () => {
    const [c, s] = turn(20)
    const sized = between(inFrame(TILTED, plane([0, 0, 0], [0, 0, 1]), [0, 0, 0]), inFrame(TILTED, cylinder([3, 3, 9], [c / 2, (c * Math.sqrt(3)) / 2, s], 1), [3, 3, 10]))
    expect(sized.measure).toBe('angle')
    expect(sized.value).toBeCloseTo(20, 8)
  })
})

describe('between two axes', () => {
  const first: SizeFace = { ...face(cylinder([0, 0, 0], [0, 0, 1], 3), [3, 0, 15]), axis: true }

  test('is the distance between the lines, whichever way each runs', () => {
    const sized = between(first, face(cylinder([40, 0, 100], [0, 0, -5], 8), [32, 0, 60]))
    expect(sized.measure).toBe('distance')
    expect(sized.value).toBeCloseTo(40, 9)
    near(sized.points[0], [0, 0, 15])
    near(sized.points[1], [40, 0, 15])
  })

  test('is the angle between lines that are not parallel, met or not, 0 to 90', () => {
    for (const [degrees, wanted] of [[90, 90], [135, 45], [10, 10]]) {
      const [c, s] = turn(degrees)
      const sized = between(first, face(cylinder([0, 25, 0], [s, 0, c], 3), [0, 25, 0]))
      expect(sized.measure).toBe('angle')
      expect(sized.value).toBeCloseTo(wanted, 9)
    }
  })

  test('is 0 between two round faces of one axis', () => {
    const sized = between(first, face(cylinder([0, 0, 50], [0, 0, -1], 9), [0, 9, 40]))
    expect(sized).toMatchObject({ measure: 'distance', value: 0 })
  })
})

describe('round', () => {
  const bore = face(cylinder([10, 10, 0], [0, 0, 2], 4), [14, 10, 6])

  test('gives the diameter, across the face through the pressed point', () => {
    const sized = round(bore, 'diameter')
    expect(sized).toMatchObject({ measure: 'diameter', value: 8, exact: true })
    near(sized.points[0], [6, 10, 6])
    near(sized.points[1], [14, 10, 6])
  })

  test('gives the radius, from the axis to the pressed side', () => {
    const sized = round(bore, 'radius')
    expect(sized).toMatchObject({ measure: 'radius', value: 4 })
    near(sized.points[0], [10, 10, 6])
    near(sized.points[1], [14, 10, 6])
  })

  test('reaches the radius though the pressed point is a chord of the mesh inside it', () => {
    const sized = round(face(bore.surface, [13.99, 10, 6], false), 'diameter')
    expect(sized).toMatchObject({ value: 8, exact: false })
    near(sized.points[1], [14, 10, 6])
  })

  test('has a way out for a point on the axis', () => {
    const sized = round(face(bore.surface, [10, 10, 6]), 'diameter')
    const [from, to] = sized.points
    expect(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])).toBeCloseTo(8, 9)
    expect(to[2]).toBeCloseTo(6, 9)
    expect(from[2]).toBeCloseTo(6, 9)
  })

  test('is of a round face alone', () => {
    expect(() => round(face(plane([0, 0, 0], [0, 0, 1]), [0, 0, 0]), 'diameter')).toThrow('not a round face')
  })
})

describe('wall', () => {
  const near0 = face(plane([0, 0, 0], [0, 0, -1]), [4, 4, 0])

  test('is the distance from the pressed point through to the face across', () => {
    const sized = wall(near0, face(plane([0, 0, 3], [0, 0, 1]), [4, 4, 3]))
    expect(sized).toMatchObject({ measure: 'wall', value: 3, exact: true })
    near(sized!.points[0], [4, 4, 0])
    near(sized!.points[1], [4, 4, 3])
  })

  test('is none where either face is round or the two are not parallel', () => {
    const rod = face(cylinder([0, 0, 5], [1, 0, 0], 2), [0, 0, 3])
    expect(wall(near0, rod)).toBeNull()
    expect(wall(rod, near0)).toBeNull()
    const [c, s] = turn(0.05)
    const leaning = plane([0, 0, 3], [s, 0, c])
    expect(wall(near0, face(leaning, [0, 0, 3]))).toBeNull()
    expect(wall(near0, face(leaning, [0, 0, 3], false))).toMatchObject({ measure: 'wall', exact: false })
  })
})

describe('sizeText', () => {
  test.each<[Parameters<typeof sizeText>[0], string]>([
    [{ measure: 'distance', value: 61, exact: true }, '61.00 mm'],
    [{ measure: 'wall', value: 2.9999999999, exact: true }, '3.00 mm'],
    [{ measure: 'diameter', value: 8, exact: true }, '⌀ 8.00 mm'],
    [{ measure: 'radius', value: 4, exact: true }, 'R 4.00 mm'],
    [{ measure: 'angle', value: 45, exact: true }, '45.0°'],
    [{ measure: 'distance', value: 61, exact: false }, '≈ 61.0 mm'],
    [{ measure: 'wall', value: 3.04, exact: false }, '≈ 3.0 mm'],
    [{ measure: 'diameter', value: 33.96, exact: false }, '≈ ⌀ 34.0 mm'],
    [{ measure: 'radius', value: 4, exact: false }, '≈ R 4.0 mm'],
    [{ measure: 'angle', value: 44.8, exact: false }, '≈ 45°']
  ])('says %o as %s', (size, words) => {
    expect(sizeText(size)).toBe(words)
  })
})

describe('a size of faces at the origin', () => {
  test('has the same value wherever the frame puts the pair', () => {
    const a = plane([0, 0, 0], [0, 1, 0])
    const b = plane([0, 7.25, 0], [0, -1, 0])
    for (const frame of [ORIGIN, TURNED, TILTED]) {
      expect(between(inFrame(frame, a, [1, 0, 1]), inFrame(frame, b, [1, 7.25, 1])).value).toBeCloseTo(7.25, 8)
    }
  })
})
