// The scene with no WebGL, as it is in a test: it draws nothing, and everything else of it works.

import { ORIGIN, type Vec3 } from '@molda/sdk'
import type { LayerPointer } from '@molda/sdk/ui'
import { BoxGeometry, Color, type Line, type LineBasicMaterial, LineSegments, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PerspectiveCamera, SphereGeometry, Vector3 } from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { faceTransforms } from './facing'
import { GLOW } from './glow'
import { INKS } from './ink'
import type { Attach } from './layers'
import { FAINT_OPACITY } from './edges'
import { contentMeshes, NODE, OVERLAY } from './picking'
import { FOV, Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
/** A slab, and a smaller one over it, off its middle. */
const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])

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

/** Where the middle of a ref is on the screen, and what a click there picks. */
const clicked = (one: Scene, ref: string) => {
  const at = one.screenPoint(ref)!
  return one.pick(at.x, at.y)
}

/** Looks straight down on the origin, and says where a point of the project then is on the screen. */
function onScreen(one: Scene, point: Vec3): { x: number; y: number } {
  one.setCamera({ position: [0, 0, 600], target: [0, 0, 0], fov: FOV })
  const { position, target, fov } = one.camera()
  const eye = new PerspectiveCamera(fov, 800 / 600)
  eye.up.set(0, 0, 1)
  eye.position.set(...position)
  eye.lookAt(...target)
  eye.updateMatrixWorld()
  const at = new Vector3(...point).project(eye)
  return { x: ((at.x + 1) / 2) * 800, y: ((1 - at.y) / 2) * 600 }
}

/** A layer with a ball it can be taken hold of by, at this place of each item's frame, or of one item's. */
function withHandle(heard: Array<[string, LayerPointer]>, handles: Map<string, Object3D>, place: Vec3, only?: string): Attach {
  return (layer, ctx) => {
    if (!only || ctx.item.id === only) {
      const handle = new Mesh(new SphereGeometry(3), new MeshBasicMaterial())
      handle.position.set(...place)
      layer.group.add(handle)
      layer.targets.add(handle)
      handles.set(ctx.item.id, handle)
    }
    layer.onPointer((e) => void heard.push([ctx.item.id, e]))
    return () => {}
  }
}

describe('an alternate of an item', () => {
  const legend = { label: 'Height', unit: 'mm', min: 0, max: 42, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }
  /** The note as an alternate is fed to a scene: another file, and no ref map. */
  const alternate = (name: string, over: Partial<NonNullable<SceneItem['content']>> = {}): SceneItem =>
    item('todo', [0, 0, 0], { content: { glb: name, refs: { format: 1, nodes: {}, ranges: [] }, version: '1', alternate: { name, label: name.toUpperCase() }, ...over } })

  /** A layer that says what it is attached to, and what it hears of the pointer. */
  function told() {
    const said: string[] = []
    const heard: LayerPointer[] = []
    const attach: Attach = (layer, ctx) => {
      said.push(`attach ${ctx.alternate}`)
      layer.onPointer((e) => void heard.push(e))
      return () => void said.push(`detach ${ctx.alternate}`)
    }
    return { said, heard, attach }
  }

  async function swapped(one: Scene, ...list: SceneItem[]): Promise<void> {
    one.setItems(list)
    await one.settled()
  }

  test('is drawn with nothing to pick, highlight, pin or list, and says so', async () => {
    const one = await scene(alternate('flat'))
    one.select(['todo', 'todo/title'])
    one.setOpacity({ 'todo/title': 0.5 })
    one.setMarks([{ id: '1', item: 'todo', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: null, point: [1, 2, 3] } }])
    expect(one.status().drawn).toEqual(['todo'])
    expect(one.alternates()).toEqual([{ item: 'todo', name: 'flat', label: 'FLAT' }])
    expect([one.highlighted(), one.pins(), one.parts(), one.faded()]).toEqual([[], [], [], {}])
    const { x, y } = onScreen(one, [0, 0, 0])
    expect(one.pick(x, y)).toEqual({ ref: null, item: null, point: null })
    // Nor is a ref of the item anywhere in it.
    expect([one.draws('todo'), one.draws('todo/title'), one.draws(null)]).toEqual([false, false, true])
  })

  test('turns the camera about what is drawn of it, though nothing of it is picked', async () => {
    const one = await scene(alternate('flat'))
    one.setCamera({ position: [180, -260, 200], target: [30, 30, 0], fov: FOV })
    // The middle of the title, on its face: what the press is over.
    const title: Vec3 = [0, 10, 4]
    const at = one.project(title)!
    expect(one.pick(at.x, at.y)).toEqual({ ref: null, item: null, point: null })
    one.beginTurn(at.x, at.y)
    one.turnTo(80, -30)
    const now = one.project(title)!
    expect(now.x).toBeCloseTo(at.x, 3)
    expect(now.y).toBeCloseTo(at.y, 3)
    // Not about the target, which would have moved the title in the view.
    expect(one.camera().target).not.toEqual([30, 30, 0])
  })

  test('the main content has all of them again, and what was selected and pinned is drawn as before', async () => {
    const one = await scene(item('todo'))
    one.select(['todo/title'])
    one.setMarks([{ id: '1', item: 'todo', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: null, point: [1, 2, 3] } }])
    await swapped(one, alternate('flat'))
    expect([one.highlighted(), one.pins()]).toEqual([[], []])
    await swapped(one, item('todo'))
    expect(one.alternates()).toEqual([])
    expect([one.highlighted(), one.pins().map((pin) => pin.id)]).toEqual([['todo/title'], ['1']])
  })

  test("attaches the item's layers again at each change to or from one, each told what is drawn", async () => {
    const one = await scene(item('todo'))
    const layer = told()
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: layer.attach }]]]))
    await swapped(one, alternate('flat'))
    await swapped(one, alternate('open'))
    // A new build of the same one is the same content to a layer.
    await swapped(one, alternate('open', { glb: 'open-2', version: '2' }))
    await swapped(one, item('todo'))
    await swapped(one, item('todo', [0, 0, 0], { content: { glb: 'todo-2', refs, version: '2' } }))
    expect(layer.said).toEqual(['attach null', 'detach null', 'attach flat', 'detach flat', 'attach open', 'detach open', 'attach null'])
  })

  test('a layer attached as one is drawn first is told it', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    const layer = told()
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: layer.attach }]]]))
    await swapped(one, alternate('flat'))
    expect(layer.said).toEqual(['attach flat'])
  })

  test("its layers hear the pointer over their targets alone", async () => {
    const one = await scene(alternate('flat'))
    const layer = told()
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: layer.attach }]]]))
    const { x, y } = onScreen(one, [0, 0, 0])
    one.pointer('down', x, y)
    one.pointer('up', x, y)
    one.pointer('move', x, y)
    expect(layer.heard).toEqual([])

    const heard: Array<[string, LayerPointer]> = []
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle(heard, new Map(), [0, 0, 20]) }]]]))
    const at = onScreen(one, [0, 0, 20])
    one.pointer('move', at.x, at.y)
    expect(heard.map(([, e]) => [e.type, e.ref, e.point, e.target !== null])).toEqual([['move', null, null, true]])
  })

  test('is cut by the clip, which hidden refs and offsets do nothing to, and has its legend', async () => {
    let read!: Object3D
    const one = new Scene(null, { project, load: async () => (read = await parseGlb(glb())) })
    made.push(one)
    await swapped(one, alternate('flat', { legend }))
    const nodes = (): Array<[boolean, number[], number]> => {
      const found: Array<[boolean, number[], number]> = []
      read.traverse((object) => {
        const { material } = object as Mesh
        if (material) found.push([object.visible, object.getWorldPosition(new Vector3()).toArray(), (material as MeshBasicMaterial).clippingPlanes?.length ?? 0])
      })
      return found
    }
    const built = nodes()
    one.setControls({ todo: { clip: { at: [0, 0, 1], normal: [0, 0, 1] }, offsets: { 'todo/title': [0, 0, 500] }, hidden: ['todo/title', 'todo/body'] } })
    expect(nodes()).toEqual(built.map(([visible, at]) => [visible, at, 1]))
    expect(one.legends()).toEqual({ shown: [{ id: 'todo', legend }], more: 0 })
  })
})

