// A staged scene in an element of a toolkit's, with no WebGL, as in a test: what the scene draws and from where, and
// what is put in the element. Its pixels are the e2e spec's.

import { ORIGIN, type Stage, type StageCamera } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ContentAnswer } from '../../shared/bridge'
import type { ItemState } from '../../shared/items'
import type { RefMap } from '../../shared/refMap'
import { FakeElement } from '../../test/fakeElement'
import { square, testGlb } from '../../test/glb'
import { buildActions, buildsStore } from '../state/builds'
import { assemblyExplode } from '../state/assemblyExplode'
import { assemblySwitches } from '../state/assemblySwitches'
import { selectionActions, selectionStore } from '../state/selection'
import { uiLayers } from './layers'
import { parseGlb } from './content'
import { FOV, type Scene } from './Scene'
import { StagedScene } from './staged'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])

const item = (id: string, x = 0, over: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: { ...ORIGIN, position: [x, 0, 0] }, placedWith: null, state: 'ready', views: [{ id: 'scene', name: '3D' }], ...over
})
const todo = item('todo')
const ideas = item('ideas', 60)
const gone = item('lost', 0, { state: 'folder-missing', problem: 'The folder lost is not there.' })

const stage = (over: Partial<Stage> = {}): Stage => ({ items: ['todo', 'ideas'], ...over })

let el: FakeElement
let made: StagedScene[]
const make = (first: Stage, camera?: StageCamera): StagedScene => {
  const one = new StagedScene(el.asElement, project, first, camera, { load: async () => parseGlb(glb()) })
  made.push(one)
  return one
}
/** The holder the scene made in the element. */
const holder = (): FakeElement => el.children[0]!

beforeEach(() => {
  el = new FakeElement()
  made = []
  buildsStore.setState({ items: {} })
  uiLayers.reset()
  vi.stubGlobal('window', {
    molda: { scene: { content: async (): Promise<ContentAnswer> => ({ ok: true, glb: 'x', refs, version: '1' }), onChanged: () => () => {} } }
  })
})
afterEach(() => {
  for (const one of made) one.dispose()
  vi.unstubAllGlobals()
  buildActions.reset()
  assemblySwitches.reset()
  assemblyExplode.reset()
  selectionActions.reset()
})

