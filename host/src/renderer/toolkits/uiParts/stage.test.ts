import { ORIGIN, type Stage } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ContentAnswer } from '../../../shared/bridge'
import type { ItemState } from '../../../shared/items'
import type { ToolkitState } from '../../../shared/toolkits'
import { FakeElement } from '../../../test/fakeElement'
import { sceneControls } from '../../scene/controls'
import { assemblyExplode } from '../../state/assemblyExplode'
import { assemblySwitches } from '../../state/assemblySwitches'
import { buildActions } from '../../state/builds'
import { itemActions, itemsStore } from '../../state/items'
import { selectionActions, selectionStore } from '../../state/selection'
import { actions } from '../../state/store'
import { StagedScene } from '../../scene/staged'
import { registerStaged } from '../../state/testHooks'
import { makeUiHost } from '../uiHost'

// The reports of the views made, as the specs read them.
const registered: Array<Parameters<typeof registerStaged>[0]> = []
vi.mock('../../state/testHooks', async (original) => {
  const real = await original<typeof import('../../state/testHooks')>()
  return { ...real, registerStaged: (view: Parameters<typeof registerStaged>[0]) => (registered.push(view), real.registerStaged(view)) }
})

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const toolkit: ToolkitState = {
  id: 'kit', name: 'Kit', version: '1.0.0', description: 'A fixture', dir: '/kits/kit', builtIn: false, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] }
}
const item = (id: string, x = 0): ItemState => ({
  id, toolkit: 'kit', kind: 'note', kindName: 'Note', frame: { ...ORIGIN, position: [x, 0, 0] }, placedWith: null, state: 'ready', views: [{ id: 'scene', name: '3D' }]
})

const stage = (over: Partial<Stage> = {}): Stage => ({ items: ['todo'], ...over })
const make = () => makeUiHost(toolkit, () => {})
const here = (): HTMLElement => new FakeElement().asElement

