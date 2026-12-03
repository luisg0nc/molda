import { applyFrame, type Feature, type Frame, ORIGIN, type Vec3 } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { ANGLE_TOLERANCE_DEG, clearance, DEFAULT_LINES_UP_MM, featuresProblem, fitsInside, intoFrame, linesUp, type Placed } from './linkChecks'

const at = (x = 0, y = 0, z = 0, rotation: Vec3 = [0, 0, 0]): Frame => ({ position: [x, y, z], rotation })
const placed = (ref: string, features: Feature[], frame: Frame = ORIGIN): Placed => ({ ref, features, frame })

const point = (x: number, y: number, z: number): Feature => ({ type: 'point', at: [x, y, z] })
const axis = (from: Vec3, direction: Vec3 = [0, 0, 1]): Feature => ({ type: 'axis', at: from, direction })
const box = (min: Vec3, max: Vec3): Feature => ({ type: 'box', min, max })
/** A rectangle in a plane of constant z, from (x0, y0) to (x1, y1). */
const rect = (x0: number, y0: number, x1: number, y1: number, z = 0): Feature => ({
  type: 'outline',
  points: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]],
  normal: [0, 0, 1]
})

describe('intoFrame', () => {
  test('undoes applyFrame, whatever the turns', () => {
    const frame = at(12, -7, 3, [20, -35, 110])
    for (const p of [[0, 0, 0], [1, 2, 3], [-40, 15.5, 0.25]] as Vec3[]) {
      const back = intoFrame(frame, applyFrame(frame, p))
      back.forEach((n, i) => expect(n).toBeCloseTo(p[i], 9))
    }
  })
})

describe('featuresProblem', () => {
  test('takes a list of the four types, and none at all', () => {
    expect(featuresProblem([point(1, 2, 3), axis([0, 0, 0], [0, 0, 7]), rect(0, 0, 1, 1), box([0, 0, 0], [1, 1, 0])])).toBeNull()
    expect(featuresProblem([])).toBeNull()
  })

  test.each<[string, unknown, string]>([
    ['no list', {}, 'it is not a list of features'],
    ['17 features', Array.from({ length: 17 }, () => point(0, 0, 0)), 'it has 17 features, and 16 is the most'],
    ['a type of its own', [{ type: 'sphere' }], 'features[0] is not a point, an axis, an outline or a box'],
    ['not a number', [{ type: 'point', at: ['x', 0, 0] }], 'features[0].at is not three numbers within 1e9 mm'],
    ['NaN', [point(0, 0, 0), point(NaN, 0, 0)], 'features[1].at is not three numbers within 1e9 mm'],
    ['too far', [point(2e9, 0, 0)], 'features[0].at is not three numbers within 1e9 mm'],
    ['two numbers', [{ type: 'point', at: [0, 0] }], 'features[0].at is not three numbers within 1e9 mm'],
    ['no direction', [axis([0, 0, 0], [0, 0, 0])], 'features[0].direction has no length'],
    ['no normal', [{ ...rect(0, 0, 1, 1), normal: [0, 0, 0] }], 'features[0].normal has no length'],
    ['two points', [{ type: 'outline', points: [[0, 0, 0], [1, 0, 0]], normal: [0, 0, 1] }], 'features[0].points is not 3 to 2000 points'],
    ['2001 points', [{ type: 'outline', points: Array.from({ length: 2001 }, (_, i) => [i, i % 2, 0]), normal: [0, 0, 1] }], 'features[0].points is not 3 to 2000 points'],
    ['a bad point', [{ type: 'outline', points: [[0, 0, 0], [1, 0, 0], [1, Infinity, 0]], normal: [0, 0, 1] }], 'features[0].points[2] is not three numbers within 1e9 mm'],
    ['a bent outline', [{ type: 'outline', points: [[0, 0, 0], [10, 0, 0], [10, 10, 0.5], [0, 10, 0]], normal: [0, 0, 1] }], 'features[0] is not flat within 0.01 mm of its normal'],
    ['a line for an outline', [{ type: 'outline', points: [[0, 0, 0], [1, 0, 0], [2, 0, 0]], normal: [0, 0, 1] }], 'features[0] is an outline with no area'],
    ['min above max', [box([0, 0, 2], [1, 1, 1])], 'features[0] has a min above its max']
  ])('refuses %s', (_what, value, why) => {
    expect(featuresProblem(value)).toBe(why)
  })

  test('takes an outline flat within 0.01 mm, on a tilted plane too', () => {
    expect(featuresProblem([{ type: 'outline', points: [[0, 0, 0], [10, 0, 0.008], [10, 10, 0], [0, 10, 0]], normal: [0, 0, 5] }])).toBeNull()
    expect(featuresProblem([{ type: 'outline', points: [[0, 0, 0], [10, 0, 10], [10, 10, 10], [0, 10, 0]], normal: [-1, 0, 1] }])).toBeNull()
  })
})

