import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, EdgesGeometry, Float32BufferAttribute, Group, type LineBasicMaterial, LineSegments,
  Mesh, MeshStandardMaterial, Plane, PlaneGeometry, Raycaster, SphereGeometry, TorusKnotGeometry, Vector3
} from 'three'
import { describe, expect, test, vi } from 'vitest'
import { EDGE_ANGLE, Edges, edgesOf, MOST_EDGE_TRIANGLES, ownLines } from './edges'
import { OVERLAY } from './picking'

/** Runs a worker to its end. */
function run(work: Generator<void, Float32Array>): Float32Array {
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

/** Segments as a sorted list of words, each with its ends in one order, so that two lists compare as sets. */
function segments(points: ArrayLike<number>): string[] {
  const out: string[] = []
  const at = (i: number) => [points[i]!, points[i + 1]!, points[i + 2]!].map((v) => v.toFixed(4)).join(',')
  for (let i = 0; i < points.length; i += 6) out.push([at(i), at(i + 3)].sort().join(' '))
  return out.sort()
}

const threes = (geometry: BufferGeometry, angle = EDGE_ANGLE) => segments(new EdgesGeometry(geometry, angle).getAttribute('position').array)

describe('the lines of a mesh', () => {
  const shapes: Array<[string, BufferGeometry]> = [
    ['an indexed box', new BoxGeometry(10, 20, 30)],
    ['a box with no index', new BoxGeometry(10, 20, 30).toNonIndexed()],
    ['a cylinder, whose seam has its points twice', new CylinderGeometry(5, 5, 20, 40)],
    ['a cylinder with no index', new CylinderGeometry(5, 8, 20, 12).toNonIndexed()],
    ['an open plane, all of whose lines are at its edge', new PlaneGeometry(10, 10, 4, 4)],
    ['a knot, curved and smooth', new TorusKnotGeometry(10, 3, 64, 8)]
  ]
  for (const [name, geometry] of shapes) {
    test(`are those of three's EdgesGeometry for ${name}`, () => {
      expect(segments(run(edgesOf(geometry)))).toEqual(threes(geometry))
      expect(segments(run(edgesOf(geometry, 1)))).toEqual(threes(geometry, 1))
    })
  }

  test('pass over a triangle with two corners at one point, as three does', () => {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
      0, 0, 0, 10, 0, 0, 0, 10, 0,
      10, 0, 0, 10, 0, 0.00001, 0, 10, 0
    ], 3))
    expect(segments(run(edgesOf(geometry)))).toEqual(threes(geometry))
    expect(segments(run(edgesOf(geometry))).length).toBe(3)
  })

  test('are none for a geometry with no points', () => {
    expect(run(edgesOf(new BufferGeometry())).length).toBe(0)
  })

  for (const [name, geometry] of [
    ['indexed', new SphereGeometry(10, 390, 390)],
    ['with no index', new SphereGeometry(10, 390, 390).toNonIndexed()]
  ] as const) {
    test(`of a mesh of 300 000 triangles, ${name}, are worked out a few thousand points or triangles a step`, () => {
      // Counted, not timed: a step's work is held by how much it takes, whatever else the computer is doing.
      const triangles = (geometry.index ?? geometry.getAttribute('position')).count / 3
      const points = geometry.getAttribute('position').count
      expect(triangles).toBeGreaterThan(300_000)
      const work = edgesOf(geometry)
      let steps = 0
      while (!work.next().done) steps++
      expect(steps).toBeGreaterThanOrEqual(Math.floor(points / 8192) + Math.floor(triangles / 4096))
    })
  }
})

/** A clock whose frames are run by the test, and whose time moves `tick` ms at each look. */
function clock(tick = 0) {
  const frames: Array<() => void> = []
  let time = 0
  return {
    frames,
    frame: (fn: () => void) => void frames.push(fn),
    now: () => (time += tick),
    /** Runs frames until none is asked for, and says how many ran. */
    all(): number {
      let ran = 0
      while (frames.length) {
        frames.shift()!()
        ran++
      }
      return ran
    }
  }
}

const meshOf = (geometry: BufferGeometry) => new Mesh(geometry, new MeshStandardMaterial())
const linesOf = (mesh: Mesh) => mesh.children.filter((one): one is LineSegments => (one as LineSegments).isLineSegments)