describe('the scene', () => {
  test('says why it cannot draw where there is no WebGL', async () => {
    const one = await scene()
    expect(one.problem).toContain('WebGL')
    expect(() => one.render()).not.toThrow()
  })

  test('draws each item, and lists the one whose content was refused', async () => {
    const one = await scene(item('todo'), item('box', [0, 0, 0], { content: null, problem: 'the .glb is not a glTF binary' }))
    expect(one.status()).toEqual({ drawn: ['todo'], problems: [{ id: 'box', problem: 'the .glb is not a glTF binary' }], loading: false })
  })

  test('is looked at with Z up and a field of view of 30, the whole of it framed once it is read', async () => {
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]))
    const camera = one.camera()
    expect(FOV).toBe(30)
    expect(camera.fov).toBe(30)
    expect(camera.target[0]).toBeCloseTo(30)
    expect(camera.position[2]).toBeGreaterThan(camera.target[2])
    for (const ref of ['todo', 'ideas', 'todo/title']) {
      const at = one.screenPoint(ref)!
      expect(at.x).toBeGreaterThan(0)
      expect(at.x).toBeLessThan(800)
      expect(at.y).toBeGreaterThan(0)
      expect(at.y).toBeLessThan(600)
    }
  })

  test('picks the ref under a point, with its item and the point in the project', async () => {
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]))
    const picked = clicked(one, 'ideas/title')
    expect(picked.ref).toBe('ideas/title')
    expect(picked.item).toBe('ideas')
    expect(picked.point![0]).toBeCloseTo(60, 0)
    expect(picked.point![2]).toBeCloseTo(4)
    expect(clicked(one, 'todo/title').ref).toBe('todo/title')
    expect(one.pick(1, 1)).toEqual({ ref: null, item: null, point: null })
  })

  test('has no ref for a part its map does not name, and still says which item it is', async () => {
    const one = await scene(item('todo', [0, 0, 0], { content: { glb: 'x', refs: { format: 1, nodes: { title: 'title' }, ranges: [] }, version: '1' } }))
    // The slab's own middle: the smaller one is off it.
    expect(clicked(one, 'todo')).toMatchObject({ ref: null, item: 'todo' })
  })

  test('draws the selected refs in the accent colour, and puts the rest back', async () => {
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]))
    expect(one.highlighted()).toEqual([])
    one.select(['todo/title', 'ideas', 'lid/x', 'todo/nothing'])
    expect(one.highlighted()).toEqual(['ideas/body', 'ideas/title', 'todo/title'])
    one.select(['todo/body'])
    expect(one.highlighted()).toEqual(['todo/body'])
    one.select([])
    expect(one.highlighted()).toEqual([])
  })

  test('draws the selection on what is read after it was set', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.select(['todo/title'])
    one.setItems([item('todo')])
    await one.settled()
    expect(one.highlighted()).toEqual(['todo/title'])
  })

  test('draws a range alone, over its mesh, and a click still picks through it', async () => {
    const ranged: RefMap = { format: 1, nodes: { body: 'body' }, ranges: [{ node: 'title', from: 0, to: 1, ref: 'J1' }] }
    const one = await scene(item('todo', [0, 0, 0], { content: { glb: 'x', refs: ranged, version: '1' } }))
    one.select(['todo/J1'])
    expect(one.highlighted()).toEqual(['todo/J1'])
    expect(clicked(one, 'todo/J1').ref).toBe('todo/J1')
  })

  test('frames a ref, keeping the way it is looked from, and the whole scene for null', async () => {
    const one = await scene(item('todo'), item('ideas', [200, 0, 0]))
    const whole = one.camera()
    const way = (c: typeof whole) => {
      const v = c.position.map((n, i) => n - c.target[i])
      return v.map((n) => n / Math.hypot(...v))
    }
    one.frame('ideas/title')
    const close = one.camera()
    expect(close.target[0]).toBeCloseTo(200)
    expect(close.target[1]).toBeCloseTo(10)
    expect(Math.hypot(...close.position.map((n, i) => n - close.target[i]))).toBeLessThan(Math.hypot(...whole.position.map((n, i) => n - whole.target[i])) / 4)
    way(close).forEach((n, i) => expect(n).toBeCloseTo(way(whole)[i]))
    one.frame(null)
    expect(one.camera().target[0]).toBeCloseTo(100)
    // A ref the map does not have is framed as its item; a ref of no item drawn moves nothing.
    one.frame('ideas/knows-only-the-toolkit')
    expect(one.camera().target[0]).toBeCloseTo(200)
    const before = one.camera()
    one.frame('lid')
    expect(one.camera()).toEqual(before)
  })

  test('a frame asked for before the content is read is made once it is', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.setItems([item('todo'), item('ideas', [200, 0, 0])])
    one.frame('ideas')
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(200)
  })

  test('a frame asked for before the scene is given its items is made once they are read', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.frame('ideas')
    one.setItems([item('todo'), item('ideas', [200, 0, 0])])
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(200)
  })

  test('a frame of an item a drawn scene is given only after it is made once that one is read', async () => {
    const one = await scene(item('todo'))
    const before = one.camera()
    one.frame('s1/title')
    expect(one.camera()).toEqual(before)
    one.setItems([item('todo'), item('s1', [200, 0, 0])])
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(200)
  })

  test('a frame of what turns out not to be drawn leaves a new scene framed whole', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.frame('gone')
    one.setItems([item('todo', [300, 0, 0]), item('ideas', [500, 0, 0])])
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(400)
  })

  test('keeps all that is drawn in view while the rest is still being read, and moves no more once all is', async () => {
    const waiting: Array<() => void> = []
    const one = new Scene(null, {
      project,
      load: (url) => (url === 'slow' ? new Promise((done) => waiting.push(() => void parseGlb(glb()).then(done))) : parseGlb(glb()))
    })
    made.push(one)
    one.setItems([item('todo', [300, 0, 0]), item('slow', [500, 0, 0])])
    await vi.waitFor(() => expect(one.status().drawn).toEqual(['todo']))
    expect(one.camera().target[0]).toBeCloseTo(300)
    waiting[0]()
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(400)
    one.setItems([item('todo', [300, 0, 0]), item('slow', [900, 0, 0])])
    expect(one.camera().target[0]).toBeCloseTo(400)
  })

  test('takes the camera it is given, and the first content does not move it from there', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    const set = { position: [0, -100, 50] as Vec3, target: [1, 2, 3] as Vec3, fov: 30 }
    one.setCamera(set)
    one.setItems([item('todo')])
    await one.settled()
    expect(one.camera()).toEqual(set)
  })

  test('an item moved is picked at its new place', async () => {
    const one = await scene(item('todo'))
    one.setItems([item('todo', [30, 0, 0])])
    expect(clicked(one, 'todo/title').point![0]).toBeCloseTo(30, 0)
  })

  test('attaches a layer once for each item it draws, and calls its answer when the item leaves or the scene goes', async () => {
    const log: string[] = []
    const attach: Attach = (_layer, ctx) => (log.push(`attach ${ctx.item.id}`), () => void log.push(`detach ${ctx.item.id}`))
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]), item('box', [0, 0, 0], { content: null, problem: 'no' }))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach }]]]))
    one.setItems([item('todo', [1, 0, 0]), item('ideas', [60, 0, 0])])
    expect(log).toEqual(['attach todo', 'attach ideas'])
    one.setItems([item('ideas', [60, 0, 0])])
    one.dispose()
    one.dispose()
    expect(log).toEqual(['attach todo', 'attach ideas', 'detach todo', 'detach ideas'])
  })

  test("tells a layer of the pointer with the ref under it and the point in the item's frame", async () => {
    const heard: LayerPointer[] = []
    const one = await scene(item('todo', [60, 0, 0]))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: (layer) => (layer.onPointer((e) => void heard.push(e)), () => {}) }]]]))
    const at = one.screenPoint('todo/title')!
    one.pointer('down', at.x, at.y)
    one.pointer('move', 1, 1)
    one.pointer('up', 1, 1)
    expect(heard.map((e) => [e.type, e.ref])).toEqual([['down', 'todo/title'], ['up', null]])
    expect(heard[0].point![0]).toBeCloseTo(0, 0)
    expect(heard[0].point![1]).toBeCloseTo(10, 0)
    expect(heard[0].point![2]).toBeCloseTo(4)
    expect(heard[1].point).toBeNull()
  })

  test('tells a layer once when the pointer goes from its item, to nothing, to another item or off the view', async () => {
    const heard: Array<[string, LayerPointer['type'], string | null]> = []
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: (layer, ctx) => (layer.onPointer((e) => void heard.push([ctx.item.id, e.type, e.ref])), () => {}) }]]]))
    const todo = one.screenPoint('todo/title')!
    const ideas = one.screenPoint('ideas/title')!
    const over = (at: { x: number; y: number }) => one.pointer('move', at.x, at.y)
    const left = { x: 1, y: 1 }

    over(left)
    expect(heard).toEqual([])
    over(todo)
    over(left)
    over(left)
    expect(heard.splice(0)).toEqual([['todo', 'move', 'todo/title'], ['todo', 'move', null]])
    over(todo)
    over(ideas)
    expect(heard.splice(0)).toEqual([['todo', 'move', 'todo/title'], ['todo', 'move', null], ['ideas', 'move', 'ideas/title']])
    one.pointerLeft()
    one.pointerLeft()
    expect(heard.splice(0)).toEqual([['ideas', 'move', null]])
  })

  test('a layer hears the pointer over a target of its own that sticks out past its item, with the ray', async () => {
    const heard: Array<[string, LayerPointer]> = []
    const handles = new Map<string, Object3D>()
    const one = await scene(item('todo'), item('ideas', [200, 0, 0]))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle(heard, handles, [60, 0, 0]) }]]]))
    const at = onScreen(one, [60, 0, 0])
    expect(one.pick(at.x, at.y).item).toBeNull()
    one.pointer('move', at.x, at.y)
    one.pointer('down', at.x, at.y)
    one.pointer('up', at.x, at.y)
    expect(heard.map(([id, e]) => [id, e.type, e.ref, e.point, e.target === handles.get('todo')])).toEqual([
      ['todo', 'move', null, null, true], ['todo', 'down', null, null, true], ['todo', 'up', null, null, true]
    ])
    // From the eye through the pointer, in the item's frame: it meets the handle.
    const { origin, direction } = heard.splice(0)[0]![1].ray
    expect(origin.map((n) => Math.round(n) + 0)).toEqual([0, 0, 600])
    const toGround = -origin[2] / direction[2]
    expect(origin[0] + direction[0] * toGround).toBeCloseTo(60, 4)
    expect(origin[1] + direction[1] * toGround).toBeCloseTo(0, 4)
    expect(Math.hypot(...direction)).toBeCloseTo(1, 9)
    // Off it, the layer is told once that the pointer went, with the line to where it is.
    const away = onScreen(one, [90, 40, 0])
    one.pointer('move', away.x, away.y)
    one.pointer('move', away.x, away.y)
    expect(heard.map(([id, e]) => [id, e.type, e.target, e.point])).toEqual([['todo', 'move', null, null]])
    expect(heard[0]![1].ray.direction[0]).toBeGreaterThan(direction[0])
  })

  test('a target over another item is that of its own item, whose layers hear the pointer', async () => {
    const heard: Array<[string, LayerPointer]> = []
    const handles = new Map<string, Object3D>()
    const one = await scene(item('todo'), item('ideas', [60, 0, 0]))
    // The handle of todo lies over the slab of ideas, and under it.
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle(heard, handles, [60, 0, -3], 'todo') }]]]))
    const at = onScreen(one, [60, 0, -3])
    expect(one.pick(at.x, at.y).item).toBe('ideas')
    one.pointer('move', at.x, at.y)
    expect(heard.map(([id, e]) => [id, e.ref, e.target === handles.get('todo')])).toEqual([['todo', null, true]])
  })

  test('a press by a button other than the first takes hold of no target', async () => {
    const heard: Array<[string, LayerPointer]> = []
    const one = await scene(item('todo'))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle(heard, new Map(), [60, 0, 0]) }]]]))
    const at = onScreen(one, [60, 0, 0])
    one.pointer('down', at.x, at.y, false)
    expect(heard).toEqual([])
    const on = onScreen(one, [0, 0, 0])
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle(heard, new Map(), [0, 0, 8]) }]]]))
    one.pointer('down', on.x, on.y, false)
    expect(heard.map(([, e]) => [e.type, e.target])).toEqual([['down', null]])
  })

  test('says whether the last press began on a target, captured or not: such a press is no click', async () => {
    const one = await scene(item('todo'))
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: withHandle([], new Map(), [60, 0, 0]) }]]]))
    const handle = onScreen(one, [60, 0, 0])
    const slab = onScreen(one, [-15, -15, 0])
    const press = (at: { x: number; y: number }, first = true): boolean => {
      one.pointer('down', at.x, at.y, first)
      return one.pressedTarget
    }
    expect(press(slab)).toBe(false)
    expect(press(handle)).toBe(true)
    expect(one.holding).toBe(false)
    // Still so as the button is let go, off the target too.
    one.pointer('move', slab.x, slab.y)
    one.pointer('up', slab.x, slab.y)
    expect(one.pressedTarget).toBe(true)
    expect(press(slab)).toBe(false)
    // A press by another button takes hold of no target.
    expect(press(handle, false)).toBe(false)
    expect(press(handle)).toBe(true)
    // With no layer to hear it, there is no handle there.
    one.setLayerKinds(new Map())
    expect(press(handle)).toBe(false)
  })

  /** Two notes, each with a handle off its slab; the layer of each takes hold of a press on its handle. */
  async function handled() {
    const heard: Array<[string, LayerPointer]> = []
    const handles = new Map<string, Object3D>()
    const one = await scene(item('todo'), item('ideas', [100, 0, 0]))
    const inner = withHandle(heard, handles, [40, 0, 0])
    const attach: Attach = (layer, ctx) => {
      const detach = inner(layer, ctx)
      layer.onPointer((e) => {
        if (e.type === 'down' && e.target) e.capture()
      })
      return detach
    }
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach }]]]))
    const told = () => heard.splice(0).map(([id, e]) => [id, e.type, e.ref, e.target !== null])
    return { one, heard, told, handles }
  }

  test('a captured press is heard by its layer alone, off its item and over another, until the up', async () => {
    const { one, heard, told } = await handled()
    const handle = onScreen(one, [40, 0, 0])
    const nothing = onScreen(one, [40, 60, 0])
    const other = onScreen(one, [100, -10, 0])
    const own = onScreen(one, [-15, -15, 0])
    one.pointer('down', handle.x, handle.y)
    expect(one.holding).toBe(true)
    one.pointer('move', nothing.x, nothing.y)
    one.pointerLeft()
    one.pointer('move', other.x, other.y)
    one.pointer('move', own.x, own.y)
    one.pointer('move', handle.x, handle.y)
    const off = heard[1]![1]
    expect(off).toMatchObject({ ref: null, point: null, target: null })
    expect(off.ray.direction[1]).toBeGreaterThan(0)
    expect(told()).toEqual([
      ['todo', 'down', null, true], ['todo', 'move', null, false], ['todo', 'move', null, false], ['todo', 'move', 'todo/body', false], ['todo', 'move', null, true]
    ])
    one.pointer('up', other.x, other.y)
    expect(told()).toEqual([['todo', 'up', null, false]])
    expect(one.holding).toBe(false)
    // As ever from here.
    one.pointer('move', other.x, other.y)
    expect(told()).toEqual([['todo', 'move', null, false], ['ideas', 'move', 'ideas/body', false]])
  })

  test('a cancelled capture ends the press: its layer hears cancel and no up, and the next press is as ever', async () => {
    const { one, told } = await handled()
    const handle = onScreen(one, [40, 0, 0])
    expect(one.cancelPointer()).toBe(false)
    one.pointer('down', handle.x, handle.y)
    told()
    expect(one.cancelPointer()).toBe(true)
    expect(one.holding).toBe(false)
    expect(told()).toEqual([['todo', 'cancel', null, false]])
    one.pointer('up', handle.x, handle.y)
    expect(told()).toEqual([])
    one.pointer('down', handle.x, handle.y)
    one.pointer('up', handle.x, handle.y)
    expect(told()).toEqual([['todo', 'down', null, true], ['todo', 'up', null, true]])
  })

  test('a new press while one is held, whose release was lost, cancels that one first', async () => {
    const { one, told } = await handled()
    const handle = onScreen(one, [40, 0, 0])
    one.pointer('down', handle.x, handle.y)
    told()
    one.pointer('down', handle.x, handle.y)
    expect(told()).toEqual([['todo', 'cancel', null, false], ['todo', 'down', null, true]])
    expect(one.holding).toBe(true)
  })

  test('an item that leaves while its layer holds the pointer ends the press', async () => {
    const { one, told } = await handled()
    const handle = onScreen(one, [40, 0, 0])
    one.pointer('down', handle.x, handle.y)
    told()
    one.setItems([item('ideas', [100, 0, 0])])
    expect(one.holding).toBe(false)
    expect(told()).toEqual([['todo', 'cancel', null, false]])
    one.pointer('up', handle.x, handle.y)
    expect(told()).toEqual([])
  })

  test("a layer's own objects are not picked, nor framed", async () => {
    const THREE = await import('three')
    const attach: Attach = (layer) => {
      layer.group.add(new THREE.Mesh(new THREE.SphereGeometry(500), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))
      return () => {}
    }
    const one = await scene(item('todo'))
    const before = one.camera()
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach }]]]))
    one.frame(null)
    expect(one.camera().target).toEqual(before.target)
    expect(clicked(one, 'todo/title').ref).toBe('todo/title')
  })

  test('says where each item it draws stands, and none that draws nothing', async () => {
    const one = await scene(item('todo'), item('ideas', [60, 5, 0]), item('box', [9, 9, 9], { content: null, problem: 'the .glb is not a glTF binary' }))
    expect(one.framesDrawn()).toEqual({ todo: [0, 0, 0], ideas: [60, 5, 0] })
    one.setItems([item('todo', [1, 2, 3])])
    await one.settled()
    expect(one.framesDrawn()).toEqual({ todo: [1, 2, 3] })
  })

  test('tells of the camera after it is set, each time, and no more once it is stopped or the scene is disposed', async () => {
    const one = await scene(item('todo'))
    const heard = vi.fn()
    const off = one.onCamera(heard)
    const set = { position: [0, -300, 100] as Vec3, target: [0, 0, 0] as Vec3, fov: FOV }
    one.setCamera(set)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenLastCalledWith(one.camera())
    one.setCamera({ ...set, position: [0, -400, 100] })
    expect(heard).toHaveBeenCalledTimes(2)
    off()
    one.setCamera(set)
    expect(heard).toHaveBeenCalledTimes(2)
    const again = vi.fn()
    one.onCamera(again)
    one.dispose()
    one.setCamera(set)
    expect(again).not.toHaveBeenCalled()
  })

  test('says how its camera turns what it looks at, as it stands before anything is drawn', async () => {
    const one = await scene(item('todo'))
    one.setCamera({ position: [0, -300, 0], target: [0, 0, 0], fov: FOV })
    const front = faceTransforms(one.viewMatrix())
    expect(front.front.towards).toBeGreaterThan(0.995)
    one.setCamera({ position: [300, 0, 0], target: [0, 0, 0], fov: FOV })
    expect(faceTransforms(one.viewMatrix()).right.towards).toBeGreaterThan(0.995)
  })

  test('gives a way to hear each drawing, which is none while there is no WebGL to draw with', async () => {
    const one = await scene(item('todo'))
    const drawn = vi.fn()
    const off = one.onRendered(drawn)
    one.render()
    expect(drawn).not.toHaveBeenCalled()
    expect(off).toBeTypeOf('function')
    off()
  })

  test('is said to be busy from a press to its release, and not after it is disposed', async () => {
    const one = await scene(item('todo'))
    const busy = vi.fn()
    one.onPointerBusy(busy)
    one.busy(true)
    one.busy(true)
    one.busy(false)
    expect(busy.mock.calls).toEqual([[true], [false]])
    one.busy(true)
    one.dispose()
    expect(busy.mock.calls).toEqual([[true], [false], [true], [false]])
  })
})