describe('linesUp', () => {
  test('the defaults of the plan', () => {
    expect([ANGLE_TOLERANCE_DEG, DEFAULT_LINES_UP_MM]).toEqual([1, 0.3])
  })

  test('two outlines: the distance between their centroids within the plane of b, whatever lies between the planes', () => {
    const a = placed('a/slot', [rect(0, 0, 4, 2)], at(0.12, 0, 5))
    const b = placed('b/tab', [rect(0, 0, 4, 2)])
    expect(linesUp(a, b, 0.3)).toEqual({ state: 'passing', words: 'Passing, 0.12 mm', value: 0.12 })
    expect(linesUp({ ...a, frame: at(0.84, 0, 5) }, b, 0.3)).toEqual({ state: 'failing', words: 'Failing, 0.84 mm off (0.30 allowed)', value: 0.84 })
    expect(linesUp({ ...a, frame: at(0.3) }, b, 0.3).state).toBe('passing')
  })

  test('the centroid is that of the area, not of the corners', () => {
    // A square of 4 with extra points along one edge, which would pull a mean of the corners to it.
    const busy: Feature = { type: 'outline', points: [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]], normal: [0, 0, 1] }
    expect(linesUp(placed('a/slot', [busy]), placed('b/tab', [rect(0, 0, 4, 4)]), 0).words).toBe('Passing, 0.00 mm')
  })

  test('planes more than 1 degree apart are out of line, and say by how much', () => {
    const b = placed('b/tab', [rect(0, 0, 4, 2)])
    expect(linesUp(placed('a/slot', [rect(0, 0, 4, 2)], at(0, 0, 0, [7.5, 0, 0])), b, 0.3)).toEqual({ state: 'failing', words: 'Failing, 7.5° out of line' })
    expect(linesUp(placed('a/slot', [rect(0, 0, 4, 2)], at(0, 0, 0, [0.5, 0, 0])), b, 0.3).state).toBe('passing')
    // A normal that points the other way is in line all the same.
    expect(linesUp(placed('a/slot', [rect(0, 0, 4, 2)], at(0, 2, 0, [180, 0, 0])), b, 0.3).words).toBe('Passing, 0.00 mm')
  })

  test('a turned frame moves an outline into line', () => {
    // In its own frame, a's outline stands in the YZ plane; a quarter turn about Y lays it in the XY plane.
    const standing: Feature = { type: 'outline', points: [[0, 0, 0], [0, 2, 0], [0, 2, 4], [0, 0, 4]], normal: [1, 0, 0] }
    const b = placed('b/tab', [rect(0, 0, 4, 2)])
    expect(linesUp(placed('a/slot', [standing]), b, 0.3).words).toBe('Failing, 90.0° out of line')
    expect(linesUp(placed('a/slot', [standing], at(4, 0, 9, [0, -90, 0])), b, 0.3).words).toBe('Passing, 0.00 mm')
  })

  test('two axes: the distance between the lines', () => {
    const b = placed('b/pin', [axis([0, 0, 0])])
    expect(linesUp(placed('a/hole', [axis([0.12, 0, 30], [0, 0, -3])]), b, 0.3).words).toBe('Passing, 0.12 mm')
    expect(linesUp(placed('a/hole', [axis([3, 4, 0])]), b, 0.3)).toEqual({ state: 'failing', words: 'Failing, 5.00 mm off (0.30 allowed)', value: 5 })
    expect(linesUp(placed('a/hole', [axis([0, 0, 0], [0, 1, 1])]), b, 0.3).words).toBe('Failing, 45.0° out of line')
  })

  test('a point, an axis or an outline centre of a against an outline of b is measured within its plane', () => {
    const b = placed('b/face', [rect(0, 0, 4, 2, 2)])
    expect(linesUp(placed('a/dot', [point(2, 1, 40)]), b, 0.3).words).toBe('Passing, 0.00 mm')
    expect(linesUp(placed('a/dot', [point(2, 1.5, 0)]), b, 0.3).words).toBe('Failing, 0.50 mm off (0.30 allowed)')
    expect(linesUp(placed('a/hole', [axis([2.1, 1, -3])]), b, 0.3).words).toBe('Passing, 0.10 mm')
    // An outline of a beside an axis of b: its centre, across the axis.
    expect(linesUp(placed('a/ring', [rect(0, 0, 4, 2, 7)]), placed('b/pin', [axis([2, 3, 0])]), 3).words).toBe('Passing, 2.00 mm')
    expect(linesUp(placed('a/dot', [point(0, 3, 50)]), placed('b/pin', [axis([4, 0, 0])]), 1).words).toBe('Failing, 5.00 mm off (1.00 allowed)')
  })

  test('two points', () => {
    expect(linesUp(placed('a/dot', [point(0, 0, 0)]), placed('b/dot', [point(0, 0, 0.2)]), 0.3).words).toBe('Passing, 0.20 mm')
  })

  test('takes the first pair both have: outlines before axes, axes before points', () => {
    const a = placed('a/x', [point(9, 9, 9), axis([5, 0, 0]), rect(0, 0, 2, 2)])
    const b = placed('b/x', [point(0, 0, 0), axis([0, 0, 0]), rect(0, 0, 2, 2)])
    expect(linesUp(a, b, 0).words).toBe('Passing, 0.00 mm')
    expect(linesUp({ ...a, features: a.features.slice(0, 2) }, { ...b, features: b.features.slice(0, 2) }, 0).value).toBe(5)
  })

  test('a pair with nothing to compare says which ref lacks what', () => {
    const dot = placed('b/dot', [point(0, 0, 0)])
    expect(linesUp(placed('a/slot', []), dot, 0.3)).toEqual({ state: 'unchecked', words: 'Not checked: a/slot has no outline, axis, point or box' })
    expect(linesUp(dot, placed('b/slot', []), 0.3).words).toBe('Not checked: b/slot has no outline, axis, point or box')
    expect(linesUp(placed('a/body', [box([0, 0, 0], [1, 1, 1])]), dot, 0.3).words).toBe('Not checked: a/body has no outline, axis or point')
    // A point of b takes only a point of a.
    expect(linesUp(placed('a/hole', [axis([0, 0, 0])]), dot, 0.3).words).toBe('Not checked: b/dot has no outline or axis')
  })
})

