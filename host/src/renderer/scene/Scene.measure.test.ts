// What Measure takes of a scene with no WebGL: the face under a press in its item's frame, the face behind it, a face
// by its ref after a build, lit faces, and the surface of a mesh under a matrix that mirrors.

import { ORIGIN, type Surface, type Vec3 } from '@molda/sdk'
import { BoxGeometry, Matrix4 } from 'three'
import { afterEach, describe, expect, test } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { type TestPrimitive, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { pinOfClick } from './marks'
import { type FaceHit, surfaceThrough, unitOf } from './measure'
import { OVERLAY } from './picking'
import { FOV, Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
/** The body's +X side, its first two triangles, is the face `F1`. */
const refs: RefMap = { format: 1, nodes: { body: 'body', lid: 'lid' }, ranges: [{ node: 'body', from: 0, to: 2, ref: 'F1' }] }

function cube([w, d, h]: Vec3, [x, y, z]: Vec3 = [0, 0, 0]): TestPrimitive {
  const geometry = new BoxGeometry(w, d, h).translate(x, y, z).toNonIndexed()
  const position = geometry.getAttribute('position')
  const triangles: TestPrimitive = []
  for (let t = 0; t < position.count / 3; t++) {
    const corner = (k: number): number[] => [position.getX(t * 3 + k), position.getY(t * 3 + k), position.getZ(t * 3 + k)]
    triangles.push([corner(0), corner(1), corner(2)])
  }
  return triangles
}

/** A body 40 long, 20 deep and 10 high about the origin, and a lid 10 square and 4 high on it. */
const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'lid', mesh: 1 }], [[cube([40, 20, 10])], [cube([10, 10, 4], [12, 0, 7])]])

const item = (id: string, over: Partial<SceneItem> = {}): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: id, refs, version: '1' }, ...over
})

const made: Scene[] = []
async function scene(...list: SceneItem[]): Promise<Scene> {
  const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
  made.push(one)
  one.resize(800, 600)
  one.setItems(list)
  await one.settled()
  return one
}
afterEach(() => {
  for (const one of made.splice(0)) one.dispose()
})

/** The face drawn at a point of the project, pressed from a camera there. */
function pressAt(one: Scene, from: Vec3, point: Vec3): FaceHit | 'cut' | null {
  one.setCamera({ position: from, target: point, fov: FOV })
  const at = one.project(point)!
  return one.faceAt(at.x, at.y)
}

const near = (surface: Surface | null | undefined): unknown =>
  surface && JSON.parse(JSON.stringify(surface, (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 + 0 : value)))

describe('a face pressed for Measure', () => {
  test('is flat, in its item frame, with no ref where the map names no range there', async () => {
    const one = await scene(item('lamp'))
    const face = pressAt(one, [-10, 0, 200], [-10, 0, 5]) as FaceHit
    expect(face).toMatchObject({ item: 'lamp', ref: null, part: 'lamp/body', alternate: false })
    expect(near(face.surface)).toEqual({ type: 'plane', at: expect.any(Array), normal: [0, 0, 1] })
    expect(face.point[2]).toBeCloseTo(5)
    expect(face.triangles.length).toBeGreaterThan(0)
  })

  test("is the map's range where it has one, with the range's triangles", async () => {
    const one = await scene(item('lamp'))
    const face = pressAt(one, [200, 0, 0], [20, 0, 0]) as FaceHit
    expect(face.ref).toBe('lamp/F1')
    expect([...face.triangles]).toEqual([0, 1])
    expect(near(face.surface)).toMatchObject({ type: 'plane', normal: [1, 0, 0] })
    expect((face.surface as { at: Vec3 }).at[0]).toBeCloseTo(20)
  })

  test('of a turned and moved item is in its own frame', async () => {
    const one = await scene(item('lamp', { frame: { position: [0, 50, 0], rotation: [0, 0, 90] } }))
    // Its +X side looks along +Y in the project, at y 70.
    const face = pressAt(one, [0, 300, 0], [0, 70, 0]) as FaceHit
    expect(face.ref).toBe('lamp/F1')
    expect(near(face.surface)).toMatchObject({ type: 'plane', normal: [1, 0, 0] })
    expect(face.point[0]).toBeCloseTo(20)
  })

  test('of a part moved apart is where it stands with the others', async () => {
    const one = await scene(item('lamp'))
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    const face = pressAt(one, [12, 0, 300], [12, 0, 49]) as FaceHit
    expect(face.part).toBe('lamp/lid')
    expect(face.point[2]).toBeCloseTo(9)
    expect((face.surface as { at: Vec3 }).at[2]).toBeCloseTo(9)
  })

  test('has the face behind it through its part: a wall', async () => {
    const one = await scene(item('lamp'))
    const top = pressAt(one, [-10, 0, 200], [-10, 0, 5]) as FaceHit
    const far = one.wallBehind(top)!
    expect(far.part).toBe('lamp/body')
    expect(near(far.surface)).toMatchObject({ type: 'plane', normal: [0, 0, -1] })
    expect((far.surface as { at: Vec3 }).at[2]).toBeCloseTo(-5)
  })

  test('by its ref after a build, and none for a ref that names no face', async () => {
    const one = await scene(item('lamp'))
    const face = one.faceOfRef('lamp', 'lamp/F1', [20, 0, 0])!
    expect(face.ref).toBe('lamp/F1')
    expect(near(face.surface)).toMatchObject({ type: 'plane', normal: [1, 0, 0] })
    expect(one.faceOfRef('lamp', 'lamp/body', [0, 0, 0])).toBeNull()
    expect(one.faceOfRef('gone', 'gone/F1', [0, 0, 0])).toBeNull()
  })

  test('is lit over its mesh, and the light goes', async () => {
    const one = await scene(item('lamp'))
    const face = pressAt(one, [200, 0, 0], [20, 0, 0]) as FaceHit
    one.setLitFaces([face])
    expect(face.mesh.children.filter((child) => child.userData[OVERLAY])).toHaveLength(1)
    one.setLitFaces([])
    expect(face.mesh.children.filter((child) => child.userData[OVERLAY])).toHaveLength(0)
  })
})