describe('a camera to keep', () => {
  test('is one once the scene was placed: by what it read, or by a camera put there', async () => {
    const empty = await scene()
    expect(empty.wasPlaced).toBe(false)
    const one = await scene(item('todo'))
    expect(one.wasPlaced).toBe(true)
    empty.setCamera({ position: [0, -100, 50], target: [0, 0, 0], fov: FOV })
    expect(empty.wasPlaced).toBe(true)
  })

  test('is not while a frame waits for what is read, of a scene nobody placed before', () => {
    const one = new Scene(null, { project, load: () => new Promise(() => {}) })
    made.push(one)
    one.setItems([item('todo')])
    void one.frame('todo/title')
    expect(one.wasPlaced).toBe(false)
  })

  test('is where the camera stands, with nothing on its way', async () => {
    const one = await scene(item('todo'))
    expect(one.cameraGoing()).toEqual(one.camera())
  })

  test('put back in another scene, then the projection in use: the same target and direction', async () => {
    const left = await scene(item('todo'))
    left.setCamera({ position: [100, -150, 120], target: [3, 4, 5], fov: FOV, zoom: 2 })
    const kept = left.cameraGoing()
    const back = await scene(item('todo'))
    back.setCamera(kept)
    back.setProjection('perspective')
    const now = back.camera()
    expect(back.projection).toBe('perspective')
    expect(now.zoom).toBeUndefined()
    expect(now.target).toEqual(kept.target)
    const way = (c: { position: Vec3; target: Vec3 }) => new Vector3(...c.position).sub(new Vector3(...c.target)).normalize().toArray()
    way(now).forEach((n, i) => expect(n).toBeCloseTo(way(kept)[i]!, 9))
    // As large as it was: an orthographic camera at zoom 2 is one in perspective half as far.
    const far = (c: { position: Vec3; target: Vec3 }) => new Vector3(...c.position).distanceTo(new Vector3(...c.target))
    expect(far(now)).toBeCloseTo(far(kept) / 2, 6)
  })
})

