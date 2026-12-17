// The person's Section in a scene with no WebGL: its bars, its planes, its faces, what a pick gets through it, and the
// foot of the view that the bench stands over.

import { ORIGIN, type Vec3 } from '@molda/sdk'
import { BoxGeometry, type Line, type Material, type Mesh, type Object3D } from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { type TestPrimitive, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { contentMeshes, OVERLAY } from './picking'
import { FOV, Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body', lid: 'lid' }, ranges: [] }

/** A closed box of these sizes about a point, its sides facing out. */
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

/** A body 40 long, 20 deep and 10 high about the origin, and a lid 10 square and 4 high on it, off its middle. */
const glb = () =>
  testGlb(
    [{ name: 'body', mesh: 0 }, { name: 'lid', mesh: 1 }],
    [[cube([40, 20, 10])], [cube([10, 10, 4], [12, 0, 7])]],
    undefined,
    [[0.36, 0.52, 0.66], [0.72, 0.4, 0.24]]
  )

const item = (id: string, at: Vec3 = [0, 0, 0], over: Partial<SceneItem> = {}): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: { ...ORIGIN, position: at }, content: { glb: id, refs, version: '1' }, ...over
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

const planesOf = (one: Scene): Array<number[] | null> =>
  (one as unknown as { items: { all(): Array<{ root: Mesh | null }> } }).items
    .all()
    .flatMap(({ root }) => (root ? contentMeshes(root) : []))
    .map((mesh) => {
      const plane = ([] as Material[]).concat(mesh.material)[0]!.clippingPlanes?.[0]
      return plane ? [...plane.normal.toArray(), plane.constant].map((n) => n + 0) : null
    })

/** The same with lines of its own beside each part's triangles, as a toolkit draws its edges: a primitive of each mesh. */
const glbWithLines = () =>
  testGlb(
    [{ name: 'body', mesh: 0 }, { name: 'lid', mesh: 1 }],
    [
      // Each three lines, from six points: two to a line, three to an entry.
      [cube([40, 20, 10]), [[[-20, -10, 5], [20, -10, 5], [-20, -10, -5]], [[20, -10, -5], [-20, 10, 5], [20, 10, 5]]]],
      [cube([10, 10, 4], [12, 0, 7]), [[[7, -5, 9], [17, -5, 9], [7, 5, 9]], [[17, 5, 9], [7, -5, 5], [17, -5, 5]]]]
    ],
    undefined,
    [[0.36, 0.52, 0.66], [0.72, 0.4, 0.24]],
    [[undefined, 1], [undefined, 1]]
  )

/** Of each of a content's own lines, the plane it is cut by, as the plane's normal and constant. */
const linePlanesOf = (one: Scene): Array<number[] | null> => {
  const found: Array<number[] | null> = []
  for (const { root } of (one as unknown as { items: { all(): Array<{ root: Object3D | null }> } }).items.all()) {
    root?.traverse((object) => {
      if (!(object as Line).isLine) return
      const plane = ([] as Material[]).concat((object as Line).material)[0]!.clippingPlanes?.[0]
      found.push(plane ? [...plane.normal.toArray(), plane.constant].map((n) => n + 0) : null)
    })
  }
  return found
}
const lineMaterials = (one: Scene): Material[] => {
  const found: Material[] = []
  for (const { root } of (one as unknown as { items: { all(): Array<{ root: Object3D | null }> } }).items.all()) {
    root?.traverse((object) => void ((object as Line).isLine && found.push(...([] as Material[]).concat((object as Line).material))))
  }
  return found
}

describe('the Section in a scene', () => {
  test("cuts the lines of Edges and See-through as their part, laid before it or after, moved apart too", async () => {
    const one = await scene(item('lamp'))
    const roots = (one as unknown as { items: { all(): Array<{ root: Object3D }> } }).items.all().map(({ root }) => root)
    const laid = (): Array<number[] | null> => {
      const found: Array<number[] | null> = []
      for (const root of roots) {
        root.traverse((object) => {
          if (!(object as Line).isLine || !object.userData[OVERLAY]) return
          const plane = ((object as Line).material as Material).clippingPlanes?.[0]
          found.push(plane ? [...plane.normal.toArray(), plane.constant].map((n) => n + 0) : null)
        })
      }
      return found
    }
    one.setDisplay({ style: 'edges', floor: false })
    await vi.waitFor(() => expect(laid()).toHaveLength(2))
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    expect(laid()).toEqual([[0, 0, -1, 8], [0, 0, -1, 8]])
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    expect(laid()).toEqual([[0, 0, -1, 8], [0, 0, -1, 48]])
    one.setSection({ axis: 'z', at: 8, flip: false, whole: ['lamp/lid'] })
    expect(laid()).toEqual([[0, 0, -1, 8], null])
    one.setDisplay({ style: 'see-through', floor: false })
    await vi.waitFor(() => expect(laid()).toHaveLength(2))
    expect(laid()).toEqual([[0, 0, -1, 8], null])
    one.setSection(null)
    expect(laid()).toEqual([null, null])
  })

  test("cuts a content's own lines as their part, none of a part left whole, and puts their materials back", async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glbWithLines()) })
    made.push(one)
    one.resize(800, 600)
    one.setItems([item('lamp')])
    await one.settled()
    const before = lineMaterials(one)
    expect(before).toHaveLength(2)
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    // As the meshes are: what is under 8 is kept, and the lid's lines are cut 40 up, where the lid is drawn.
    expect(linePlanesOf(one)).toEqual([[0, 0, -1, 8], [0, 0, -1, 48]])
    one.setSection({ axis: 'z', at: 8, flip: false, whole: ['lamp/lid'] })
    expect(linePlanesOf(one)).toEqual([[0, 0, -1, 8], null])
    one.setSection(null)
    expect(linePlanesOf(one)).toEqual([null, null])
    expect(lineMaterials(one).every((material, i) => material === before[i])).toBe(true)
  })

  test('has a bar for each part on an item, and for each item in the Assembly, where they begin and end', async () => {
    const one = await scene(item('lamp'), item('fan', [100, 0, 0]))
    const parts = one.sectionBars('x')
    expect(parts.map(({ ref, name }) => [ref, name])).toEqual([['lamp/body', 'body'], ['lamp/lid', 'lid'], ['fan/body', 'body'], ['fan/lid', 'lid']])
    expect(parts[1]).toMatchObject({ from: 7, to: 17 })
    expect(parts[1]!.colour).toMatch(/^#/)
    const items = one.sectionBars('z', 'item')
    expect(items.map(({ ref, from, to }) => [ref, from, to])).toEqual([['lamp', -5, 9], ['fan', -5, 9]])
    // An item's colour is its largest part's.
    expect(items[0]!.colour).toBe(parts[0]!.colour)
  })

  test("has bars of a turned item along the project's axes", async () => {
    const one = await scene(item('lamp', [0, 50, 0], { frame: { position: [0, 50, 0], rotation: [0, 0, 90] } }))
    const [body, lid] = one.sectionBars('y')
    expect(body!.from).toBeCloseTo(30)
    expect(body!.to).toBeCloseTo(70)
    expect(lid!.from).toBeCloseTo(57)
    expect(lid!.to).toBeCloseTo(67)
  })

  test('has bars of the parts as they stand together, wherever they are drawn', async () => {
    // Standing at the origin and drawn 500 along X by the Assembly's Explode, which tells the scene so.
    const one = await scene(item('lamp'))
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    one.setItemMoves({ lamp: [500, 0, 0] })
    expect(one.sectionBars('z').map(({ from, to }) => [from, to])).toEqual([[-5, 5], [5, 9]])
    expect(one.sectionBars('x', 'item').map(({ from, to }) => [from, to])).toEqual([[-20, 20]])
  })

  test('cuts each part by a plane moved as it is drawn, and puts the materials back as they were', async () => {
    const one = await scene(item('lamp'))
    const before = (one as unknown as { items: { all(): Array<{ root: Mesh }> } }).items.all().flatMap(({ root }) => contentMeshes(root).map((mesh) => mesh.material))
    expect(planesOf(one)).toEqual([null, null])
    one.setControls({ lamp: { clip: null, offsets: { 'lamp/lid': [0, 0, 40] }, hidden: [] } })
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    // Keeps what is under 8, and the lid's plane is 40 up with it.
    expect(planesOf(one)).toEqual([[0, 0, -1, 8], [0, 0, -1, 48]])
    one.setSection(null)
    expect(planesOf(one)).toEqual([null, null])
    const after = (one as unknown as { items: { all(): Array<{ root: Mesh }> } }).items.all().flatMap(({ root }) => contentMeshes(root).map((mesh) => mesh.material))
    expect(after).toEqual(before)
    expect(after.every((material, i) => material === before[i])).toBe(true)
    expect(one.sectionFacesDrawn()).toEqual([])
  })

  test("moves the planes with the Assembly's move of an item", async () => {
    const one = await scene(item('lamp'))
    one.setSection({ axis: 'x', at: 0, flip: true, whole: [] })
    one.setItemMoves({ lamp: [30, 0, 0] })
    expect(planesOf(one)).toEqual([[1, 0, 0, -30], [1, 0, 0, -30]])
  })

  test('draws a face where it goes through each part, none for what is left whole, hidden or a ghost', async () => {
    const one = await scene(item('lamp'), item('fan', [100, 0, 0]))
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    expect(one.sectionFacesDrawn()).toEqual([{ ref: 'lamp/lid', item: 'lamp', filled: true }, { ref: 'fan/lid', item: 'fan', filled: true }])
    one.setSection({ axis: 'z', at: 0, flip: false, whole: ['fan', 'lamp/lid'] })
    expect(one.sectionFacesDrawn()).toEqual([{ ref: 'lamp/body', item: 'lamp', filled: true }])
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    one.setControls({ lamp: { clip: null, offsets: {}, hidden: ['lamp/lid'] } })
    one.setGhosts({ lamp: ['lamp/lid'] })
    expect(one.sectionFacesDrawn().map(({ item }) => item)).toEqual(['fan'])
  })

  test("leaves a toolkit's cut of an item on it", async () => {
    const one = await scene(item('lamp'))
    one.setControls({ lamp: { clip: { at: [0, 0, 1], normal: [0, 0, 1] }, offsets: {}, hidden: [] } })
    const theirs = planesOf(one)
    one.setSection({ axis: 'z', at: 8, flip: false, whole: [] })
    expect(planesOf(one)).toEqual(theirs)
    expect(theirs[0]).not.toBeNull()
    expect(theirs[0]![3]).not.toBe(8)
    expect(one.sectionFacesDrawn()).toEqual([])
  })

  test('picks a cut face as its part, never what is behind it, and nothing that is cut away', async () => {
    const one = await scene(item('lamp'))
    one.setCamera({ position: [0, 0, 600], target: [0, 0, 0], fov: FOV })
    const onLid = one.project([12, 0, 0])!
    expect(one.pick(onLid.x, onLid.y)).toMatchObject({ ref: 'lamp/lid', item: 'lamp' })
    // Cut at 6: the lid's top is cut away, and through it is the lid's own face.
    one.setSection({ axis: 'z', at: 6, flip: false, whole: [] })
    const picked = one.pick(onLid.x, onLid.y)
    expect(picked).toMatchObject({ ref: 'lamp/lid', item: 'lamp' })
    expect(picked.point![2]).toBeCloseTo(6)
    // Off the lid, through the body's cut face at 0: the body's, not the lid's that is cut away above it.
    one.setSection({ axis: 'z', at: 0, flip: false, whole: [] })
    const through = one.pick(onLid.x, onLid.y)
    expect(through).toMatchObject({ ref: 'lamp/body', item: 'lamp' })
    expect(through.point![2]).toBeCloseTo(0)
    // Left whole, the lid's top is what is there.
    one.setSection({ axis: 'z', at: 0, flip: false, whole: ['lamp/lid'] })
    expect(one.pick(onLid.x, onLid.y).point![2]).toBeCloseTo(9)
  })

  test('says where its arrow is on the view, and how far a millimetre of the axis goes there', async () => {
    const one = await scene(item('lamp'))
    one.setCamera({ position: [0, -600, 0], target: [0, 0, 0], fov: FOV })
    expect(one.sectionArrow()).toBeNull()
    one.setSection({ axis: 'x', at: 10, flip: false, whole: [] })
    const arrow = one.sectionArrow()!
    const middle = one.project([10, 0, 9])!
    expect(arrow.at.x).toBeCloseTo(middle.x, 0)
    // Over the top of what is drawn.
    expect(arrow.at.y).toBeLessThan(middle.y)
    expect(arrow.along.x).toBeGreaterThan(0)
    expect(Math.abs(arrow.along.y)).toBeLessThan(1e-6)
  })
})

describe('the foot of the view', () => {
  test('moves what is drawn up by half of it, and a pick goes by where it is drawn', async () => {
    const one = await scene(item('lamp'))
    one.setCamera({ position: [0, 0, 600], target: [0, 0, 0], fov: FOV })
    expect(one.project([0, 0, 0])).toEqual({ x: 400, y: 300 })
    one.setFoot(200)
    const at = one.project([0, 0, 0])!
    expect(at.x).toBeCloseTo(400)
    expect(at.y).toBeCloseTo(200)
    const lid = one.project([12, 0, 9])!
    expect(one.pick(lid.x, lid.y)).toMatchObject({ ref: 'lamp/lid' })
  })

  test('is left out of what Fit fits', async () => {
    const one = await scene(item('lamp'))
    one.setFoot(400)
    one.fit()
    // All of it is in the 200 pixels left over the foot.
    const corners: Vec3[] = [[-20, -10, -5], [20, 10, 9], [-20, 10, 9], [20, -10, -5]]
    for (const corner of corners) {
      const { x, y } = one.project(corner)!
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(200)
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(800)
    }
  })
})
