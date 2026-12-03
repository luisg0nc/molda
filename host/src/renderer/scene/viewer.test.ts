// What the person asks of a scene from its controls and keys: the standard views, the projection, Fit and framing what
// is double-clicked. With no WebGL, as in `Scene.test.ts`.

import { ORIGIN, type Vec3 } from '@molda/sdk'
import * as three from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { type CameraState, Scene, type StandardView } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
/** A slab, and a smaller one over it, off its middle. */
const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])
const item = (id: string, at: Vec3 = [0, 0, 0]): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: { ...ORIGIN, position: at }, content: { glb: id, refs, version: '1' }
})

const made: Scene[] = []
const unread = (): Scene => {
  const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
  made.push(one)
  one.resize(800, 600)
  return one
}
async function scene(...list: SceneItem[]): Promise<Scene> {
  const one = unread()
  one.setItems(list)
  await one.settled()
  return one
}
const two = () => scene(item('todo'), item('ideas', [200, 0, 0]))
afterEach(() => {
  for (const one of made.splice(0)) one.dispose()
})

const offset = (c: CameraState): number[] => c.position.map((n, i) => n - c.target[i]!)
const distance = (c: CameraState): number => Math.hypot(...offset(c))
/** The way from what is looked at to the camera. */
const way = (c: CameraState): number[] => offset(c).map((n) => n / distance(c))
const near = (got: number[], wanted: number[], by = 4): void => wanted.forEach((n, i) => expect(got[i]).toBeCloseTo(n, by))
const inView = (one: Scene, ref: string): void => {
  const at = one.screenPoint(ref)!
  expect(at.x).toBeGreaterThan(0)
  expect(at.x).toBeLessThan(800)
  expect(at.y).toBeGreaterThan(0)
  expect(at.y).toBeLessThan(600)
}

describe('the standard views', () => {
  const third = 1 / Math.sqrt(3)
  const WAYS: Array<[StandardView, Vec3]> = [
    ['top', [0, 0, 1]], ['bottom', [0, 0, -1]], ['front', [0, -1, 0]], ['back', [0, 1, 0]], ['right', [1, 0, 0]], ['left', [-1, 0, 0]], ['iso', [third, -third, third]]
  ]

  test.each(WAYS)('%s looks from its side, Z up, at the whole of what is drawn', async (name, from) => {
    const one = await two()
    one.frame('ideas')
    one.setView(name)
    near(way(one.camera()), from)
    expect(one.camera().target[0]).toBeCloseTo(100)
    inView(one, 'todo')
    inView(one, 'ideas')
  })

  test('from the top, Y is up the screen, and from the bottom too it is a view the right way round', async () => {
    const one = await scene(item('todo'))
    one.setView('top')
    expect(one.screenPoint('todo/title')!.y).toBeLessThan(one.screenPoint('todo/body')!.y)
    one.setView('front')
    // From the front, what is higher is higher on the screen.
    expect(one.screenPoint('todo/title')!.y).toBeLessThan(one.screenPoint('todo/body')!.y)
  })

  test('one asked for before the content is read is taken once it is', async () => {
    const one = unread()
    one.setItems([item('todo')])
    one.setView('right')
    await one.settled()
    near(way(one.camera()), [1, 0, 0])
  })
})