describe('a turn with the pointer', () => {
  /** Where a point of the project is in the view now. */
  const now = (one: Scene, point: Vec3) => one.project(point)!
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    expect(a.x).toBeCloseTo(b.x, 3)
    expect(a.y).toBeCloseTo(b.y, 3)
  }
  const length = (camera: { position: Vec3; target: Vec3 }) => new Vector3(...camera.position).distanceTo(new Vector3(...camera.target))
  const leaning = { position: [180, -260, 200] as Vec3, target: [0, 0, 0] as Vec3, fov: FOV }

  test('turns about what is under the pointer as the press began: it stays where it is in the view', async () => {
    const one = await scene(item('todo'))
    one.setCamera(leaning)
    const at = one.screenPoint('todo/title')!
    const { point } = one.pick(at.x, at.y)
    expect(one.beginTurn(at.x, at.y)).toBe(true)
    // Nothing moves until the pointer does.
    expect(one.camera()).toEqual(one.camera())
    expect(one.camera().position).toEqual(leaning.position)
    for (const [dx, dy] of [[60, 0], [0, -45], [-130, 70]] as const) {
      one.turnTo(dx, dy)
      near(now(one, point!), at)
      // The target turned with it: still in the middle of the view, as far from the eye.
      near(now(one, one.camera().target), { x: 400, y: 300 })
      expect(length(one.camera())).toBeCloseTo(length(leaning), 6)
    }
    expect(one.camera().target).not.toEqual(leaning.target)
  })

  test('one height of the view is a whole turn about Z, as the controls have it, and Z stays up', async () => {
    const one = await scene(item('todo'))
    one.setCamera(leaning)
    one.beginTurn(5, 5)
    one.turnTo(600, 0)
    const round = one.camera()
    for (let i = 0; i < 3; i++) expect(round.position[i]).toBeCloseTo(leaning.position[i]!, 6)
    // A drag down takes the eye up, as the controls do, and stops short of looking straight down; up, straight up.
    for (const [dy, above] of [[5000, true], [-5000, false]] as const) {
      one.turnTo(0, dy)
      const { position, target } = one.camera()
      expect(position[2] > target[2]).toBe(above)
      expect(Math.hypot(position[0] - target[0], position[1] - target[1])).toBeGreaterThan(1e-3)
    }
  })

  test('with nothing under the pointer, about the target', async () => {
    const one = await scene(item('todo'))
    one.setCamera(leaning)
    expect(one.pick(2, 2).item).toBeNull()
    one.beginTurn(2, 2)
    one.turnTo(90, 30)
    expect(one.camera().target).toEqual(leaning.target)
    expect(one.camera().position).not.toEqual(leaning.position)
  })

  test('about what is drawn moved, where it is drawn', async () => {
    const one = await scene(item('todo'))
    one.setControls({ todo: { clip: null, offsets: { 'todo/title': [0, 0, 60] }, hidden: [] } })
    one.setCamera(leaning)
    const drawnAt: Vec3 = [1, 9, 64]
    const at = now(one, drawnAt)
    expect(one.pick(at.x, at.y).ref).toBe('todo/title')
    one.beginTurn(at.x, at.y)
    one.turnTo(-70, 25)
    near(now(one, drawnAt), at)
  })

  test('in an orthographic camera too', async () => {
    const one = await scene(item('todo'))
    one.setCamera({ ...leaning, zoom: 2 })
    const at = one.screenPoint('todo/title')!
    const { point } = one.pick(at.x, at.y)
    one.beginTurn(at.x, at.y)
    one.turnTo(40, 40)
    near(now(one, point!), at)
    expect(one.camera().zoom).toBe(2)
  })

  test('is told once, as it ends, and not again', async () => {
    const one = await scene(item('todo'))
    one.setCamera(leaning)
    const heard = vi.fn()
    one.onCamera(heard)
    expect(one.endTurn()).toBe(false)
    one.turnTo(50, 0)
    expect(one.camera().position).toEqual(leaning.position)
    one.beginTurn(10, 10)
    one.turnTo(50, 0)
    expect(heard).not.toHaveBeenCalled()
    expect(one.endTurn()).toBe(true)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenLastCalledWith(one.camera())
    expect(one.endTurn()).toBe(false)
    one.turnTo(80, 0)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  test('a camera put elsewhere while a turn is under way ends it, with no jump back', async () => {
    for (const put of [
      (one: Scene) => one.setCamera({ ...leaning, position: [0, -400, 50] }),
      (one: Scene) => one.setView('top'),
      (one: Scene) => one.fit(),
      (one: Scene) => one.setProjection('ortho')
    ]) {
      const one = await scene(item('todo'))
      one.setCamera(leaning)
      one.beginTurn(10, 10)
      one.turnTo(30, 0)
      put(one)
      const there = one.camera()
      one.turnTo(200, 50)
      expect(one.camera()).toEqual(there)
      expect(one.endTurn()).toBe(false)
    }
  })

  test("a press a layer took hold of turns nothing", async () => {
    const heard: Array<[string, LayerPointer]> = []
    const handles = new Map<string, Object3D>()
    const one = await scene(item('todo'))
    const inner = withHandle(heard, handles, [40, 0, 0])
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: (layer, ctx) => {
      const detach = inner(layer, ctx)
      layer.onPointer((e) => void (e.type === 'down' && e.target && e.capture()))
      return detach
    } }]]]))
    const handle = onScreen(one, [40, 0, 0])
    const camera = one.camera()
    one.pointer('down', handle.x, handle.y)
    expect(one.holding).toBe(true)
    expect(one.beginTurn(handle.x, handle.y)).toBe(false)
    one.turnTo(100, 40)
    expect(one.camera()).toEqual(camera)
    expect(one.endTurn()).toBe(false)
  })
})