describe('a staged scene', () => {
  test('draws the items the stage names where it puts them, with its hidden refs and its emphasis', async () => {
    const one = make(stage({ moves: { ideas: [0, 0, 25] }, hidden: ['todo/title'], emphasis: ['todo/body'] }))
    one.items([todo, ideas, item('other', 120)])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    const report = one.report()
    expect(report.frames).toEqual({ todo: [0, 0, 0], ideas: [60, 0, 25] })
    expect(report.hidden).toEqual({ todo: ['todo/title'], ideas: [] })
    expect(report.highlighted).toEqual(['todo/body'])
  })

  test('is put in the element as a holder with a canvas, and takes it away when it is let go', () => {
    const one = make(stage())
    expect(el.children).toHaveLength(1)
    expect(holder().children.map((child) => child.className)).toContain('molda-stage-canvas')
    one.dispose()
    expect(el.children).toEqual([])
    // Let go twice, and told of nothing after.
    one.dispose()
    one.set(stage({ items: ['todo'] }))
    one.items([todo])
    expect(el.children).toEqual([])
  })

  test('set takes the stage whole in the place of the one before and leaves the camera where it is', async () => {
    const one = make(stage({ moves: { ideas: [0, 0, 25] } }))
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    const camera: StageCamera = { position: [10, -300, 200], target: [30, 0, 0] }
    one.setCamera(camera)
    one.set({ items: ['todo', 'ideas'], moves: { todo: [5, 0, 0] }, emphasis: ['ideas'] })
    await vi.waitFor(() => expect(one.report().highlighted).toEqual(['ideas/body', 'ideas/title']))
    expect(one.report().frames).toEqual({ todo: [5, 0, 0], ideas: [60, 0, 0] })
    expect(one.camera()).toEqual(camera)
    one.set({ items: ['ideas'] })
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['ideas']))
    expect(one.camera()).toEqual(camera)
  })

  test('an item that leaves the project is not drawn any more, is said as gone, and throws nothing', async () => {
    const one = make(stage())
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    expect(() => one.items([todo])).not.toThrow()
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo']))
    expect(one.report().notDrawn).toEqual([{ id: 'ideas', problem: 'gone' }])
    expect(holder().textContent).toContain('ideas: Nothing to draw (gone)')
    // It comes back with the item.
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    expect(one.report().notDrawn).toEqual([])
  })

  test('says in words, in a quiet line, what it does not draw and why', async () => {
    const one = make(stage({ items: ['todo', 'lost', 'unplaced'] }))
    one.items([todo, gone, item('unplaced', 0, { frame: null })])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo']))
    expect(one.report().notDrawn.map(({ id }) => id)).toEqual(['lost', 'unplaced'])
    const line = holder().children.find((child) => child.className === 'molda-stage-line')!
    expect(line.textContent).toContain('lost: Nothing to draw (The folder lost is not there)')
    expect(line.textContent).toContain('unplaced: Nothing to draw (not placed)')
    expect(line.hidden).toBe(false)
  })

  test('says of an item whose kind has no 3D view that it has none, in words', async () => {
    const one = make(stage({ items: ['todo', 'flat'] }))
    one.items([todo, item('flat', 0, { views: [{ id: 'sheet', name: 'Sheet' }] })])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo']))
    expect(one.report().notDrawn).toEqual([{ id: 'flat', problem: 'has no 3D view' }])
    expect(holder().textContent).toContain('flat: Nothing to draw (has no 3D view)')
  })

  test('the camera is told when it is set, once, and answers what was set', () => {
    const one = make(stage())
    const heard: StageCamera[] = []
    const off = one.onCamera((camera) => heard.push(camera))
    const camera: StageCamera = { position: [0, -400, 100], target: [0, 0, 0] }
    one.setCamera(camera)
    expect(one.camera()).toEqual(camera)
    expect(heard).toEqual([camera])
    off()
    one.setCamera({ position: [0, -500, 100], target: [0, 0, 0] })
    expect(heard).toHaveLength(1)
  })

  test('begins at the camera it is given', () => {
    const camera: StageCamera = { position: [0, -400, 100], target: [10, 0, 0] }
    const one = make(stage(), camera)
    expect(one.camera()).toEqual(camera)
  })

  test('puts a label over each ref it is drawn at, and none for one that is not drawn', async () => {
    const one = make(stage({ labels: [{ ref: 'todo/title', text: 'Lid' }, { ref: 'ideas', text: 'Base' }] }))
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().labels.map((label) => label.shown)).toEqual([true, true]))
    const chips = holder().children.find((child) => child.className === 'molda-stage-labels')!.children
    expect(chips.map((chip) => chip.textContent)).toEqual(['Lid', 'Base'])
    expect(chips.every((chip) => /^-?[\d.]+px$/.test(chip.style.left!) && /^-?[\d.]+px$/.test(chip.style.top!))).toBe(true)
    // The item goes: so does its label.
    one.items([todo])
    await vi.waitFor(() => expect(one.report().labels).toEqual([{ ref: 'todo/title', text: 'Lid', shown: true }]))
  })

  test('a label on a ref the item names none of is over the item', async () => {
    const one = make(stage({ labels: [{ ref: 'todo/unnamed', text: 'X' }, { ref: 'ideas', text: 'Base' }] }))
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().labels.map((label) => label.shown)).toEqual([true, true]))
    expect(one.report().labels[0]).toEqual({ ref: 'todo/unnamed', text: 'X', shown: true })
    const chips = holder().children.find((child) => child.className === 'molda-stage-labels')!.children
    expect(chips.map((chip) => chip.textContent)).toEqual(['X', 'Base'])
  })

  test('works out where a label is when the scene changes, and only moves it over that point when it is drawn again', async () => {
    const one = make(stage({ labels: [{ ref: 'todo/title', text: 'Lid' }, { ref: 'ideas', text: 'Base' }] }))
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().labels.map((label) => label.shown)).toEqual([true, true]))
    const { scene } = one as unknown as { scene: Scene }
    const centre = vi.spyOn(scene, 'centreOf')
    const project = vi.spyOn(scene, 'project')
    const place = (): void => (one as unknown as { place(): void }).place()
    const chips = holder().children.find((child) => child.className === 'molda-stage-labels')!.children
    const before = chips.map((chip) => chip.style.left)
    // Drawn again with the camera turned: the points are the ones kept, only projected anew.
    scene.setCamera({ position: [0, -500, 300], target: [30, 0, 0], fov: FOV })
    place()
    place()
    expect(centre).not.toHaveBeenCalled()
    expect(project).toHaveBeenCalledTimes(4)
    expect(chips.map((chip) => chip.style.left)).not.toEqual(before)
    // The scene changes: they are worked out again.
    one.set(stage({ moves: { ideas: [0, 0, 25] }, labels: [{ ref: 'todo/title', text: 'Lid' }, { ref: 'ideas', text: 'Base' }] }))
    expect(centre.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  test('a label of an item that draws nothing is there and not shown, and the line says why', async () => {
    vi.stubGlobal('window', {
      molda: {
        scene: {
          content: async (_project: string, id: string): Promise<ContentAnswer> => (id === 'ideas' ? { ok: false, problem: 'the .glb is not a glTF binary' } : { ok: true, glb: id, refs, version: '1' }),
          onChanged: () => () => {}
        }
      }
    })
    const one = make(stage({ labels: [{ ref: 'ideas', text: 'Base' }, { ref: 'todo', text: 'Lid' }] }))
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo']))
    expect(one.report().labels).toEqual([{ ref: 'ideas', text: 'Base', shown: false }, { ref: 'todo', text: 'Lid', shown: true }])
    expect(one.report().notDrawn).toEqual([{ id: 'ideas', problem: 'the .glb is not a glTF binary' }])
    const chips = holder().children.find((child) => child.className === 'molda-stage-labels')!.children
    expect(chips.map((chip) => chip.hidden)).toEqual([true, false])
    expect(holder().textContent).toContain('ideas: Nothing to draw (the .glb is not a glTF binary)')
  })

  test('reads none of what the person switched, exploded or selected', async () => {
    assemblySwitches.set(project.id, 'ideas', false)
    assemblyExplode.set(project.id, { on: true, amount: 1 })
    selectionStore.setState({ selection: { refs: ['todo/title'], from: 'person' } })
    const one = make(stage())
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    expect(one.report().frames).toEqual({ todo: [0, 0, 0], ideas: [60, 0, 0] })
    expect(one.report().highlighted).toEqual([])
    expect(selectionStore.getState().selection.refs).toEqual(['todo/title'])
    expect(assemblyExplode.of(project.id)).toEqual({ on: true, amount: 1, way: 'middle' })
  })
})

describe('pointing in a staged scene', () => {
  test('lights nothing: the pointer over a part points at nothing', async () => {
    const one = make(stage())
    one.items([todo, ideas])
    await vi.waitFor(() => expect(one.report().drawn).toEqual(['todo', 'ideas']))
    const scene = (one as unknown as { scene: Scene }).scene
    const told: Array<string | null> = []
    scene.onPoint((ref) => told.push(ref))
    const at = scene.project([0, 10, 4])!
    scene.pointAt(at.x, at.y)
    expect(told).toEqual([])
  })
})