describe("the Assembly's Explode in a scene", () => {
  test('draws an item moved while what reads its place reads where it stands: a pick, a face, its bars', async () => {
    const one = await scene(item('lamp'), item('fan', { frame: { position: [100, 0, 0], rotation: [0, 0, 0] } }))
    const bars = one.sectionBars('x', 'item')
    one.setItemMoves({ fan: [50, 0, 0] })
    expect(one.framesDrawn()).toEqual({ lamp: [0, 0, 0], fan: [150, 0, 0] })
    expect(one.frameOf('fan')!.position).toEqual([100, 0, 0])
    // A press where fan is drawn answers where it stands.
    one.setCamera({ position: [150, 0, 300], target: [150, 0, 0], fov: FOV })
    const at = one.project([150, 0, 5])!
    expect(one.pick(at.x, at.y)).toMatchObject({ item: 'fan', point: [100, expect.any(Number), expect.any(Number)] })
    const face = one.faceAt(at.x, at.y) as FaceHit
    expect(face.point[0]).toBeCloseTo(0)
    // The bars stay where the items stand.
    expect(one.sectionBars('x', 'item')).toEqual(bars)
    // A pin, and the point a toolkit's layer is told, are in the item's own frame: the move is not taken off twice.
    const picked = one.pick(at.x, at.y)
    const pin = pinOfClick(one, picked)!
    expect((pin.anchor as { point: Vec3 }).point[0]).toBeCloseTo(0)
    const told = (one as unknown as { pickedOn(item: string, pick: typeof picked): { point: Vec3 | null } }).pickedOn('fan', picked)
    expect(told.point![0]).toBeCloseTo(0)
    expect(one.inItemFrame('fan', [110, 0, 5])![0]).toBeCloseTo(10)
    one.setItemMoves({})
    expect(one.framesDrawn().fan).toEqual([100, 0, 0])
  })

  test("has the boxes of an item's top parts in its frame, with no offsets", async () => {
    const one = await scene(item('lamp', { frame: { position: [0, 50, 0], rotation: [0, 0, 90] } }))
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    const boxes = one.partBoxes('lamp')
    expect(boxes.map(({ ref }) => ref)).toEqual(['lamp/body', 'lamp/lid'])
    const lid = boxes[1]!
    expect(lid.min.map((n) => Math.round(n))).toEqual([7, -5, 5])
    expect(lid.max.map((n) => Math.round(n))).toEqual([17, 5, 9])
    expect(one.partBoxes('gone')).toEqual([])
  })
})

describe('a surface of a mesh brought into its frame', () => {
  test('keeps its outside under a matrix that mirrors, and scales a radius', () => {
    const mirrored = new Matrix4().makeScale(-1, 1, 1)
    expect(near(surfaceThrough({ type: 'plane', at: [20, 0, 0], normal: [1, 0, 0] }, mirrored))).toEqual({ type: 'plane', at: [-20, 0, 0], normal: [-1, 0, 0] })
    const metres = new Matrix4().makeScale(1000, 1000, 1000)
    expect(unitOf(metres)).toBeCloseTo(1000)
    expect(surfaceThrough({ type: 'cylinder', at: [0, 0, 0], direction: [0, 0, 1], radius: 0.004 }, metres)).toMatchObject({ radius: 4 })
  })
})
