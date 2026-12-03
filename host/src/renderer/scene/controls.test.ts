// Scene controls on a scene with no WebGL: what is moved, hidden and picked, and what the materials are cut by. The
// pixels, which need WebGL, are the e2e spec's (`sceneControls.spec.ts`).

import { NO_CONTROLS, ORIGIN, type SceneControls, type Vec3 } from '@molda/sdk'
import type { LayerPointer } from '@molda/sdk/ui'
import * as THREE from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { gltfPoint, inGltfSpace, square, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { sceneControls } from './controls'
import type { Attach } from './layers'
import { Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { low: 'one', high: 'two' }, ranges: [] }
/** Two squares side by side, one at z 0 and one at z 10. */
const glb = () => testGlb([{ name: 'low', mesh: 0 }, { name: 'high', mesh: 1 }], [[square(10, 0, -20)], [square(10, 10, 20)]])

const item = (id: string, over: Partial<SceneItem> = {}): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: id, refs, version: '1' }, ...over
})
const controls = (change: Partial<SceneControls>): SceneControls => ({ clip: null, offsets: {}, hidden: [], ...change })
const AT_5 = { at: [0, 0, 5] as Vec3, normal: [0, 0, 1] as Vec3 }

const made: Scene[] = []
const roots: THREE.Object3D[] = []
async function scene(list: SceneItem[], load: () => ArrayBuffer = glb): Promise<Scene> {
  const one = new Scene(null, {
    project,
    load: async () => {
      const root = await parseGlb(load())
      roots.push(root)
      return root
    }
  })
  made.push(one)
  one.resize(800, 600)
  one.setItems(list)
  await one.settled()
  // From straight above, so that a point of the screen is a point of the plane.
  one.setCamera({ position: [0, -0.001, 200], target: [0, 0, 0], fov: 30 })
  return one
}
afterEach(() => {
  for (const one of made.splice(0)) one.dispose()
  roots.splice(0)
})

/** What a click at the middle of a ref, as it is drawn, picks. */
const clicked = (one: Scene, ref: string) => {
  const at = one.screenPoint(ref)!
  return one.pick(at.x, at.y)
}

const materialsOf = (root: THREE.Object3D): THREE.Material[] => {
  const found: THREE.Material[] = []
  root.traverse((object) => {
    const { material } = object as THREE.Mesh
    if (material) found.push(...(Array.isArray(material) ? material : [material]))
  })
  return found
}
/** The planes each material of a content is cut by, as numbers. */
const planesOf = (root: THREE.Object3D) =>
  materialsOf(root).map((material) => (material.clippingPlanes ?? []).map((plane) => [...plane.normal.toArray(), plane.constant]))

describe('a clip', () => {
  test('is a plane on every material of its item alone, and a pick on what it cuts away hits nothing', async () => {
    const one = await scene([item('a'), item('b', { frame: { ...ORIGIN, position: [0, 40, 0] } })])
    const above = one.screenPoint('a/two')!
    one.setControls({ a: controls({ clip: AT_5 }) })
    const [a, b] = roots
    expect(planesOf(a)).toEqual([[[0, 0, -1, 5]], [[0, 0, -1, 5]]])
    expect(planesOf(b)).toEqual([[], []])
    expect(one.pick(above.x, above.y)).toEqual({ ref: null, item: null, point: null })
    expect(clicked(one, 'a/one').ref).toBe('a/one')
    expect(clicked(one, 'b/two').ref).toBe('b/two')
    one.setControls({})
    expect(planesOf(a)).toEqual([[], []])
    expect(one.pick(above.x, above.y).ref).toBe('a/two')
  })

  test('lets a pick through what it cuts away to what is behind', async () => {
    // One square over the other.
    const stack = () => testGlb([{ name: 'low', mesh: 0 }, { name: 'high', mesh: 1 }], [[square(10, 0)], [square(10, 10)]])
    const one = await scene([item('a')], stack)
    const at = one.screenPoint('a/two')!
    expect(one.pick(at.x, at.y).ref).toBe('a/two')
    one.setControls({ a: controls({ clip: AT_5 }) })
    expect(one.pick(at.x, at.y).ref).toBe('a/one')
  })

  test('goes with the item to its place', async () => {
    const one = await scene([item('a', { frame: { ...ORIGIN, position: [0, 0, 30] } })])
    one.setControls({ a: controls({ clip: AT_5 }) })
    expect(planesOf(roots[0])[0]).toEqual([[0, 0, -1, 35]])
    one.setItems([item('a', { frame: { ...ORIGIN, position: [0, 0, 50] } })])
    expect(planesOf(roots[0])[0]).toEqual([[0, 0, -1, 55]])
  })

  test('stays on a selected thing, drawn in the accent colour, and on what the selection leaves', async () => {
    const one = await scene([item('a')])
    one.setControls({ a: controls({ clip: AT_5 }) })
    one.select(['a/two'])
    expect(planesOf(roots[0])).toEqual([[[0, 0, -1, 5]], [[0, 0, -1, 5]]])
    one.setControls({})
    one.select([])
    expect(planesOf(roots[0])).toEqual([[], []])
  })

  test('is on the triangles of a range drawn over their mesh too', async () => {
    const ranged: RefMap = { format: 1, nodes: { low: 'one' }, ranges: [{ node: 'high', from: 0, to: 1, ref: 'two' }] }
    const one = await scene([item('a', { content: { glb: 'a', refs: ranged, version: '1' } })])
    one.setControls({ a: controls({ clip: AT_5 }) })
    one.select(['a/two'])
    expect(planesOf(roots[0])).toEqual([[[0, 0, -1, 5]], [[0, 0, -1, 5]], [[0, 0, -1, 5]]])
  })
})

