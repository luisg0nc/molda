import {
  BoxGeometry, BufferAttribute, BufferGeometry, LatheGeometry, Matrix4, Plane, ShapeUtils, SphereGeometry, Vector2, Vector3
} from 'three'
import { describe, expect, test } from 'vitest'
import { type CutLoops, cutOf, cutOfAll, fillOf, outlineOf, planeFrame } from './cutFaces'

const HERE = new Matrix4()
/** The plane where the axis is at `at`, its normal along the axis (or against it). */
const across = (axis: 'x' | 'y' | 'z', at: number, way = 1): Plane => {
  const normal = new Vector3(axis === 'x' ? way : 0, axis === 'y' ? way : 0, axis === 'z' ? way : 0)
  return new Plane(normal, -at * way)
}

const areas = (loops: CutLoops): number[] => loops.closed.map((loop) => Math.abs(ShapeUtils.area(loop))).sort((a, b) => a - b)
/** The area of the triangles of a fill. */
function filled(loops: CutLoops): number {
  const fill = fillOf(loops)
  if (!fill) return 0
  const position = fill.getAttribute('position')
  const index = fill.getIndex()!
  let sum = 0
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, index.getX(i + k)))
    const normal = b.sub(a).cross(c.sub(a))
    // All face the one way, to what floats hold of a triangle that is all but a line.
    expect(normal.z).toBeGreaterThan(-1e-4)
    sum += normal.z / 2
  }
  return sum
}
const expectAreas = (loops: CutLoops, wanted: number[], places = 3): void => {
  expect(loops.open).toEqual([])
  expect(areas(loops)).toHaveLength(wanted.length)
  areas(loops).forEach((area, i) => expect(area).toBeCloseTo(wanted[i], places))
}
/** Several geometries as one, with corners of their own for each triangle. */
function together(...parts: BufferGeometry[]): BufferGeometry {
  const corners = parts.flatMap((part) => [...(part.index ? part.toNonIndexed() : part).getAttribute('position').array])
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
}
/** The same solid turned inside out, as the wall of a hollow is. */
function insideOut(geometry: BufferGeometry): BufferGeometry {
  const flipped = geometry.toNonIndexed()
  const position = flipped.getAttribute('position')
  for (let i = 0; i < position.count; i += 3) {
    const [x, y, z] = [position.getX(i + 1), position.getY(i + 1), position.getZ(i + 1)]
    position.setXYZ(i + 1, position.getX(i + 2), position.getY(i + 2), position.getZ(i + 2))
    position.setXYZ(i + 2, x, y, z)
  }
  return flipped
}

/** 30 along X, 20 along Y, 10 along Z, about the origin. */
const box = new BoxGeometry(30, 20, 10)