describe('how it draws', () => {
  /** A scene of these items, and what was read for each, as it was read. */
  async function drawn(...list: SceneItem[]) {
    const roots: Object3D[] = []
    const one = new Scene(null, {
      project,
      load: async () => {
        const root = await parseGlb(glb())
        roots.push(root)
        return root
      }
    })
    made.push(one)
    one.resize(800, 600)
    one.setItems(list)
    await one.settled()
    const read = roots.map((root) => contentMeshes(root).map((mesh) => mesh.material as MeshStandardMaterial))
    return { one, roots, read }
  }
  const linesUnder = (root: Object3D): LineSegments[] => {
    const found: LineSegments[] = []
    root.traverse((object) => {
      if ((object as LineSegments).isLineSegments && object.userData[OVERLAY]) found.push(object as LineSegments)
    })
    return found
  }
  const materials = (root: Object3D): MeshStandardMaterial[] => contentMeshes(root).map((mesh) => mesh.material as MeshStandardMaterial)
  const frameAt = (position: Vec3) => ({ ...ORIGIN, position })

  test('as before where nobody tells it: no lines, no floor, and the materials the file has', async () => {
    const { one, roots, read } = await drawn(item('todo'))
    one.setFloorItems([{ id: 'todo', frame: ORIGIN }])
    one.setOpacity({})
    await new Promise((done) => setTimeout(done, 40))
    expect(linesUnder(roots[0]!)).toEqual([])
    expect(one.floor()).toBeNull()
    expect(materials(roots[0]!)).toEqual(read[0])
    materials(roots[0]!).forEach((material, i) => expect(material).toBe(read[0]![i]))
  })

  test('with edges lays lines under each mesh, its surfaces a depth step back, and shaded takes them away', async () => {
    const { one, roots, read } = await drawn(item('todo'))
    one.setDisplay({ style: 'edges', floor: false })
    await vi.waitFor(() => expect(linesUnder(roots[0]!).length).toBe(2))
    // Two flat squares: each one's four sides, and not the line across it, where its two triangles lie flat.
    expect(linesUnder(roots[0]!).map((line) => line.geometry.getAttribute('position').count)).toEqual([8, 8])
    for (const material of materials(roots[0]!)) {
      expect([material.polygonOffset, material.polygonOffsetFactor, material.transparent, material.opacity]).toEqual([true, 1, false, 1])
    }
    expect(one.displayNote()).toBeNull()
    one.setDisplay({ style: 'shaded', floor: false })
    expect(linesUnder(roots[0]!)).toEqual([])
    materials(roots[0]!).forEach((material, i) => expect(material).toBe(read[0]![i]))
  })

  test("leaves the lines to a content that has its own", async () => {
    const { one, roots } = await drawn(item('todo'))
    roots[0]!.add(new LineSegments(new BoxGeometry(1, 1, 1)))
    one.setDisplay({ style: 'edges', floor: false })
    await new Promise((done) => setTimeout(done, 40))
    expect(linesUnder(roots[0]!)).toEqual([])
  })

  test("see-through draws all at 0.3 of itself and a part at 0.5 at 0.15, with the lines", async () => {
    const { one, roots } = await drawn(item('todo'))
    one.setOpacity({ 'todo/title': 0.5 })
    expect(one.faded()).toEqual({ 'todo/title': 0.5 })
    one.setDisplay({ style: 'see-through', floor: false })
    expect(one.faded()).toEqual({ 'todo/body': 0.3, 'todo/title': 0.15 })
    await vi.waitFor(() => expect(linesUnder(roots[0]!).length).toBe(2))
    one.setOpacity({})
    expect(one.faded()).toEqual({ 'todo/body': 0.3, 'todo/title': 0.3 })
  })

  test('wireframe draws the triangles alone, and what is selected over it in the accent', async () => {
    const { one, roots } = await drawn(item('todo'))
    one.setDisplay({ style: 'wireframe', floor: false })
    expect(materials(roots[0]!).map((material) => material.wireframe)).toEqual([true, true])
    one.select(['todo/title'])
    expect(one.highlighted()).toEqual(['todo/title'])
    const title = contentMeshes(roots[0]!).find((mesh) => mesh.userData[NODE] === 'title')!
    expect((title.material as MeshStandardMaterial).wireframe).toBe(true)
    expect((title.material as MeshStandardMaterial).color.getHexString()).toBe('f5c400')
    await new Promise((done) => setTimeout(done, 40))
    expect(linesUnder(roots[0]!)).toEqual([])
  })

  test('the highlight stays a step in front of the surface it lies on, under lines', async () => {
    const ranged: RefMap = { format: 1, nodes: { body: 'body' }, ranges: [{ node: 'title', from: 0, to: 1, ref: 'J1' }] }
    const { one, roots } = await drawn(item('todo', [0, 0, 0], { content: { glb: 'x', refs: ranged, version: '1' } }))
    one.setDisplay({ style: 'edges', floor: false })
    one.select(['todo/J1'])
    const overlay = contentMeshes(roots[0]!)
      .flatMap((mesh) => mesh.children)
      .find((child) => (child as Mesh).isMesh && child.userData[OVERLAY]) as Mesh
    const material = overlay.material as MeshStandardMaterial
    expect([material.polygonOffsetFactor, material.polygonOffsetUnits]).toEqual([0, 0])
  })

  test('the floor lies under the items as built at the frames given, and a cut, a hide or a move apart moves it not', async () => {
    const { one } = await drawn(item('todo'), item('ideas', [60, 0, -5]))
    const heard: unknown[] = []
    one.onFloor((floor) => heard.push(floor))
    one.setFloorItems([{ id: 'todo', frame: ORIGIN }, { id: 'ideas', frame: frameAt([60, 0, -5]) }])
    expect(one.floor()).toBeNull()
    expect(one.floorBox()).toEqual({ min: [-20, -20, -5], max: [80, 20, 4] })
    one.setDisplay({ style: 'edges', floor: true })
    const floor = one.floor()!
    expect(floor).toEqual({ z: -5, step: 5, half: 125, centre: [25, 0] })
    expect(heard.at(-1)).toEqual(floor)
    one.setControls({ todo: { clip: { at: [0, 0, 1], normal: [0, 0, 1] }, offsets: { 'todo/body': [0, 0, -500] }, hidden: ['todo/body', 'todo/title'] } })
    expect(one.floor()).toEqual(floor)
    // An item that is no longer fed keeps its box, as one that Only switched off.
    one.setItems([item('ideas', [60, 0, -5])])
    await one.settled()
    expect(one.floor()).toEqual(floor)
    one.setFloorItems([{ id: 'ideas', frame: frameAt([60, 0, -5]) }])
    expect(one.floor()).toMatchObject({ step: 2, centre: [60, 0] })
  })

  test("is never picked, framed or counted in the size of what is drawn, and is gone with no floor chosen", async () => {
    const { one } = await drawn(item('todo'))
    const camera = one.camera()
    one.setDisplay({ style: 'shaded', floor: true })
    one.setFloorItems([{ id: 'todo', frame: frameAt([0, 0, 0]) }])
    expect(one.floor()).not.toBeNull()
    await one.frame(null)
    expect(one.camera().target).toEqual(camera.target)
    // From under the floor's edge, looking up through it at nothing.
    one.setCamera({ position: [100, 100, -50], target: [100, 100, 50], fov: FOV })
    expect(one.pick(400, 300)).toEqual({ ref: null, item: null, point: null })
    one.setDisplay({ style: 'shaded', floor: false })
    expect(one.floor()).toBeNull()
  })

  test("a box given with the items is under the floor too, but not in the box it says of its own", async () => {
    const { one } = await drawn(item('todo'))
    one.setDisplay({ style: 'edges', floor: true })
    one.setFloorItems([{ id: 'todo', frame: ORIGIN }], { min: [-20, -20, -30], max: [380, 20, 0] })
    expect(one.floorBox()).toEqual({ min: [-20, -20, 0], max: [20, 20, 4] })
    expect(one.floor()).toMatchObject({ z: -30, step: 20 })
  })
})