describe('an offset', () => {
  test('draws the node moved, and a pick on it answers its ref and the point as built', async () => {
    const one = await scene([item('a', { frame: { position: [0, 0, 0], rotation: [0, 0, 90] } })])
    const before = one.screenPoint('a/one')!
    const asBuilt = one.pick(before.x, before.y)
    one.setControls({ a: controls({ offsets: { 'a/one': [10, 0, 0] } }) })
    const after = one.screenPoint('a/one')!
    // The item is turned a quarter turn: its X is the project's Y.
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(10)
    const picked = one.pick(after.x, after.y)
    expect(picked.ref).toBe('a/one')
    picked.point!.forEach((n, i) => expect(n).toBeCloseTo(asBuilt.point![i], 0))
    expect(one.inItemFrame('a', picked.point!)![0]).toBeCloseTo(-20, 0)
    one.setControls({})
    expect(one.screenPoint('a/one')!.x).toBeCloseTo(before.x)
    expect(one.screenPoint('a/one')!.y).toBeCloseTo(before.y)
  })

  test("is in the item's millimetres whatever space the file is in, and is not added to itself", async () => {
    const metres = () =>
      testGlb([{ name: 'low', mesh: 0, translation: gltfPoint([-20, 0, 0]) }], [[inGltfSpace(square(10, 0))]])
    const one = await scene([item('a', { content: { glb: 'a', refs, version: '1', space: 'gltf' } })], metres)
    const wanted = { a: controls({ offsets: { 'a/one': [0, 0, 7] } }) }
    one.setControls(wanted)
    one.setControls(wanted)
    one.select(['a/one'])
    const box = new THREE.Box3()
    roots[0].parent!.parent!.updateMatrixWorld(true)
    box.expandByObject(roots[0])
    expect(box.min.z).toBeCloseTo(7)
    expect(box.max.z).toBeCloseTo(7)
    expect(box.min.x).toBeCloseTo(-25)
    expect(clicked(one, 'a/one').point![2]).toBeCloseTo(0)
  })

  test('moves a node with all under it, and adds to the move of one under it', async () => {
    const nested = () => testGlb([{ name: 'low', mesh: 0, children: [1] }, { name: 'high', mesh: 1 }], [[square(10, 0, -20)], [square(10, 10, 20)]])
    const one = await scene([item('a')], nested)
    one.setControls({ a: controls({ offsets: { 'a/one': [0, 30, 0], 'a/two': [0, 0, 2] } }) })
    const picked = clicked(one, 'a/two')
    expect(picked.ref).toBe('a/two')
    expect(picked.point![1]).toBeCloseTo(0, 0)
    expect(picked.point![2]).toBeCloseTo(10, 0)
  })

  test('of a ref the map names no node by is ignored', async () => {
    const one = await scene([item('a')])
    const before = one.screenPoint('a')!
    one.setControls({ a: controls({ offsets: { a: [50, 0, 0], 'a/nothing': [50, 0, 0], 'a/low': [50, 0, 0] }, hidden: ['a', 'a/nothing'] }) })
    expect(one.screenPoint('a')).toEqual(before)
    expect(clicked(one, 'a/one').ref).toBe('a/one')
  })
})

describe('a hidden node', () => {
  test('is not drawn nor picked, with all under it, and comes back', async () => {
    const one = await scene([item('a')])
    const at = one.screenPoint('a/two')!
    one.setControls({ a: controls({ hidden: ['a/two'] }) })
    expect(one.draws('a/two')).toBe(false)
    expect(one.draws('a/one')).toBe(true)
    expect(one.pick(at.x, at.y).ref).toBeNull()
    expect(roots[0].children.map((child) => child.visible)).toEqual([true, false])
    one.setControls({ a: NO_CONTROLS as SceneControls })
    expect(one.draws('a/two')).toBe(true)
    expect(one.pick(at.x, at.y).ref).toBe('a/two')
  })

  test('hides what is under it from a pick, though that is not hidden itself', async () => {
    const nested = () => testGlb([{ name: 'low', mesh: 0, children: [1] }, { name: 'high', mesh: 1 }], [[square(10, 0, -20)], [square(10, 10, 20)]])
    const one = await scene([item('a')], nested)
    const at = one.screenPoint('a/two')!
    one.setControls({ a: controls({ hidden: ['a/one'] }) })
    expect(one.pick(at.x, at.y).ref).toBeNull()
  })
})