describe('the lines of what is drawn', () => {
  test('are worked out over frames, then laid under their meshes, as overlay that is never hit', () => {
    const time = clock()
    let told = 0
    const edges = new Edges(() => told++, time)
    const a = meshOf(new BoxGeometry(10, 10, 10))
    const b = meshOf(new CylinderGeometry(5, 5, 20, 40))
    expect(edges.want([a, b], '#123456')).toEqual({ tooMany: false })
    expect(linesOf(a)).toEqual([])
    expect(time.all()).toBeGreaterThan(0)
    expect(told).toBeGreaterThan(0)
    for (const mesh of [a, b]) {
      const [line, ...more] = linesOf(mesh)
      expect(more).toEqual([])
      expect(line!.userData[OVERLAY]).toBe(true)
      expect(segments(line!.geometry.getAttribute('position').array)).toEqual(threes(mesh.geometry))
      expect((line!.material as LineBasicMaterial).color.getHexString()).toBe('123456')
    }
    const group = new Group().add(a)
    group.updateMatrixWorld(true)
    const ray = new Raycaster(new Vector3(5, 5, 50), new Vector3(0, 0, -1))
    ray.params.Line = { threshold: 10 }
    expect(ray.intersectObject(group, true).every((hit) => hit.object === a)).toBe(true)
    edges.dispose()
  })

  test('take no more than 6 ms of a frame', () => {
    const time = clock(1)
    let told = 0
    const edges = new Edges(() => told++, time)
    const big = meshOf(new SphereGeometry(10, 200, 200))
    edges.want([big], '#000000')
    time.frames.shift()!()
    expect(linesOf(big)).toEqual([])
    expect(told).toBe(0)
    expect(time.all()).toBeGreaterThan(1)
    expect(linesOf(big).length).toBe(1)
    expect(told).toBe(1)
    edges.dispose()
  })

  test('of meshes that share a geometry are worked out once and share it', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const geometry = new BoxGeometry(10, 10, 10)
    const [a, b] = [meshOf(geometry), meshOf(geometry)]
    edges.want([a, b], '#000000')
    time.all()
    expect(linesOf(a)[0]!.geometry).toBe(linesOf(b)[0]!.geometry)
    edges.dispose()
  })

  test('follow a cut their mesh has', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const mesh = meshOf(new BoxGeometry(10, 10, 10))
    const plane = new Plane(new Vector3(0, 0, 1), 0)
    ;(mesh.material as MeshStandardMaterial).clippingPlanes = [plane]
    edges.want([mesh], '#000000')
    time.all()
    expect((linesOf(mesh)[0]!.material as LineBasicMaterial).clippingPlanes).toEqual([plane])
    edges.dispose()
  })

  test('of a mesh that leaves midway are not laid, nor worked on further', () => {
    const time = clock(1)
    const edges = new Edges(() => {}, time)
    const big = meshOf(new SphereGeometry(10, 200, 200))
    const small = meshOf(new BoxGeometry(1, 1, 1))
    edges.want([big, small], '#000000')
    time.frames.shift()!()
    edges.want([small], '#000000')
    const frames = time.all()
    expect(linesOf(big)).toEqual([])
    expect(linesOf(small).length).toBe(1)
    // The sphere took a dozen frames and more: what was left of it is not done.
    expect(frames).toBeLessThan(5)
    edges.dispose()
  })

  test('go from what is no longer wanted, come back at once when it is again, and change ink', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const a = meshOf(new BoxGeometry(10, 10, 10))
    const b = meshOf(new BoxGeometry(5, 5, 5))
    edges.want([a, b], '#000000')
    time.all()
    edges.want([b], '#000000')
    expect(linesOf(a)).toEqual([])
    expect(linesOf(b).length).toBe(1)
    edges.drop()
    expect(linesOf(b)).toEqual([])
    edges.want([a, b], '#ffffff')
    expect(time.frames.length).toBe(0)
    expect(linesOf(a).length).toBe(1)
    expect((linesOf(b)[0]!.material as LineBasicMaterial).color.getHexString()).toBe('ffffff')
    edges.dispose()
    expect(linesOf(a)).toEqual([])
  })

  test('are none for a scene too large for them', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const small = meshOf(new BoxGeometry(1, 1, 1))
    edges.want([small], '#000000')
    time.all()
    const huge = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(9), 3))
    huge.setIndex(new BufferAttribute(new Uint32Array(3 * MOST_EDGE_TRIANGLES), 1))
    expect(edges.want([small, meshOf(huge)], '#000000')).toEqual({ tooMany: true })
    expect(linesOf(small)).toEqual([])
    expect(time.frames.length).toBe(0)
    edges.dispose()
  })

  test('take an ink for each mesh, chosen when they are asked for, whatever its material is when they are laid', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const [dark, light] = [meshOf(new BoxGeometry(10, 10, 10)), meshOf(new BoxGeometry(5, 5, 5))]
    edges.want([dark, light], (mesh) => (mesh === dark ? '#eeeeee' : '#111111'))
    dark.material = new MeshStandardMaterial({ color: 0xffff00 })
    time.all()
    expect((linesOf(dark)[0]!.material as LineBasicMaterial).color.getHexString()).toBe('eeeeee')
    expect((linesOf(light)[0]!.material as LineBasicMaterial).color.getHexString()).toBe('111111')
    edges.want([dark, light], '#222222')
    expect([dark, light].map((mesh) => (linesOf(mesh)[0]!.material as LineBasicMaterial).color.getHexString())).toEqual(['222222', '222222'])
    edges.dispose()
  })

  test('of many meshes go in steps that grow with them, not with their square, and a shared geometry goes once', () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const geometry = new BoxGeometry(1, 1, 1)
    const meshes = Array.from({ length: 2000 }, () => meshOf(geometry))
    edges.want(meshes, '#000000')
    time.all()
    const shared = linesOf(meshes[0]!)[0]!.geometry
    let gone = 0
    shared.addEventListener('dispose', () => gone++)
    const values = vi.spyOn(Map.prototype, 'values')
    const looks = vi.spyOn(Map.prototype, 'get')
    edges.want(meshes.slice(1000), '#000000')
    expect(gone).toBe(0)
    edges.drop()
    expect(gone).toBe(1)
    expect(values.mock.calls.length).toBeLessThan(10)
    // A few looks for each mesh, not one for each mesh of the rest.
    expect(looks.mock.calls.length).toBeLessThan(2000 * 6)
    values.mockRestore()
    looks.mockRestore()
    edges.dispose()
  })

  test("are not made over a content's own lines, which are told apart from ours", () => {
    const time = clock()
    const edges = new Edges(() => {}, time)
    const root = new Group()
    const mesh = meshOf(new BoxGeometry(1, 1, 1))
    root.add(mesh)
    edges.want([mesh], '#000000')
    time.all()
    expect(ownLines(root)).toBe(false)
    root.add(new LineSegments(new BoxGeometry(1, 1, 1)))
    expect(ownLines(root)).toBe(true)
    edges.dispose()
  })
})