describe('ghosts', () => {
  /** A scene of these items that counts the files it reads. */
  async function ghosted(...list: SceneItem[]) {
    let reads = 0
    const roots = new Map<string, Object3D>()
    const one = new Scene(null, {
      project,
      load: async (url) => {
        reads++
        const root = await parseGlb(glb())
        roots.set(url, root)
        return root
      }
    })
    made.push(one)
    one.resize(800, 600)
    one.setItems(list)
    await one.settled()
    return { one, roots, reads: () => reads }
  }
  const meshNamed = (root: Object3D, name: string): Mesh => contentMeshes(root).find((mesh) => mesh.userData[NODE] === name)!
  const faintLines = (mesh: Mesh): number[] =>
    mesh.children.flatMap((child) => ((child as LineSegments).isLineSegments ? [((child as LineSegments).material as MeshBasicMaterial).opacity] : []))
  /** Looks straight down, and says what a click at a point of the project picks. */
  const pickedAt = (one: Scene, point: Vec3) => {
    const at = onScreen(one, point)
    return one.pick(at.x, at.y)
  }

  test('of parts are drawn faint, in grey, with faint lines, and are never picked, framed or highlighted', async () => {
    const { one, roots } = await ghosted(item('todo'))
    one.setDisplay({ style: 'shaded', floor: false })
    one.setControls({ todo: { clip: null, offsets: {}, hidden: ['todo/title'] } })
    one.setGhosts({ todo: ['todo/title'] })
    const title = meshNamed(roots.get('todo')!, 'title')
    expect(title.visible).toBe(true)
    const material = title.material as MeshStandardMaterial
    expect([material.transparent, material.opacity, material.depthWrite]).toEqual([true, 0.1, false])
    expect(material.color.getHexString()).toBe('515b61')
    await vi.waitFor(() => expect(faintLines(title)).toEqual([0.16]))
    // The shaded style has no lines of its own.
    expect(faintLines(meshNamed(roots.get('todo')!, 'body'))).toEqual([])
    // A click through the title, which is over the slab, takes the slab.
    expect(pickedAt(one, [0, 10, 4]).ref).toBe('todo/body')
    expect(one.draws('todo/title')).toBe(false)
    one.select(['todo/title'])
    expect(one.highlighted()).toEqual([])
    expect(one.faded()).toEqual({})
  })

  test('of parts are only those named: what was hidden before stays away, and going back draws all as before', async () => {
    const { one, roots } = await ghosted(item('todo'))
    const material = meshNamed(roots.get('todo')!, 'body').material
    one.setControls({ todo: { clip: null, offsets: {}, hidden: ['todo/title', 'todo/body'] } })
    one.setGhosts({ todo: ['todo/body'] })
    expect(meshNamed(roots.get('todo')!, 'title').visible).toBe(false)
    expect(meshNamed(roots.get('todo')!, 'body').visible).toBe(true)
    expect(one.draws(null)).toBe(false)
    one.setControls({})
    one.setGhosts({})
    expect(meshNamed(roots.get('todo')!, 'title').visible).toBe(true)
    expect(meshNamed(roots.get('todo')!, 'body').material).toBe(material)
    expect(one.draws('todo/body')).toBe(true)
  })

  test('of an item have no layers, pins, legend, parts or place in the status, cover nothing, and are not framed', async () => {
    const legend = { label: 'Height', unit: 'mm', min: 0, max: 1, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }
    const ghost = (on: boolean) =>
      item('ideas', [60, 0, 0], { content: { glb: 'ideas', refs, version: '1', legend, covers: true }, placedWith: 'todo', ...(on ? { ghost: true as const } : {}) })
    const { one, reads } = await ghosted(item('todo'), ghost(true))
    const log: string[] = []
    one.setLayerKinds(new Map([['note', [{ toolkit: 'example', attach: (_layer, ctx) => (log.push(`attach ${ctx.item.id}`), () => void log.push(`detach ${ctx.item.id}`)) }]]]))
    one.setMarks([{ id: 'M1', item: 'ideas', note: '', status: 'open', anchor: { in: 'scene', ref: 'ideas/title', point: [0, 0, 4] } } as never])
    expect(log).toEqual(['attach todo'])
    expect(one.status()).toEqual({ drawn: ['todo'], problems: [], loading: false })
    expect([one.pins(), one.legends().shown, one.covered(), Object.keys(one.framesDrawn())]).toEqual([[], [], [], ['todo']])
    expect(new Set(one.parts().map((part) => part.item))).toEqual(new Set(['todo']))
    expect(pickedAt(one, [60, 0, 0]).item).toBeNull()
    await one.frame(null)
    expect(one.camera().target[0]).toBeCloseTo(0)

    // No longer a ghost: it is drawn as any item, and its file is not read again.
    one.setItems([item('todo'), ghost(false)])
    await one.settled()
    expect(log).toEqual(['attach todo', 'attach ideas'])
    expect(one.status().drawn).toEqual(['todo', 'ideas'])
    expect(one.pins().length).toBe(1)
    expect(one.covered()).toEqual(['todo'])
    expect(reads()).toBe(2)
    // And a ghost again: its layer goes, and still nothing is read.
    one.setItems([item('todo'), ghost(true)])
    await one.settled()
    expect(log).toEqual(['attach todo', 'attach ideas', 'detach ideas'])
    expect(reads()).toBe(2)
  })

  test('of an item are drawn faint in grey in every style', async () => {
    const { one, roots } = await ghosted(item('todo'), item('ideas', [60, 0, 0], { ghost: true }))
    for (const style of ['edges', 'shaded', 'see-through', 'wireframe'] as const) {
      one.setDisplay({ style, floor: false })
      for (const mesh of contentMeshes(roots.get('ideas')!)) {
        const material = mesh.material as MeshStandardMaterial
        expect([material.opacity, material.wireframe, material.color.getHexString()]).toEqual([0.1, false, '515b61'])
      }
    }
  })
})

