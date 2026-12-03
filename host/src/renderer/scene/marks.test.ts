// The pins of the marks in a scene, with no WebGL.

import { type Mark, type MarkAnchor, ORIGIN, type Vec3 } from '@molda/sdk'
import { Group } from 'three'
import { afterEach, describe, expect, test } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { type Drawn, parseGlb, type SceneItem } from './content'
import { MarkPins, pinOfClick } from './marks'
import { Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body' }, ranges: [] }
const glb = () => testGlb([{ name: 'body', mesh: 0 }], [[square(40, 0)]])
const item = (id: string, at: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0], over: Partial<SceneItem> = {}): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: { ...ORIGIN, position: at, rotation }, content: { glb: id, refs, version: '1' }, ...over
})
const mark = (id: string, over: Partial<Mark> = {}, anchor: MarkAnchor = { in: 'scene', ref: 'todo/body', point: [10, 0, 5] }): Mark => ({
  id, item: 'todo', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor, ...over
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

const rounded = (pins: Array<{ id: string; point: Vec3 }>) => pins.map(({ id, point }) => ({ id, point: point.map((n) => Math.round(n * 1000) / 1000 + 0) }))

describe('the pins of a scene', () => {
  test("are drawn where their marks say, in the item's frame", async () => {
    const one = await scene(item('todo', [100, 0, 0], [0, 0, 90]))
    one.setMarks([mark('1')])
    expect(rounded(one.pins())).toEqual([{ id: '1', point: [100, 10, 5] }])
  })

  test('are of the scene anchors that are not resolved, on items that are drawn', async () => {
    const one = await scene(item('todo'), item('box', [0, 0, 0], [0, 0, 0], { content: null, problem: 'nothing' }))
    one.setMarks([
      mark('1'),
      mark('2', { status: 'draft' }),
      mark('3', { status: 'resolved' }),
      mark('4', {}, { in: 'view', view: 'todo/text', data: { line: 1 } }),
      mark('5', { item: 'box' }),
      mark('6', { item: 'gone' })
    ])
    expect(one.pins().map((pin) => pin.id)).toEqual(['1', '2'])
    one.setMarks([mark('2')])
    expect(one.pins().map((pin) => pin.id)).toEqual(['2'])
  })

  test('given before the content is read are drawn once it is, and follow their item', async () => {
    const one = new Scene(null, { project, load: async () => parseGlb(glb()) })
    made.push(one)
    one.setMarks([mark('1')])
    one.setItems([item('todo')])
    expect(one.pins()).toEqual([])
    await one.settled()
    expect(rounded(one.pins())).toEqual([{ id: '1', point: [10, 0, 5] }])
    one.setItems([item('todo', [0, 20, 0])])
    expect(rounded(one.pins())).toEqual([{ id: '1', point: [10, 20, 5] }])
    one.setItems([])
    expect(one.pins()).toEqual([])
    one.setItems([item('todo')])
    await one.settled()
    expect(one.pins()).toHaveLength(1)
    one.dispose()
    expect(one.pins()).toEqual([])
  })

  // A sprite of one size on the screen is so in perspective alone: in ortho its size is in mm.
  test('are scaled to what an orthographic camera sees, and back', () => {
    const pins = new MarkPins()
    pins.set([mark('1')])
    pins.sync([{ item: { id: 'todo' }, group: new Group(), root: new Group() } as unknown as Drawn])
    const size = () => pins.all()[0]![1].scale.x
    const flat = size()
    pins.scaleBy(250)
    expect(size()).toBeCloseTo(flat * 250)
    pins.scaleBy(1)
    expect(size()).toBeCloseTo(flat)
    pins.dispose()
  })

  test('are neither picked nor framed', async () => {
    const one = await scene(item('todo'))
    const before = one.camera()
    const at = one.screenPoint('todo/body')!
    one.setMarks([mark('1', {}, { in: 'scene', ref: null, point: [0, 0, 30] })])
    expect(one.pick(at.x, at.y)).toMatchObject({ ref: 'todo/body' })
    one.frame(null)
    expect(one.camera().target).toEqual(before.target)
  })
})

describe('a click with the pin tool', () => {
  test("is a new pin at the point picked, in the item's frame", async () => {
    const one = await scene(item('todo', [100, 0, 0], [0, 0, 90]))
    const at = one.screenPoint('todo/body')!
    const picked = one.pick(at.x, at.y)
    const pin = pinOfClick(one, picked)!
    expect(pin).toMatchObject({ item: 'todo', note: '', anchor: { in: 'scene', ref: 'todo/body' } })
    const point = (pin.anchor as { point: Vec3 }).point
    // The middle of the slab, which is the item's origin wherever the item stands.
    expect(Math.hypot(...point)).toBeLessThan(0.01)
  })

  test('says which build was drawn where it was put: the one on screen, while a newer one is still being read', async () => {
    let slow = false
    const one = new Scene(null, { project, load: async () => (slow ? new Promise<never>(() => {}) : parseGlb(glb())) })
    made.push(one)
    one.resize(800, 600)
    one.setItems([item('todo', [0, 0, 0], [0, 0, 0], { content: { glb: 'three', refs, version: '3', build: 3 } })])
    await one.settled()
    slow = true
    one.setItems([item('todo', [0, 0, 0], [0, 0, 0], { content: { glb: 'four', refs, version: '4', build: 4 } })])
    const at = one.screenPoint('todo/body')!
    const picked = one.pick(at.x, at.y)
    expect(picked.build).toBe(3)
    expect(pinOfClick(one, picked)).toMatchObject({ drawn: 3 })
  })

  test('on nothing is none', async () => {
    const one = await scene(item('todo'))
    expect(pinOfClick(one, one.pick(1, 1))).toBeNull()
  })
})