describe('the projection', () => {
  test('is perspective until it is made orthographic, which keeps the size of what is looked at, and back', async () => {
    const one = await two()
    one.setView('top')
    const heard = vi.fn()
    one.onProjection(heard)
    expect(one.projection).toBe('perspective')
    const before = { camera: one.camera(), at: one.screenPoint('todo/body')! }
    expect(before.camera).not.toHaveProperty('zoom')

    one.setProjection('ortho')
    expect(one.projection).toBe('ortho')
    expect(one.camera().zoom).toBe(1)
    // The slab lies 2 mm under the height looked at, so it stands all but where it stood.
    expect(Math.abs(one.screenPoint('todo/body')!.x - before.at.x)).toBeLessThan(2)
    expect(Math.abs(one.screenPoint('todo/body')!.y - before.at.y)).toBeLessThan(2)

    one.setProjection('perspective')
    // From straight above the camera is leant by a hair each time it is put there.
    near(one.camera().position, before.camera.position, 1)
    expect(one.camera()).not.toHaveProperty('zoom')
    expect(heard.mock.calls).toEqual([['ortho'], ['perspective']])
  })

  test('orthographic draws what is far as large as what is near, and a click still picks', async () => {
    const one = await scene(item('todo'), item('high', [0, 0, 60]))
    one.setView('top')
    const apart = () => Math.hypot(one.screenPoint('todo/title')!.x - one.screenPoint('high/title')!.x, one.screenPoint('todo/title')!.y - one.screenPoint('high/title')!.y)
    expect(apart()).toBeGreaterThan(1)
    one.setProjection('ortho')
    expect(apart()).toBeLessThan(0.1)
    const at = one.screenPoint('high/title')!
    expect(one.pick(at.x, at.y)).toMatchObject({ ref: 'high/title' })
    expect(one.pick(1, 1)).toEqual({ ref: null, item: null, point: null })
  })

  test('zoomed in orthographic, perspective comes as much closer', async () => {
    const one = await scene(item('todo'))
    one.setProjection('ortho')
    const flat = one.camera()
    one.setCamera({ ...flat, zoom: 2 })
    one.setProjection('perspective')
    expect(distance(one.camera())).toBeCloseTo(distance(flat) / 2)
  })

  test('is not lost by a view, a frame or a Fit, each of which fits at no zoom', async () => {
    const one = await two()
    one.setProjection('ortho')
    one.setCamera({ ...one.camera(), zoom: 7 })
    for (const go of [() => one.setView('front'), () => one.frame('ideas'), () => one.fit()]) {
      go()
      expect(one.projection).toBe('ortho')
      expect(one.camera().zoom).toBe(1)
      inView(one, 'ideas')
    }
  })

  test('comes back with a camera that is put back', async () => {
    const one = await scene(item('todo'))
    one.setProjection('ortho')
    const kept = one.camera()
    one.setProjection('perspective')
    one.setCamera(kept)
    expect(one.projection).toBe('ortho')
  })

  test('chosen before anything is read still has the whole scene framed once it is', async () => {
    const one = unread()
    one.setProjection('ortho')
    one.setItems([item('todo', [300, 0, 0])])
    await one.settled()
    expect(one.camera().target[0]).toBeCloseTo(300)
    expect(one.projection).toBe('ortho')
  })
})

describe('Fit', () => {
  test('frames what is selected, and pressed again all that is drawn; the way it is looked from stays', async () => {
    const one = await two()
    const whole = one.camera()
    one.select(['ideas/title'])
    one.fit()
    near([one.camera().target[0], one.camera().target[1]], [200, 10], 1)
    near(way(one.camera()), way(whole))
    one.fit()
    expect(one.camera().target[0]).toBeCloseTo(100)
    one.fit()
    expect(one.camera().target[0]).toBeCloseTo(200)
  })

  test('with another selection frames that one, and with none, or none that is drawn here, all', async () => {
    const one = await two()
    one.select(['ideas'])
    one.fit()
    one.select(['todo'])
    one.fit()
    expect(one.camera().target[0]).toBeCloseTo(0)
    for (const refs of [[], ['lid/x']]) {
      one.frame('todo')
      one.select(refs)
      one.fit()
      expect(one.camera().target[0]).toBeCloseTo(100)
    }
  })

  test('frames all that is selected together', async () => {
    const one = await scene(item('todo'), item('ideas', [200, 0, 0]), item('far', [900, 0, 0]))
    one.select(['todo', 'ideas'])
    one.fit()
    expect(one.camera().target[0]).toBeCloseTo(100)
  })
})

describe('a double click', () => {
  test('frames what is under it, and nothing where there is nothing', async () => {
    const one = await two()
    const at = one.screenPoint('ideas/title')!
    one.frameAt(at.x, at.y)
    near([one.camera().target[0], one.camera().target[1]], [200, 10], 1)
    const before = one.camera()
    one.frameAt(1, 1)
    expect(one.camera()).toEqual(before)
  })

  test("on a layer's handle frames nothing", async () => {
    const one = await two()
    one.setLayerKinds(
      new Map([['note', [{ toolkit: 'example', attach: (layer) => {
        const { Mesh, SphereGeometry, MeshBasicMaterial } = three
        const handle = new Mesh(new SphereGeometry(30), new MeshBasicMaterial())
        layer.group.add(handle)
        layer.targets.add(handle)
        layer.onPointer(() => {})
        return () => {}
      } }]]])
    )
    const before = one.camera()
    const at = one.screenPoint('todo/body')!
    one.pointer('down', at.x, at.y)
    one.pointer('up', at.x, at.y)
    one.frameAt(at.x, at.y)
    expect(one.camera()).toEqual(before)
  })
})