describe('a box', () => {
  test('cut in the middle gives one loop of its width and depth', () => {
    const loops = cutOf(box, HERE, across('z', 0))
    expectAreas(loops, [600])
    expect(filled(loops)).toBeCloseTo(600, 3)
  })

  test('is cut across each axis', () => {
    expectAreas(cutOf(box, HERE, across('x', 3)), [200])
    expectAreas(cutOf(box, HERE, across('y', -7)), [300])
  })

  test('gives the same loop with a corner of its own for each triangle', () => {
    expectAreas(cutOf(box.toNonIndexed(), HERE, across('z', 0)), [600])
  })

  test.each([
    ['its top', 5, 1, [600]],
    ['its top, the normal down', 5, -1, []],
    ['its bottom', -5, 1, []],
    ['its bottom, the normal down', -5, -1, [600]]
  ])('with the plane on %s gives one clean loop or none', (_what, at, way, wanted) => {
    const loops = cutOf(box, HERE, across('z', at, way))
    expectAreas(loops, wanted)
    if (!wanted.length) {
      expect(fillOf(loops)).toBeNull()
      expect(outlineOf(loops)).toBeNull()
    }
  })

  test('with the plane on a face that floats leave uneven gives one clean loop or none', () => {
    // Turned and moved, and put back where it was by the matrix: each corner of a face is a rounding off the others.
    const turn = new Matrix4().makeRotationAxis(new Vector3(1, 2, 3).normalize(), 0.7).setPosition(500, -900, 250)
    const uneven = new BoxGeometry(30, 20, 10, 5, 5, 5).applyMatrix4(turn)
    const back = turn.clone().invert()
    for (const way of [1, -1]) {
      for (const axis of ['x', 'y', 'z'] as const) {
        const half = { x: 15, y: 10, z: 5 }[axis]
        const face = { x: 200, y: 300, z: 600 }[axis]
        for (const side of [half, -half]) {
          const loops = cutOf(uneven, back, across(axis, side, way))
          expect(loops.open).toEqual([])
          expectAreas(loops, areas(loops).length ? [face] : [], 1)
          expect(areas(loops).length).toBe(Math.sign(side) === way ? 1 : 0)
        }
      }
    }
  })

  test('is not crossed by a plane past it', () => {
    expect(cutOf(box, HERE, across('z', 5.1))).toEqual({ closed: [], open: [] })
    expect(cutOf(box, HERE, across('z', -40, -1))).toEqual({ closed: [], open: [] })
  })

  test('with one side missing is outlined and not filled', () => {
    const open = new BoxGeometry(30, 20, 10).toNonIndexed()
    // The fifth side of a box of three.js is +Z: corners 24 to 30.
    const kept = [...open.getAttribute('position').array]
    kept.splice(24 * 3, 6 * 3)
    const without = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(kept), 3))
    const loops = cutOf(without, HERE, across('x', 0))
    expect(loops.closed).toEqual([])
    expect(loops.open).toHaveLength(1)
    expect(fillOf(loops)).toBeNull()
    const outline = outlineOf(loops)!
    let long = 0
    const position = outline.getAttribute('position')
    for (let i = 0; i < position.count; i += 2) long += new Vector3().fromBufferAttribute(position, i).distanceTo(new Vector3().fromBufferAttribute(position, i + 1))
    expect(long).toBeCloseTo(10 + 20 + 10, 4)
  })

  test('is not filled where one of its loops is open', () => {
    const loose = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([40, 0, -1, 45, 0, -1, 40, 0, 1]), 3))
    const loops = cutOf(together(box, loose), HERE, across('z', 0))
    expect(loops.closed).toHaveLength(1)
    expect(loops.open).toHaveLength(1)
    expect(fillOf(loops)).toBeNull()
  })

  test('is cut the same with a triangle of no area in it', () => {
    const sliver = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([15, 10, -5, 15, 10, 5, 15, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 3))
    expectAreas(cutOf(together(box, sliver), HERE, across('z', 0)), [600])
  })

  test('is closed where one side has a corner that the side beside it does not', () => {
    // Two triangles of a square face on one side of a seam and three on the other, with no sliver between: a corner lies
    // in the middle of the other's side.
    const seam = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([
      // The face z = 0 to 10 of the plane y = 0, as one triangle pair on the left...
      0, 0, 0, 10, 0, 0, 10, 0, 10, 0, 0, 0, 10, 0, 10, 0, 0, 10,
      // ...and on the right with a corner half way up the seam.
      10, 0, 0, 20, 0, 0, 10, 0, 5, 20, 0, 0, 20, 0, 10, 10, 0, 5, 20, 0, 10, 10, 0, 10, 10, 0, 5
    ]), 3))
    const loops = cutOf(seam, HERE, across('z', 3))
    // One run from end to end: the sheet is open, but not broken at the seam.
    expect(loops.open).toHaveLength(1)
    const xs = loops.open[0].map((p) => p.x)
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 20])
  })

  test('cuts only the triangles of a span', () => {
    const two = together(box, new BoxGeometry(4, 4, 4).translate(40, 0, 0))
    expectAreas(cutOf(two, HERE, across('z', 0)), [16, 600])
    expectAreas(cutOf(two, HERE, across('z', 0), [12, 24]), [16])
    expectAreas(cutOf(two, HERE, across('z', 0), [0, 12]), [600])
  })
})

describe('where an item stands', () => {
  // Turned on its side and moved, as an item in the Assembly may be.
  const stands = new Matrix4().makeRotationY(Math.PI / 2).setPosition(100, 50, -20)

  test('the cut is by the plane where the box is drawn', () => {
    // Its own X now runs down the project's Z, so across Z at its middle is the 20 by 10 end.
    const loops = cutOf(box, stands, across('z', -20))
    expectAreas(loops, [200])
  })

  test('the loops lie on the plane, at the places the frame of the plane says', () => {
    const plane = across('z', -26)
    const loops = cutOf(box, stands, plane)
    const to = planeFrame(plane)
    const points = loops.closed[0].map((p) => new Vector3(p.x, p.y, 0).applyMatrix4(to))
    for (const point of points) expect(plane.distanceToPoint(point)).toBeCloseTo(0, 9)
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((n) => Math.round(n * 1e4) / 1e4)).toEqual([95, 105, 40, 60])
  })

  test('holds for a slanted plane', () => {
    const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(1, 0, 1).normalize(), new Vector3(100, 50, -20))
    const loops = cutOf(box, stands, plane)
    expect(loops.open).toEqual([])
    expect(areas(loops)).toHaveLength(1)
    expect(areas(loops)[0]).toBeCloseTo(20 * 10 * Math.SQRT2, 2)
  })

  test('is the same for a mesh that a mirrored node turns inside out', () => {
    expectAreas(cutOf(box, new Matrix4().makeScale(-1, 1, 1), across('z', 1)), [600])
  })
})

describe('planeFrame', () => {
  test('has Z along the normal and begins on the plane', () => {
    for (const plane of [across('x', 4), across('y', -2, -1), across('z', 0), new Plane(new Vector3(1, 2, -2).normalize(), 7)]) {
      const frame = planeFrame(plane)
      const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()]
      frame.extractBasis(x, y, z)
      expect(z.distanceTo(plane.normal)).toBeCloseTo(0, 12)
      expect(x.clone().cross(y).distanceTo(z)).toBeCloseTo(0, 12)
      expect(plane.distanceToPoint(new Vector3().setFromMatrixPosition(frame))).toBeCloseTo(0, 12)
    }
  })
})

