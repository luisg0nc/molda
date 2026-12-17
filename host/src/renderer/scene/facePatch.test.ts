import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry,
  InterleavedBuffer, InterleavedBufferAttribute, LatheGeometry, Matrix4, PlaneGeometry, Shape, SphereGeometry,
  TorusGeometry, Vector2, Vector3
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { describe, expect, test } from 'vitest'
import { type Patch, patchAt } from './facePatch'

const triangles = (geometry: BufferGeometry): number => (geometry.index ?? geometry.getAttribute('position')).count / 3

/** The corners of one triangle. */
function cornersOf(geometry: BufferGeometry, triangle: number): Vector3[] {
  const position = geometry.getAttribute('position')
  return [0, 1, 2].map((corner) => {
    const at = 3 * triangle + corner
    return new Vector3().fromBufferAttribute(position, geometry.index ? geometry.index.getX(at) : at)
  })
}

/** The first triangle whose middle answers. */
function find(geometry: BufferGeometry, where: (middle: Vector3, normal: Vector3) => boolean): number {
  for (let t = 0; t < triangles(geometry); t++) {
    const [a, b, c] = cornersOf(geometry, t)
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    if (where(a.clone().add(b).add(c).divideScalar(3), normal)) return t
  }
  throw new Error('no such triangle')
}

const planeOf = (patch: Patch): { at: number[]; normal: number[] } => {
  if (patch.surface?.type !== 'plane') throw new Error(`not flat: ${JSON.stringify(patch.surface)}`)
  return patch.surface
}
const cylinderOf = (patch: Patch): { at: number[]; direction: number[]; radius: number } => {
  if (patch.surface?.type !== 'cylinder') throw new Error(`not round: ${JSON.stringify(patch.surface)}`)
  return patch.surface
}
const near = (actual: readonly number[], wanted: readonly number[], places = 5): void => {
  wanted.forEach((n, i) => expect(actual[i]).toBeCloseTo(n, places))
}
/** The same line, whichever way each runs. */
const along = (actual: readonly number[], wanted: Vector3, places = 5): void => {
  expect(Math.abs(new Vector3(...(actual as [number, number, number])).dot(wanted.clone().normalize()))).toBeCloseTo(1, places)
}

/** A tube about Y: radius 3 inside and 5 outside, 8 long. Its seam has corners a rounding apart. */
const tube = (sides = 48): BufferGeometry =>
  new LatheGeometry([new Vector2(3, -4), new Vector2(5, -4), new Vector2(5, 4), new Vector2(3, 4), new Vector2(3, -4)], sides)
const radiusOf = (middle: Vector3): number => Math.hypot(middle.x, middle.z)