beforeEach(() => {
  registered.length = 0
  actions.reset()
  itemActions.reset()
  buildActions.reset()
  assemblySwitches.reset()
  assemblyExplode.reset()
  selectionActions.reset()
  actions.openProject(project)
  itemsStore.setState({ list: [item('todo'), item('ideas', 60)] })
  vi.stubGlobal('window', {
    molda: { scene: { content: async (): Promise<ContentAnswer> => ({ ok: false, problem: 'not read in a test' }), onChanged: () => () => {} } }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('host.scene.stage in a toolkit’s UI', () => {
  test('is there on this host, and gives a view with a stage to set, a camera and a way to let go', () => {
    const { host } = make()
    const view = host.scene.stage!(here(), stage(), { camera: { position: [0, -400, 100], target: [0, 0, 0] } })
    expect(view.camera.get()).toEqual({ position: [0, -400, 100], target: [0, 0, 0] })
    expect(() => view.set(stage({ items: ['todo', 'ideas'] }))).not.toThrow()
    view.dispose()
  })

  test('refuses a stage that breaks a rule of Stage, in the rule’s words, and makes nothing', () => {
    const { host } = make()
    const el = new FakeElement()
    expect(() => host.scene.stage!(el.asElement, stage({ items: ['nothing'] }))).toThrow('scene.stage: stage.items[0] is no item of the project')
    expect(() => host.scene.stage!(el.asElement, { items: ['todo'], moves: { todo: [Number.NaN, 0, 0] } })).toThrow(/^scene\.stage: /)
    expect(el.children).toEqual([])
    const view = host.scene.stage!(el.asElement, stage())
    expect(() => view.set(stage({ labels: [{ ref: 'todo', text: '' }] }))).toThrow('scene.stage: stage.labels[0].text is 1 to 60 characters on one line')
    expect(() => view.camera.set({ position: [1, 1, 1], target: [1, 1, 1] })).toThrow('scene.stage: camera.position and camera.target are one point')
    expect(() => host.scene.stage!(el.asElement, stage(), { camera: { position: [1, 1, 1], target: [1, 1, 1] } })).toThrow(/^scene\.stage: camera\.position/)
  })

  test('with no project open it throws', () => {
    const { host } = make()
    actions.reset()
    expect(() => host.scene.stage!(here(), stage())).toThrow('No project is open.')
  })

  test('has at most four views alive at once, and a view let go gives its place back', () => {
    const { host } = make()
    const views = [1, 2, 3, 4].map(() => host.scene.stage!(here(), stage()))
    expect(() => host.scene.stage!(here(), stage())).toThrow('scene.stage: a toolkit has at most 4 staged views at once')
    views[1]!.dispose()
    const fifth = host.scene.stage!(here(), stage())
    expect(() => host.scene.stage!(here(), stage())).toThrow('scene.stage: a toolkit has at most 4 staged views at once')
    for (const view of [...views, fifth]) view.dispose()
  })

  test('a view let go takes its element’s content away, and every call after it throws but a second dispose', () => {
    const { host } = make()
    const el = new FakeElement()
    const view = host.scene.stage!(el.asElement, stage())
    expect(el.children).toHaveLength(1)
    view.dispose()
    expect(el.children).toEqual([])
    view.dispose()
    expect(() => view.set(stage())).toThrow('scene.stage: this view has been disposed')
    expect(() => view.camera.get()).toThrow('scene.stage: this view has been disposed')
    expect(() => view.camera.set({ position: [0, -1, 0], target: [0, 0, 0] })).toThrow('scene.stage: this view has been disposed')
    expect(() => view.camera.on(() => {})).toThrow('scene.stage: this view has been disposed')
  })

  test('the host lets every view go when it releases the toolkit, and a call after that says it was released', () => {
    const { host, release } = make()
    const els = [new FakeElement(), new FakeElement()]
    const views = els.map((el) => host.scene.stage!(el.asElement, stage()))
    release()
    expect(els.map((el) => el.children)).toEqual([[], []])
    expect(() => views[0]!.set(stage())).toThrow('MOLDA has released the toolkit kit')
    expect(() => views[1]!.camera.get()).toThrow('MOLDA has released the toolkit kit')
    // The view's own unmount comes late, and breaks nothing.
    expect(() => views[0]!.dispose()).not.toThrow()
  })

  test('the host lets every view go when the open project changes', () => {
    const { host } = make()
    const el = new FakeElement()
    const view = host.scene.stage!(el.asElement, stage())
    actions.openProject({ id: 'p2', dir: '/projects/desk', name: 'desk' })
    expect(el.children).toEqual([])
    expect(() => view.set(stage())).toThrow('scene.stage: this view has been disposed')
  })

  test('the camera it hears is the toolkit’s own, and a change of the project’s items reaches the view', async () => {
    const { host } = make()
    const view = host.scene.stage!(here(), stage())
    const heard: unknown[] = []
    const off = view.camera.on((camera) => heard.push(camera))
    view.camera.set({ position: [0, -400, 100], target: [0, 0, 0] })
    expect(heard).toEqual([{ position: [0, -400, 100], target: [0, 0, 0] }])
    off()
    view.camera.set({ position: [0, -500, 100], target: [0, 0, 0] })
    expect(heard).toHaveLength(1)
    // An item leaves the project: nothing throws, the view says it is gone, and the view goes on.
    expect(registered.at(-1)!.report().notDrawn).toEqual([])
    expect(() => itemsStore.setState({ list: [item('ideas', 60)] })).not.toThrow()
    expect(registered.at(-1)!.report().notDrawn).toEqual([{ id: 'todo', problem: 'gone' }])
    expect(() => view.set(stage({ items: ['ideas'] }))).not.toThrow()
    // And one that was named and is gone is a stage that is refused as it is given.
    expect(() => view.set(stage({ items: ['todo'] }))).toThrow('scene.stage: stage.items[0] is no item of the project')
    view.dispose()
  })

  test('is told of the items when the list is another, and not when something else of the items changes', () => {
    const told = vi.spyOn(StagedScene.prototype, 'items')
    const { host } = make()
    const view = host.scene.stage!(here(), stage())
    expect(told).toHaveBeenCalledTimes(1)
    // The form making an item, or its problem, is no change of the list.
    itemsStore.setState({ making: true })
    itemsStore.setState({ problem: 'It could not be made.' })
    expect(told).toHaveBeenCalledTimes(1)
    itemsStore.setState({ list: [item('todo'), item('ideas', 90)] })
    expect(told).toHaveBeenCalledTimes(2)
    view.dispose()
    itemsStore.setState({ list: [] })
    expect(told).toHaveBeenCalledTimes(2)
    told.mockRestore()
  })

  test('changes none of the person’s own: the switches, the explode, the controls and the selection read the same', () => {
    assemblySwitches.set(project.id, 'ideas', false)
    assemblyExplode.set(project.id, { on: true, amount: 0.5 })
    selectionStore.setState({ selection: { refs: ['todo'], from: 'person' } })
    sceneControls.set(project.id, 'todo', { clip: null, offsets: {}, hidden: ['todo/body'] })
    const before = {
      switches: [...assemblySwitches.of(project.id)],
      explode: assemblyExplode.of(project.id),
      controls: sceneControls.of(project.id),
      selection: selectionStore.getState().selection
    }
    const { host } = make()
    const view = host.scene.stage!(here(), stage({ items: ['todo', 'ideas'], moves: { ideas: [0, 0, 9] }, hidden: ['todo/body'], emphasis: ['ideas'] }))
    view.set(stage({ items: ['ideas'], emphasis: ['ideas'] }))
    view.camera.set({ position: [0, -300, 100], target: [0, 0, 0] })
    view.dispose()
    expect({
      switches: [...assemblySwitches.of(project.id)],
      explode: assemblyExplode.of(project.id),
      controls: sceneControls.of(project.id),
      selection: selectionStore.getState().selection
    }).toEqual(before)
  })
})