describe('a hole is a hole', () => {
  const ring = (r: number, sides: number): number => (sides / 2) * r * r * Math.sin((2 * Math.PI) / sides)
  /** A tube about Y: radius 3 inside and 5 outside. */
  const tube = new LatheGeometry([new Vector2(3, -4), new Vector2(5, -4), new Vector2(5, 4), new Vector2(3, 4), new Vector2(3, -4)], 48)

  test('a tube cut across gives two loops and a ring’s area', () => {
    const loops = cutOf(tube, HERE, across('y', 0.5))
    expectAreas(loops, [ring(3, 48), ring(5, 48)])
    expect(filled(loops)).toBeCloseTo(ring(5, 48) - ring(3, 48), 3)
  })

  test('a plane on the end of a tube gives its ring or nothing', () => {
    expect(filled(cutOf(tube, HERE, across('y', 4)))).toBeCloseTo(ring(5, 48) - ring(3, 48), 3)
    expect(cutOf(tube, HERE, across('y', 4, -1))).toEqual({ closed: [], open: [] })
  })

  test('two holes side by side and a solid within a hole are each taken as they lie', () => {
    const plate = together(
      new BoxGeometry(40, 20, 2),
      insideOut(new BoxGeometry(10, 10, 2).translate(-10, 0, 0)),
      insideOut(new BoxGeometry(10, 10, 2).translate(10, 0, 0)),
      new BoxGeometry(4, 4, 2).translate(10, 0, 0)
    )
    expect(filled(cutOf(plate, HERE, across('z', 0)))).toBeCloseTo(800 - 100 - 100 + 16, 3)
  })

  test('two solids side by side are two faces', () => {
    const two = together(box, new BoxGeometry(4, 4, 4).translate(40, 0, 0))
    expect(filled(cutOf(two, HERE, across('z', 0)))).toBeCloseTo(616, 3)
  })

  test('two solids that touch along a line are two loops', () => {
    const touching = together(new BoxGeometry(2, 2, 2).translate(1, 1, 0), new BoxGeometry(2, 2, 2).translate(-1, -1, 0))
    const loops = cutOf(touching, HERE, across('z', 0))
    expectAreas(loops, [4, 4])
    expect(filled(loops)).toBeCloseTo(8, 4)
  })

  test.each([
    ['left', -1, 0], ['right', 1, 0], ['front', 0, -1], ['back', 0, 1]
  ])('a small solid against the %s of a large one, along part of its side, is no hole in it', (_side, x, y) => {
    const together4 = together(new BoxGeometry(4, 4, 2), new BoxGeometry(1, 1, 2).translate(x * 2.5, y * 2.5, 0))
    expect(filled(cutOf(together4, HERE, across('z', 0.3)))).toBeCloseTo(17, 3)
  })

  test('a hole that reaches the side of its solid is still a hole', () => {
    const notched = together(new BoxGeometry(4, 4, 2), insideOut(new BoxGeometry(1, 1, 2).translate(-1.5, 0, 0)))
    expect(filled(cutOf(notched, HERE, across('z', 0.3)))).toBeCloseTo(15, 3)
  })

  test('a plane on an edge where two faces meet from below leaves nothing', () => {
    // A roof of two faces whose ridge is on the plane.
    const roof = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([
      0, 0, 1, 10, 0, 1, 10, -5, 0, 0, 0, 1, 10, -5, 0, 0, -5, 0,
      10, 0, 1, 0, 0, 1, 0, 5, 0, 10, 0, 1, 0, 5, 0, 10, 5, 0
    ]), 3))
    expect(cutOf(roof, HERE, across('z', 1))).toEqual({ closed: [], open: [] })
  })
})

describe('the pieces of one solid', () => {
  test('are cut as one where each is a mesh of its own, as a node of two colours is', () => {
    const corners = [...box.toNonIndexed().getAttribute('position').array]
    const piece = (from: number, to: number): BufferGeometry =>
      new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(corners.slice(from * 9, to * 9)), 3))
    const [ends, sides] = [piece(0, 4), piece(4, 12)]
    expect(cutOf(sides, HERE, across('z', 0)).open.length).toBeGreaterThan(0)
    expectAreas(cutOfAll([{ geometry: ends, matrix: HERE }, { geometry: sides, matrix: HERE }], across('z', 0)), [600])
  })
})

describe('a mesh of a million triangles', () => {
  test('is cut, with a fill, in one loop', () => {
    const sphere = new SphereGeometry(50, 1000, 501)
    expect(sphere.index!.count / 3).toBe(1_000_000)
    const loops = cutOf(sphere, HERE, across('z', 0.05))
    expect(loops.open).toEqual([])
    expect(loops.closed).toHaveLength(1)
    expect(filled(loops)).toBeGreaterThan(Math.PI * 2500 * 0.999)
  }, 60_000)
})