describe('a flat face', () => {
  const cube = new BoxGeometry(10, 10, 10)

  test('is one side of a cube, with its way out', () => {
    const patch = patchAt(cube, find(cube, (_, n) => n.x > 0.9))
    expect(patch.triangles).toHaveLength(2)
    near(planeOf(patch).normal, [1, 0, 0])
    near(planeOf(patch).at, [5, 0, 0])
  })

  test('is grown over all the triangles of a side, though the corners are not shared', () => {
    const fine = new BoxGeometry(12, 6, 3, 6, 4, 2).toNonIndexed()
    const patch = patchAt(fine, find(fine, (_, n) => n.y < -0.9))
    expect(patch.triangles).toHaveLength(6 * 2 * 2)
    near(planeOf(patch).normal, [0, -1, 0])
    near(planeOf(patch).at, [0, -3, 0])
  })

  test('is read from corners that lie between others in one buffer', () => {
    const plain = new BoxGeometry(10, 10, 10)
    const position = plain.getAttribute('position')
    const packed = new Float32Array(position.count * 6)
    for (let i = 0; i < position.count; i++) packed.set([9, 9, 9, position.getX(i), position.getY(i), position.getZ(i)], i * 6)
    plain.setAttribute('position', new InterleavedBufferAttribute(new InterleavedBuffer(packed, 6), 3, 3))
    near(planeOf(patchAt(plain, find(plain, (_, n) => n.z > 0.9))).at, [0, 0, 5])
  })

  test('is found in a mesh that was turned and moved, with corners that are floats', () => {
    const turned = new BoxGeometry(40, 30, 20, 4, 4, 4).applyMatrix4(new Matrix4().makeRotationAxis(new Vector3(1, 2, 3).normalize(), 0.7).setPosition(500, -900, 250))
    const out = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7)
    const patch = patchAt(turned, find(turned, (_, n) => n.dot(out) > 0.99))
    expect(patch.triangles).toHaveLength(32)
    near(planeOf(patch).normal, out.toArray(), 4)
  })

  test('stops at another face that does not touch it, though both lie in one plane', () => {
    const one = new BoxGeometry(2, 2, 2).toNonIndexed()
    const two = new BoxGeometry(2, 2, 2).toNonIndexed().translate(10, 0, 0)
    const both = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([...one.getAttribute('position').array, ...two.getAttribute('position').array]), 3))
    expect(patchAt(both, find(both, (m, n) => n.z > 0.9 && m.x < 5)).triangles).toHaveLength(2)
  })

  test('passes over a triangle with no area that stitches two parts of it together', () => {
    // A square of two triangles beside one of three, whose shared side has a corner in its middle on one side only, and
    // the sliver that closes the gap, as a mesher leaves it.
    const corners = [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 20, 0, 0, 20, 10, 0, 10, 5, 0]
    const index = [0, 1, 2, 0, 2, 3, /* sliver */ 1, 6, 2, 1, 4, 6, 4, 5, 6, 5, 2, 6]
    const stitched = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
    stitched.setIndex(index)
    const patch = patchAt(stitched, 0)
    expect([...patch.triangles].sort()).toEqual([0, 1, 3, 4, 5])
    near(planeOf(patch).normal, [0, 0, 1])
  })

  test('holds at most 200,000 triangles', () => {
    const fine = new PlaneGeometry(100, 100, 320, 320)
    expect(triangles(fine)).toBe(204_800)
    const patch = patchAt(fine, 0)
    expect(patch.triangles).toHaveLength(200_000)
    near(planeOf(patch).normal, [0, 0, 1])
  })

  test('has no surface where the pressed triangle has no area', () => {
    const flat = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]), 3))
    expect(patchAt(flat, 0)).toEqual({ triangles: [0], surface: null })
  })

  test('is found among corners that are no numbers, as a broken file has them', () => {
    const corners = new Float32Array(9 + 9 * 2000).fill(Number.NaN)
    corners.set([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const broken = new BufferGeometry().setAttribute('position', new BufferAttribute(corners, 3))
    broken.boundingBox = new Box3(new Vector3(0, 0, 0), new Vector3(1, 1, 0))
    const patch = patchAt(broken, 0)
    expect(patch.triangles).toEqual([0])
    near(planeOf(patch).normal, [0, 0, 1])
  })

  test('has no surface where there is no such triangle', () => {
    expect(patchAt(cube, 99)).toEqual({ triangles: [], surface: null })
  })
})