describe('what the controls leave alone', () => {
  test("is a layer's drawing and the marks: neither is cut, moved or hidden", async () => {
    const material = new THREE.MeshBasicMaterial()
    const mine = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), material)
    mine.position.set(0, 0, 20)
    const heard: LayerPointer[] = []
    const attach: Attach = (layer) => {
      layer.group.add(mine)
      layer.onPointer((e) => void heard.push(e))
      return () => {}
    }
    const one = await scene([item('a')])
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach }]]]))
    one.setMarks([{ id: '1', item: 'a', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: 'a/two', point: [20, 0, 10] } }])
    one.setControls({ a: controls({ clip: AT_5, offsets: { 'a/one': [0, 30, 0], 'a/two': [0, 30, 0] }, hidden: ['a/two'] }) })
    expect(material.clippingPlanes ?? null).toBeNull()
    expect(mine.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 0, 20])
    expect(mine.visible && mine.parent!.visible).toBe(true)
    expect(one.pins()).toEqual([{ id: '1', point: [20, 0, 10] }])
    // And a layer is told of the pointer as of one on what was never moved.
    const at = one.screenPoint('a/one')!
    one.pointer('down', at.x, at.y)
    expect(heard[0].ref).toBe('a/one')
    expect(heard[0].point![1]).toBeCloseTo(0, 0)
  })
})

describe('content that comes after', () => {
  test("a new build's takes the controls the item has", async () => {
    const one = await scene([item('a')])
    one.setControls({ a: controls({ clip: AT_5, hidden: ['a/two'] }) })
    one.setItems([item('a', { content: { glb: 'a#2', refs, version: '2' } })])
    await one.settled()
    expect(planesOf(roots[1])).toEqual([[[0, 0, -1, 5]], [[0, 0, -1, 5]]])
    expect(one.draws('a/two')).toBe(false)
  })

  test('and so does one read after the controls were set', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.setControls({ a: controls({ hidden: ['a/two'] }) })
    one.setItems([item('a')])
    await one.settled()
    expect(one.draws('a/two')).toBe(false)
  })

  test('the same file with another ref map moves what that map names, and puts the rest back', async () => {
    const one = await scene([item('a')])
    one.setControls({ a: controls({ hidden: ['a/two'] }) })
    one.setItems([item('a', { content: { glb: 'a', refs: { format: 1, nodes: { low: 'two', high: 'one' }, ranges: [] }, version: '1' } })])
    expect(roots[0].children.map((child) => child.visible)).toEqual([false, true])
  })
})

describe("the window's controls", () => {
  afterEach(() => sceneControls.reset())

  test('are none until they are set, by project and item, and a change keeps the fields it does not name', () => {
    expect(sceneControls.get('p1', 'a')).toEqual(NO_CONTROLS)
    sceneControls.set('p1', 'a', { hidden: ['a/two'] })
    sceneControls.set('p1', 'a', { clip: AT_5 })
    expect(sceneControls.get('p1', 'a')).toEqual(controls({ clip: AT_5, hidden: ['a/two'] }))
    expect(sceneControls.get('p2', 'a')).toEqual(NO_CONTROLS)
    expect(sceneControls.of('p1')).toEqual({ a: controls({ clip: AT_5, hidden: ['a/two'] }) })
    expect(sceneControls.of('p2')).toEqual({})
    sceneControls.set('p1', 'a', { clip: null, hidden: [] })
    expect(sceneControls.of('p1')).toEqual({})
  })

  test('tell who listens of each change, and not of one that changes nothing', () => {
    const heard = vi.fn()
    const off = sceneControls.subscribe(heard)
    sceneControls.set('p1', 'a', { hidden: ['a/two'] })
    sceneControls.set('p1', 'a', { hidden: ['a/two'] })
    sceneControls.set('p1', 'a', { clip: null })
    expect(heard.mock.calls).toEqual([['p1', 'a']])
    off()
    sceneControls.set('p1', 'a', { hidden: [] })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  test('hand out copies', () => {
    sceneControls.set('p1', 'a', { hidden: ['a/two'] })
    sceneControls.get('p1', 'a').hidden.push('a/one')
    sceneControls.of('p1').a.hidden.push('a/one')
    expect(sceneControls.get('p1', 'a').hidden).toEqual(['a/two'])
  })
})