describe('pointing', () => {
  const ranged: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [{ node: 'title', from: 0, to: 1, ref: 'J1' }] }
  async function pointedScene(...list: SceneItem[]) {
    let read!: Object3D
    const one = new Scene(null, { project, load: async () => (read = await parseGlb(glb())) })
    made.push(one)
    one.resize(800, 600)
    one.setItems(list.length ? list : [item('todo', [0, 0, 0], { content: { glb: 'x', refs: ranged, version: '1' } })])
    await one.settled()
    one.setPointing(true)
    const told: Array<string | null> = []
    one.onPoint((ref) => told.push(ref))
    return { one, root: () => read, told }
  }
  const glows = (root: Object3D): number => {
    let count = 0
    root.traverse((object) => void (object.userData[OVERLAY] && (object as Mesh).isMesh && ((object as Mesh).material as MeshBasicMaterial).opacity === GLOW && count++))
    return count
  }

  test("over a face points at its part, the tree's row, and lights it; off it, at nothing", async () => {
    const { one, root, told } = await pointedScene()
    const at = onScreen(one, [0, 10, 4])
    one.pointAt(at.x, at.y)
    expect(told).toEqual(['todo/title'])
    expect(glows(root())).toBe(1)
    one.pointAt(at.x, at.y)
    expect(told).toEqual(['todo/title'])
    const off = onScreen(one, [300, 300, 0])
    one.pointAt(off.x, off.y)
    expect(told).toEqual(['todo/title', null])
    expect(glows(root())).toBe(0)
    one.pointAt(at.x, at.y)
    one.pointOff()
    expect(told).toEqual(['todo/title', null, 'todo/title', null])
  })

  test('100 times makes no new highlight, and changes no material', async () => {
    const { one, root } = await pointedScene()
    one.select(['todo/body'])
    const materials = contentMeshes(root()).map((mesh) => mesh.material)
    const title = onScreen(one, [0, 10, 4])
    const body = onScreen(one, [-15, -15, 0])
    for (let i = 0; i < 100; i++) one.pointAt(...(i % 2 ? [title.x, title.y] : [body.x, body.y]) as [number, number])
    expect(contentMeshes(root()).map((mesh) => mesh.material)).toEqual(materials)
    expect(one.highlighted()).toEqual(['todo/body'])
  })

  test('lights no part that is selected, and from the list lights what it is told, or nothing', async () => {
    const { one, root, told } = await pointedScene()
    one.select(['todo/body'])
    const body = onScreen(one, [-15, -15, 0])
    one.pointAt(body.x, body.y)
    expect(told).toEqual(['todo/body'])
    expect(glows(root())).toBe(0)
    one.point('todo/title')
    expect(glows(root())).toBe(1)
    one.point('todo')
    expect(glows(root())).toBe(1)
    one.point(null)
    expect(glows(root())).toBe(0)
    expect(told).toEqual(['todo/body'])
  })

  test('is none with a button down, while it is turned off, on a ghost or an alternate', async () => {
    const { one, told } = await pointedScene(item('todo'), item('ideas', [60, 0, 0], { ghost: true }))
    const title = onScreen(one, [0, 10, 4])
    one.busy(true)
    one.pointAt(title.x, title.y)
    one.busy(false)
    one.setPointing(false)
    one.pointAt(title.x, title.y)
    one.setPointing(true)
    const ghost = onScreen(one, [60, 0, 0])
    one.pointAt(ghost.x, ghost.y)
    expect(told).toEqual([])
    one.pointAt(title.x, title.y)
    expect(told).toEqual(['todo/title'])
    // Turned off while something is lit: it goes.
    one.setPointing(false)
    expect(told).toEqual(['todo/title', null])
  })
})

describe('after the review', () => {
  async function read(...list: SceneItem[]) {
    const roots: Object3D[] = []
    const one = new Scene(null, {
      project,
      load: async () => {
        const root = await parseGlb(glb())
        roots.push(root)
        return root
      }
    })
    made.push(one)
    one.resize(800, 600)
    one.setItems(list)
    await one.settled()
    return { one, roots }
  }
  const meshNamed = (root: Object3D, name: string): Mesh => contentMeshes(root).find((mesh) => mesh.userData[NODE] === name)!
  const inkOf = (mesh: Mesh): string | undefined =>
    mesh.children.flatMap((child) => ((child as LineSegments).isLineSegments ? [((child as LineSegments).material as MeshBasicMaterial).color.getHexString()] : []))[0]
  const hex = (colour: string) => colour.slice(1).toLowerCase()

  test("in Edges, a part's lines are dark on a light part and light on a dark one; the highlight changes nothing of it", async () => {
    const { one, roots } = await read(item('todo'))
    const [body, title] = [meshNamed(roots[0]!, 'body'), meshNamed(roots[0]!, 'title')]
    // The file's two meshes share one material: each is given its own.
    body.material = new MeshStandardMaterial({ color: '#000000' })
    title.material = new MeshStandardMaterial({ color: '#ffffff' })
    one.setDisplay({ style: 'edges', floor: false })
    await vi.waitFor(() => expect([inkOf(body), inkOf(title)]).toEqual([hex(INKS.onDark), hex(INKS.onLight)]))
    one.select(['todo/body', 'todo/title'])
    expect([inkOf(body), inkOf(title)]).toEqual([hex(INKS.onDark), hex(INKS.onLight)])
    one.select([])
    // See-through has the ground behind it: the theme's ink, whatever the part.
    one.setDisplay({ style: 'see-through', floor: false })
    expect([inkOf(body), inkOf(title)]).toEqual([hex(INKS.onLight), hex(INKS.onLight)])
    // A ghost's too.
    one.setDisplay({ style: 'edges', floor: false })
    one.setGhosts({ todo: ['todo/body'] })
    expect([inkOf(body), inkOf(title)]).toEqual([hex(INKS.onLight), hex(INKS.onLight)])
  })

  test('the far plane takes in a floor turned on, with no move of the camera', async () => {
    const { one } = await read(item('todo'))
    one.setFloorItems([{ id: 'todo', frame: ORIGIN }])
    const far = () => (one as unknown as { eye: PerspectiveCamera }).eye.far
    const before = far()
    one.setFloorItems([{ id: 'todo', frame: { ...ORIGIN, position: [5000, 0, 0] } }])
    one.setDisplay({ style: 'edges', floor: true })
    expect(far()).toBeGreaterThan(before + 5000)
  })

  test("a change of theme draws the ghosts in the new theme's grey", async () => {
    const { one, roots } = await read(item('todo'))
    one.setGhosts({ todo: ['todo/body'] })
    const body = meshNamed(roots[0]!, 'body')
    expect((body.material as MeshStandardMaterial).color.getHexString()).toBe(new Color('#515B61').getHexString())
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => (name === '--muted' ? '#98A2A8' : '') }))
    try {
      one.themeChanged()
      expect((body.material as MeshStandardMaterial).color.getHexString()).toBe(new Color('#98A2A8').getHexString())
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('pointing works out no ghosts: it uses those of the last drawing', async () => {
    const { one } = await read(item('todo'), item('ideas', [60, 0, 0], { ghost: true }))
    one.setGhosts({ todo: ['todo/title'] })
    const worked = vi.spyOn(one as unknown as { ghostMeshes(): Set<Mesh> }, 'ghostMeshes')
    const at = onScreen(one, [-15, -15, 0])
    for (let i = 0; i < 100; i++) one.pointAt(at.x + (i % 7), at.y)
    one.faded()
    expect(worked).not.toHaveBeenCalled()
  })
})