describe('a round face', () => {
  test('is the side of a cylinder of 48 sides, with its radius and its axis', () => {
    const rod = new CylinderGeometry(4, 4, 10, 48)
    const patch = patchAt(rod, find(rod, (_, n) => Math.abs(n.y) < 0.1))
    expect(patch.triangles).toHaveLength(96)
    const round = cylinderOf(patch)
    expect(Math.abs(round.radius - 4) / 4).toBeLessThan(0.01)
    along(round.direction, new Vector3(0, 1, 0))
    near(round.at, [0, 0, 0])
  })

  test('leaves the ends of the cylinder flat', () => {
    const rod = new CylinderGeometry(4, 4, 10, 48)
    const patch = patchAt(rod, find(rod, (_, n) => n.y > 0.9))
    expect(patch.triangles).toHaveLength(48)
    near(planeOf(patch).normal, [0, 1, 0])
  })

  test('is the bore of a tube and its outside, each to its own radius, across the seam', () => {
    const pipe = tube()
    const inside = patchAt(pipe, find(pipe, (m, n) => Math.abs(n.y) < 0.1 && radiusOf(m) < 3.5))
    const outside = patchAt(pipe, find(pipe, (m, n) => Math.abs(n.y) < 0.1 && radiusOf(m) > 4.5))
    expect(inside.triangles).toHaveLength(96)
    expect(outside.triangles).toHaveLength(96)
    expect(cylinderOf(inside).radius).toBeCloseTo(3, 3)
    expect(cylinderOf(outside).radius).toBeCloseTo(5, 3)
  })

  test('is a quarter of a cylinder, turned and moved', () => {
    const way = new Vector3(2, -1, 1).normalize()
    const arc = new CylinderGeometry(6, 6, 9, 12, 3, true, 0.3, Math.PI / 2).applyMatrix4(new Matrix4().makeRotationAxis(way, 1.1).setPosition(300, 200, -100))
    const axis = new Vector3(0, 1, 0).applyAxisAngle(way, 1.1)
    const patch = patchAt(arc, 0)
    expect(patch.triangles).toHaveLength(triangles(arc))
    const round = cylinderOf(patch)
    expect(round.radius).toBeCloseTo(6, 3)
    along(round.direction, axis, 4)
    near(new Vector3(...(round.at as [number, number, number])).sub(new Vector3(300, 200, -100)).cross(axis).toArray(), [0, 0, 0], 3)
  })

  test('is not said of two flat faces that meet at a slight crease, though a circle goes through their corners: each is flat', () => {
    const [c, s] = [Math.cos((18 * Math.PI) / 180), Math.sin((18 * Math.PI) / 180)]
    // A floor 10 wide, and a second face that leaves its edge 18 degrees up.
    const creased = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([
      -10, 0, 0, 0, 0, 0, 0, 5, 0, -10, 0, 0, 0, 5, 0, -10, 5, 0,
      0, 0, 0, 10 * c, 0, 10 * s, 10 * c, 5, 10 * s, 0, 0, 0, 10 * c, 5, 10 * s, 0, 5, 0
    ]), 3))
    const floor = patchAt(creased, 0)
    expect(floor.triangles).toEqual([0, 1])
    near(planeOf(floor).normal, [0, 0, 1])
    const slope = patchAt(creased, 2)
    expect(slope.triangles).toEqual([2, 3])
    near(planeOf(slope).normal, [-s, 0, c])
  })

  test('has no surface where it turns less than 15 degrees', () => {
    const slight = new CylinderGeometry(100, 100, 10, 4, 1, true, 0, (10 * Math.PI) / 180)
    expect(patchAt(slight, 0).surface).toBeNull()
  })

  test('is not said of a sphere, of a cone or of a ring', () => {
    expect(patchAt(new SphereGeometry(5, 48, 32), 500).surface).toBeNull()
    const cone = new CylinderGeometry(2, 6, 10, 48, 1, true)
    expect(patchAt(cone, 0).surface).toBeNull()
    const bend = new LatheGeometry(Array.from({ length: 9 }, (_, i) => new Vector2(10 + 3 * Math.cos((i * Math.PI) / 16), 3 * Math.sin((i * Math.PI) / 16))), 48)
    expect(patchAt(bend, 0).surface).toBeNull()
  })

  test('is measured in a mesh whose unit is not the millimetre', () => {
    // Metres: a quarter of a round edge of 2 mm radius, which within a millimetre of one plane would read as flat.
    const edge = new CylinderGeometry(0.002, 0.002, 0.03, 8, 1, true, 0, Math.PI / 2)
    expect(cylinderOf(patchAt(edge, 0, undefined, 1000)).radius).toBeCloseTo(0.002, 7)
  })
})