describe('fitsInside', () => {
  const holder = placed('b/pocket', [box([0, 0, 0], [20, 10, 5])])

  test('a point in a box: the least distance to its faces, to spare', () => {
    expect(fitsInside(placed('a/dot', [point(1.4, 5, 2.5)]), holder, 0)).toEqual({ state: 'passing', words: 'Passing, 1.40 mm to spare', value: 1.4 })
    expect(fitsInside(placed('a/dot', [point(0.2, 5, 2.5)]), holder, 0.5)).toEqual({ state: 'failing', words: 'Failing, 0.20 mm to spare (0.50 asked)', value: 0.2 })
  })

  test('a point outside fails by how far it is, past a corner as the crow flies', () => {
    expect(fitsInside(placed('a/dot', [point(2, 5, 7.1)]), holder, 0)).toEqual({ state: 'failing', words: 'Failing, 2.10 mm outside', value: -2.1 })
    expect(fitsInside(placed('a/dot', [point(23, 14, 2)]), holder, 0).words).toBe('Failing, 5.00 mm outside')
    // The worst of a's points is what counts.
    expect(fitsInside(placed('a/dots', [point(5, 5, 2), point(5, 11, 2)]), holder, 0).words).toBe('Failing, 1.00 mm outside')
  })

  test('the points of a are its outline points, the corners of its box, its points and where its axes are said', () => {
    const fits = (feature: Feature): string => fitsInside(placed('a/x', [feature]), holder, 0).words
    expect(fits(rect(1, 1, 19, 9, 2))).toBe('Passing, 1.00 mm to spare')
    expect(fits(box([1, 1, 1], [19, 9, 4]))).toBe('Passing, 1.00 mm to spare')
    expect(fits(box([1, 1, 1], [19, 9, 6]))).toBe('Failing, 1.00 mm outside')
    expect(fits(axis([10, 5, 8]))).toBe('Failing, 3.00 mm outside')
  })

  test("a box of a is taken as its corners in a's frame, moved whole", () => {
    // Turned 90 degrees about Z, a 4 by 12 box lies 12 along X and 4 along Y, and so fits.
    const a = placed('a/block', [box([-2, -6, 1], [2, 6, 4])], at(10, 5, 0, [0, 0, 90]))
    expect(fitsInside(a, holder, 0).words).toBe('Passing, 1.00 mm to spare')
  })

  test('a box of b turned 30 degrees about Z is worked in its own frame, never as the square its corners span', () => {
    const turned = placed('b/pocket', [box([-10, -10, 0], [10, 10, 10])], at(0, 0, 0, [0, 0, 30]))
    // Inside b's box in b's frame, near its corner.
    const inside = applyFrame(turned.frame, [9, 9, 5])
    expect(fitsInside(placed('a/dot', [point(...inside)]), turned, 0).words).toBe('Passing, 1.00 mm to spare')
    // The turned corners reach 13.66 along X and Y, so this is inside the square they span, and outside the box.
    const spanned = fitsInside(placed('a/dot', [point(12, 12, 5)]), turned, 0)
    expect(spanned.state).toBe('failing')
    expect(spanned.value).toBeLessThan(0)
  })

  test("a box of a in an outline of b: its corners are taken onto the outline's plane", () => {
    const sheet = placed('b/face', [rect(0, 0, 20, 10, 3)])
    expect(fitsInside(placed('a/block', [box([2, 2, -50], [18, 8, 90])]), sheet, 2).words).toBe('Passing, 2.00 mm to spare')
    expect(fitsInside(placed('a/block', [box([2, 2, 0], [22.5, 8, 1])]), sheet, 0).words).toBe('Failing, 2.50 mm outside')
  })

  test('an outline of b that is not convex keeps what is in its notch outside', () => {
    const ell: Feature = { type: 'outline', points: [[0, 0, 0], [10, 0, 0], [10, 4, 0], [4, 4, 0], [4, 10, 0], [0, 10, 0]], normal: [0, 0, 1] }
    const b = placed('b/face', [ell])
    expect(fitsInside(placed('a/dot', [point(7, 7, 0)]), b, 0).words).toBe('Failing, 3.00 mm outside')
    expect(fitsInside(placed('a/dot', [point(2, 7, 0)]), b, 0).words).toBe('Passing, 2.00 mm to spare')
    // On its edge: nothing to spare, and not outside.
    expect(fitsInside(placed('a/dot', [point(10, 2, 0)]), b, 0).words).toBe('Passing, 0.00 mm to spare')
  })

  test("both frames count: the outline's frame is where a's points are taken to", () => {
    const sheet = placed('b/face', [rect(0, 0, 20, 10)], at(100, 0, 0, [90, 0, 0]))
    expect(fitsInside(placed('a/dot', [point(102, 55, 5)]), sheet, 0).words).toBe('Passing, 2.00 mm to spare')
  })

  describe.each<[string, Feature[]]>([
    ['the outline first', [rect(0, 0, 20, 10, 2), box([0, 0, 0], [20, 10, 2])]],
    ['the box first', [box([0, 0, 0], [20, 10, 2]), rect(0, 0, 20, 10, 2)]]
  ])('a b with an outline and a box, %s: the outline is taken, height ignored, and the words say so', (_order, features) => {
    const slab = placed('b/slab', features)
    const dot = (x: number, y: number, z: number): Placed => placed('a/dot', [point(x, y, z)])

    test('whatever stands over it', () => {
      expect(fitsInside(dot(5, 5, 30), slab, 1)).toEqual({ state: 'passing', words: 'Passing, 5.00 mm to spare within the outline of b/slab', value: 5 })
    })

    test('with too little to spare, and outside', () => {
      expect(fitsInside(dot(0.2, 5, 2), slab, 0.5).words).toBe('Failing, 0.20 mm to spare within the outline of b/slab (0.50 asked)')
      expect(fitsInside(dot(22.1, 5, 1), slab, 0)).toEqual({ state: 'failing', words: 'Failing, 2.10 mm outside the outline of b/slab', value: -2.1 })
    })

    test("in b's frame, so a turned b is worked in its own outline's plane", () => {
      const turned = { ...slab, frame: at(0, 0, 0, [90, 0, 30]) }
      expect(fitsInside(dot(...applyFrame(turned.frame, [18, 5, 40])), turned, 1).words).toBe('Passing, 2.00 mm to spare within the outline of b/slab')
    })
  })

  test('the box is taken when b has no outline, and an outline that is all b has needs no word of it', () => {
    const dot = placed('a/dot', [point(5, 5, 30)])
    expect(fitsInside(dot, holder, 0).words).toBe('Failing, 25.00 mm outside')
    expect(fitsInside(dot, placed('b/face', [rect(0, 0, 20, 10, 2)]), 0).words).toBe('Passing, 5.00 mm to spare')
  })

  test('a pair with nothing to compare', () => {
    expect(fitsInside(placed('a/slot', []), holder, 0).words).toBe('Not checked: a/slot has no outline, axis, point or box')
    expect(fitsInside(placed('a/dot', [point(0, 0, 0)]), placed('b/pin', [axis([0, 0, 0])]), 0)).toEqual({ state: 'unchecked', words: 'Not checked: b/pin has no box or outline' })
    expect(fitsInside(holder, placed('b/slot', []), 0).words).toBe('Not checked: b/slot has no outline, axis, point or box')
  })
})