describe('the wireframe style', () => {
  test("draws each part unlit, half way to the theme's ink, again at a change of theme, and as read after it", async () => {
    const roots: Object3D[] = []
    const one = new Scene(null, { project, load: async () => (roots.push(await parseGlb(glb())), roots.at(-1)!) })
    made.push(one)
    one.resize(800, 600)
    one.setItems([item('todo')])
    await one.settled()
    const read = contentMeshes(roots[0]!).map((mesh) => mesh.material)
    const own = (read[0] as MeshStandardMaterial).color.clone()
    one.setDisplay({ style: 'wireframe', floor: false })
    const drawn = () => contentMeshes(roots[0]!).map((mesh) => mesh.material as MeshBasicMaterial)
    expect(drawn().every((material) => material instanceof MeshBasicMaterial && material.wireframe)).toBe(true)
    expect(drawn()[0]!.color.getHexString()).toBe(own.clone().lerp(new Color(INKS.onLight), 0.5).getHexString())
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => (name === '--ink' ? INKS.onDark : '') }))
    try {
      one.themeChanged()
      expect(drawn()[0]!.color.getHexString()).toBe(own.clone().lerp(new Color(INKS.onDark), 0.5).getHexString())
    } finally {
      vi.unstubAllGlobals()
    }
    one.setDisplay({ style: 'shaded', floor: false })
    expect(contentMeshes(roots[0]!).map((mesh) => mesh.material)).toEqual(read)
  })
})

describe('after the review of the release', () => {
  /** body: a square, and lines beside it as a second primitive; title: a square, with rim under it, a node of lines alone. */
  const linedRefs: RefMap = { format: 1, nodes: { body: 'body', title: 'title', rim: 'rim' }, ranges: [] }
  const zigzag = (z: number): Array<[number[], number[], number[]]> => [
    [[-20, -20, z], [20, -20, z], [20, 20, z]],
    [[-20, 20, z], [-20, -20, z], [20, 20, z]]
  ]
  const linedGlb = () =>
    testGlb(
      [{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1, children: [2] }, { name: 'rim', mesh: 2 }],
      [[square(40, 0), zigzag(0)], [square(10, 4, 0, 10)], [zigzag(5)]],
      undefined,
      undefined,
      [[undefined, 1], [], [1]]
    )
  const lined = (id: string, at: Vec3 = [0, 0, 0], over: Partial<SceneItem> = {}) => item(id, at, { content: { glb: id, refs: linedRefs, version: '1' }, ...over })

  async function linedScene(...list: SceneItem[]) {
    const roots = new Map<string, Object3D>()
    const one = new Scene(null, { project, load: async (url) => (roots.set(url, await parseGlb(linedGlb())), roots.get(url)!) })
    made.push(one)
    one.resize(800, 600)
    one.setItems(list)
    await one.settled()
    return { one, roots }
  }
  /** The content's own lines, by the node each is nearest under. */
  const linesOf = (root: Object3D): Map<string, Line> => {
    const found = new Map<string, Line>()
    root.traverse((object) => {
      if (!(object as Line).isLine || object.userData[OVERLAY]) return
      let at: Object3D | null = object
      while (at && at.userData[NODE] === undefined) at = at.parent
      found.set(at!.userData[NODE] as string, object as Line)
    })
    return found
  }
  const looks = (line: Line) => {
    const material = line.material as LineBasicMaterial
    return { opacity: material.opacity, colour: material.color.getHexString() }
  }
  const MUTED = new Color('#515B61').getHexString()

  test('a ghost item draws its own lines faint, in the ghosts\' grey, in a copy, and as read again after', async () => {
    const { one, roots } = await linedScene(lined('todo'), lined('ideas', [60, 0, 0], { ghost: true }))
    const lines = linesOf(roots.get('ideas')!)
    expect([...lines.keys()].sort()).toEqual(['body', 'rim'])
    const read = linesOf(roots.get('todo')!).get('body')!.material as Material
    for (const line of lines.values()) expect(looks(line)).toEqual({ opacity: FAINT_OPACITY, colour: MUTED })
    expect(looks(linesOf(roots.get('todo')!).get('body')!).opacity).toBe(1)
    expect(linesOf(roots.get('todo')!).get('body')!.material).toBe(read)
    one.setItems([lined('todo'), lined('ideas', [60, 0, 0])])
    await one.settled()
    for (const line of linesOf(roots.get('ideas')!).values()) expect(looks(line).opacity).toBe(1)
  })

  test("a ghost part draws faint the lines under its node: a sibling primitive's and a node's of lines alone, and no other", async () => {
    const { one, roots } = await linedScene(lined('todo'))
    const lines = linesOf(roots.get('todo')!)
    const [body, rim] = [lines.get('body')!, lines.get('rim')!]
    const read = [body.material, rim.material]
    one.setControls({ todo: { clip: null, offsets: {}, hidden: ['todo/body'] } })
    one.setGhosts({ todo: ['todo/body'] })
    expect([looks(body).opacity, looks(rim).opacity]).toEqual([FAINT_OPACITY, 1])
    one.setControls({ todo: { clip: null, offsets: {}, hidden: ['todo/title'] } })
    one.setGhosts({ todo: ['todo/title'] })
    expect([looks(body).opacity, looks(rim).opacity]).toEqual([1, FAINT_OPACITY])
    expect(body.material).toBe(read[0])
    one.setGhosts({})
    expect([body.material, rim.material]).toEqual(read)
  })

  test('a ghost\'s lines are cut, and take the new theme\'s grey', async () => {
    const { one, roots } = await linedScene(lined('todo'))
    one.setControls({ todo: { clip: { at: [0, 0, 1], normal: [0, 0, 1] }, offsets: {}, hidden: ['todo/body'] } })
    one.setGhosts({ todo: ['todo/body'] })
    const body = linesOf(roots.get('todo')!).get('body')!
    expect((body.material as Material).clippingPlanes?.length).toBe(1)
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => (name === '--muted' ? '#98A2A8' : '') }))
    try {
      one.themeChanged()
      expect(looks(body).colour).toBe(new Color('#98A2A8').getHexString())
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('a scene nobody told lights nothing under the pointer', async () => {
    const one = await scene(item('todo'))
    const told: Array<string | null> = []
    one.onPoint((ref) => told.push(ref))
    const at = onScreen(one, [0, 10, 4])
    one.pointAt(at.x, at.y)
    expect(told).toEqual([])
  })

  test('the glow stays through a drawing that changes nothing of it, and a whole item has one material for it', async () => {
    let read!: Object3D
    const one = new Scene(null, { project, load: async () => (read = await parseGlb(glb())) })
    made.push(one)
    one.resize(800, 600)
    one.setItems([item('todo')])
    await one.settled()
    one.setPointing(true)
    const glowsOf = () => {
      const found: Mesh[] = []
      read.traverse((object) => void ((object as Mesh).isMesh && object.userData[OVERLAY] && ((object as Mesh).material as MeshBasicMaterial).opacity === GLOW && found.push(object as Mesh)))
      return found
    }
    one.point('todo/title')
    const [first] = glowsOf()
    for (let i = 1; i <= 20; i++) one.setOpacity({ 'todo/body': 1 - i / 40 })
    expect(glowsOf()).toEqual([first])
    expect(glowsOf()[0]!.material).toBe(first!.material)
    one.point('todo')
    expect(glowsOf().length).toBe(2)
    expect(new Set(glowsOf().map((mesh) => mesh.material)).size).toBe(1)
  })

  test('the far plane takes in a ghost item, which Fit does not frame', async () => {
    const one = await scene(item('todo'), item('ideas', [5000, 0, 0], { ghost: true }))
    one.setDisplay({ style: 'edges', floor: false })
    const eye = () => (one as unknown as { eye: PerspectiveCamera }).eye
    await one.frame(null)
    expect(Math.abs(one.cameraGoing().target[0]!)).toBeLessThan(100)
    expect(eye().far).toBeGreaterThan(10_000)
  })
})