describe('a flat face that runs smoothly into a curve', () => {
  /** The normal of a triangle where it looks along an axis, else null. */
  const alongAxis = (geometry: BufferGeometry, triangle: number): number[] | null => {
    const [a, b, c] = cornersOf(geometry, triangle)
    const normal = b.sub(a).cross(c.sub(a)).normalize()
    return normal.toArray().some((n) => Math.abs(n) > 0.99999) ? normal.toArray().map((n) => Math.round(n) + 0) : null
  }
  /** What each triangle pressed reads as: the flat face's way out, rounded, or none. */
  const reads = (geometry: BufferGeometry, triangle: number): number[] | null => {
    const { surface } = patchAt(geometry, triangle)
    return surface?.type === 'plane' ? surface.normal.map((n) => Math.round(n * 1e6) / 1e6 + 0) : null
  }

  test('is a side of a box with rounded edges, and no facet of an edge or a corner is flat', () => {
    const box = new RoundedBoxGeometry(40, 30, 20, 4, 3)
    let flat = 0
    for (let t = 0; t < triangles(box); t++) {
      const side = alongAxis(box, t)
      expect(reads(box, t), `triangle ${t}`).toEqual(side)
      if (side) flat++
    }
    // Two triangles on each of the six sides.
    expect(flat).toBe(12)
  })

  test('is a side of a rounded box that was turned and moved, with corners that are floats', () => {
    const way = new Vector3(1, 2, 3).normalize()
    const box = new RoundedBoxGeometry(40, 30, 20, 4, 3)
    const side = find(box, (_, n) => n.x > 0.99999)
    box.applyMatrix4(new Matrix4().makeRotationAxis(way, 0.7).setPosition(500, -900, 250))
    const patch = patchAt(box, side)
    expect(patch.triangles).toHaveLength(2)
    near(planeOf(patch).normal, new Vector3(1, 0, 0).applyAxisAngle(way, 0.7).toArray(), 4)
  })

  test('is a side of a slot, and no facet of its round ends is flat', () => {
    const slot = new Shape()
    slot.moveTo(-10, -5).lineTo(10, -5).absarc(10, 0, 5, -Math.PI / 2, Math.PI / 2, false).lineTo(-10, 5).absarc(-10, 0, 5, Math.PI / 2, (3 * Math.PI) / 2, false)
    const block = new ExtrudeGeometry(slot, { depth: 8, bevelEnabled: false, curveSegments: 24 })
    const side = find(block, (middle, n) => n.y < -0.999 && Math.abs(middle.x) < 5)
    const patch = patchAt(block, side)
    expect(patch.triangles).toHaveLength(2)
    near(planeOf(patch).normal, [0, -1, 0])
    near([planeOf(patch).at[1]], [-5])
    for (let t = 0; t < triangles(block); t++) {
      const [a, b, c] = cornersOf(block, t)
      const middle = a.clone().add(b).add(c).divideScalar(3)
      // Past the ends of the straight sides, and on neither cap: a facet of a half cylinder.
      const curved = Math.abs(middle.x) > 10 && Math.abs(middle.z - 4) < 3.9 && b.clone().sub(a).cross(c.clone().sub(a)).length() > 1e-6
      if (curved && Math.abs(b.sub(a).cross(c.sub(a)).normalize().y) < 0.99) expect(reads(block, t), `triangle ${t}`).toBeNull()
    }
  })

  test.each<[string, () => BufferGeometry]>([
    ['a sphere', () => new SphereGeometry(5, 24, 16)],
    ['a sphere of single facets', () => new IcosahedronGeometry(5, 4)],
    ['a torus', () => new TorusGeometry(10, 3, 16, 40)],
    ['a cone', () => new CylinderGeometry(2, 6, 10, 32, 1, true)],
    ['a cone in bands', () => new CylinderGeometry(2, 6, 10, 32, 6, true)],
    ['a wave, whose strips are many triangles each', () => {
      const wave = new PlaneGeometry(40, 20, 40, 8)
      const position = wave.getAttribute('position')
      for (let i = 0; i < position.count; i++) position.setZ(i, 3 * Math.sin(position.getX(i) / 5))
      return wave
    }]
  ])('is nowhere on %s', (_what, make) => {
    const geometry = make()
    const step = Math.max(1, Math.floor(triangles(geometry) / 200))
    for (let t = 0; t < triangles(geometry); t += step) expect(patchAt(geometry, t).surface, `triangle ${t}`).toBeNull()
  })
})

describe('a face the ref map names', () => {
  const cube = new BoxGeometry(10, 10, 10)

  test('is those triangles and no others', () => {
    // The third side of a box of three.js is its top, +Y: triangles 4 and 5.
    const patch = patchAt(cube, 4, [4, 6])
    expect(patch.triangles).toEqual([4, 5])
    near(planeOf(patch).normal, [0, 1, 0])
  })

  test('is not grown past them', () => {
    const rod = new CylinderGeometry(4, 4, 10, 48)
    const patch = patchAt(rod, 0, [0, 24])
    expect(patch.triangles).toHaveLength(24)
    expect(cylinderOf(patch).radius).toBeCloseTo(4, 3)
  })

  test('has no surface where they are neither flat nor round, a whole box among them', () => {
    expect(patchAt(cube, 0, [0, 12])).toMatchObject({ surface: null })
  })

  test('has no surface where they face both ways in one plane', () => {
    const sheet = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 2, 1, 0, 3, 0, 0]), 3))
    expect(patchAt(sheet, 0, [0, 2]).surface).toBeNull()
  })

  test('is held to the triangles the mesh has', () => {
    expect(patchAt(cube, 10, [10, 40]).triangles).toEqual([10, 11])
  })
})