describe('clearance', () => {
  const block = placed('b/block', [box([0, 0, 0], [10, 10, 10])])
  const cube = (frame: Frame): Placed => placed('a/cube', [box([0, 0, 0], [2, 2, 2])], frame)

  test('two boxes: the least distance between them', () => {
    expect(clearance(cube(at(13.2, 4, 4)), block, 2)).toEqual({ state: 'passing', words: 'Passing, 3.20 mm clear (2.00 asked)', value: 3.2 })
    expect(clearance(cube(at(11.1, 4, 4)), block, 2)).toEqual({ state: 'failing', words: 'Failing, 1.10 mm clear (2.00 asked)', value: 1.1 })
    // Corner to corner.
    expect(clearance(cube(at(13, 14, 10)), block, 0).value).toBeCloseTo(5, 6)
  })

  test('boxes that overlap, or lie one inside the other, touch', () => {
    const touching = { state: 'failing', words: 'Failing, they touch', value: 0 }
    expect(clearance(cube(at(9, 4, 4)), block, 2)).toEqual(touching)
    expect(clearance(cube(at(4, 4, 4)), block, 2)).toEqual(touching)
    expect(clearance(block, cube(at(4, 4, 4)), 2)).toEqual(touching)
    expect(clearance(cube(at(10, 4, 4)), block, 2)).toEqual(touching)
  })

  test("a box of a is its faces in a's frame moved whole, not the square its corners span", () => {
    const corner = placed('b/block', [box([-5, -5, 0], [0, 0, 1])])
    const diamond = placed('a/cube', [box([-1, -1, 0], [1, 1, 1])], at(1.2, 1.2, 0, [0, 0, 45]))
    expect(clearance(diamond, corner, 0.5).value).toBeCloseTo((2.4 - Math.SQRT2) / Math.SQRT2, 6)
    expect(clearance(corner, diamond, 0.5).value).toBeCloseTo((2.4 - Math.SQRT2) / Math.SQRT2, 6)
  })

  test('a point: from the face it is over, and 0 inside a box', () => {
    expect(clearance(placed('a/dot', [point(5, 5, 13)]), block, 2).words).toBe('Passing, 3.00 mm clear (2.00 asked)')
    expect(clearance(placed('a/dot', [point(5, 5, 5)]), block, 2).words).toBe('Failing, they touch')
    expect(clearance(placed('a/dot', [point(0, 0, 0)]), placed('b/dot', [point(1.1, 0, 0)]), 2).words).toBe('Failing, 1.10 mm clear (2.00 asked)')
  })

  test('an outline: its face and its edges, and 0 on it', () => {
    const sheet = placed('b/sheet', [rect(0, 0, 10, 10)])
    expect(clearance(placed('a/dot', [point(5, 5, 4)]), sheet, 1).value).toBe(4)
    expect(clearance(placed('a/dot', [point(5, 5, 0)]), sheet, 1).words).toBe('Failing, they touch')
    expect(clearance(placed('a/dot', [point(13, 5, 4)]), sheet, 1).value).toBe(5)
    // An edge that crosses an edge, 2 above it.
    expect(clearance(placed('a/sheet', [rect(5, -5, 6, 15, 2)]), sheet, 1).value).toBe(2)
  })

  test('an outline that goes through a box touches it, with no corner of either inside the other', () => {
    const through = placed('a/sheet', [rect(-5, -5, 15, 15, 5)])
    expect(clearance(through, block, 1).words).toBe('Failing, they touch')
    expect(clearance(block, through, 1).words).toBe('Failing, they touch')
  })

  test('asked for 0, what is apart passes, and so does what touches', () => {
    expect(clearance(cube(at(10, 4, 4)), block, 0).words).toBe('Passing, 0.00 mm clear (0.00 asked)')
  })

  test('an axis has no clearance, and nothing has none', () => {
    expect(clearance(placed('a/pin', [axis([0, 0, 0])]), block, 1)).toEqual({ state: 'unchecked', words: 'An axis has no clearance' })
    expect(clearance(block, placed('b/pin', [axis([0, 0, 0])]), 1).words).toBe('An axis has no clearance')
    expect(clearance(placed('a/slot', []), block, 1).words).toBe('Not checked: a/slot has no outline, axis, point or box')
    // An axis beside a point is passed over.
    expect(clearance(placed('a/dot', [axis([5, 5, 5]), point(5, 5, 13)]), block, 1).value).toBe(3)
  })

  test('two outlines of 2000 points each are worked out in seconds: their edges pair by pair, and no worse', { timeout: 30_000 }, () => {
    const ring = (radius: number, z: number): Feature => ({
      type: 'outline',
      points: Array.from({ length: 2000 }, (_, i) => [radius * Math.cos((i / 1000) * Math.PI), radius * Math.sin((i / 1000) * Math.PI), z] as Vec3),
      normal: [0, 0, 1]
    })
    const from = performance.now()
    expect(clearance(placed('a/ring', [ring(10, 0)]), placed('b/ring', [ring(10, 3)]), 1).value).toBeCloseTo(3, 6)
    // The four million pairs take under 300 ms on an idle desktop, 1.4 s with 40 runs at once, and have taken over 2 s
    // beside three runs of the whole suite. A cost that grew faster than the pairs would take minutes.
    expect(performance.now() - from).toBeLessThan(6000)
  })
})
