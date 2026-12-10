import { type BriefEntry, type EntryScope, type Mark, type Selection } from '@molda/sdk'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../shared/brief'
import type { CallResult, ToolkitEvent, ToolkitState } from '../../shared/toolkits'
import { briefActions, briefStore } from '../state/brief'
import { buildsStore } from '../state/builds'
import { sceneControls } from '../scene/controls'
import { uiLayers } from '../scene/layers'
import { composerInsert } from '../state/composerInsert'
import { markActions, marksStore } from '../state/marks'
import { navActions, navStore } from '../state/nav'
import { pressRig } from '../state/pressRig'
import { selectionActions, selectionStore } from '../state/selection'
import { actions } from '../state/store'
import { makeUiHost } from './uiHost'
import { panelOf, uiViews, viewOf } from './views'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const toolkit: ToolkitState = {
  id: 'kit', name: 'Kit', version: '1.2.0', description: 'A fixture', dir: '/kits/kit', builtIn: false, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] },
  uiModule: { path: 'dist/ui.js', views: [{ id: 'text', kind: 'note', name: 'Text' }], panels: [{ id: 'count', kind: 'note', name: 'Count' }], start: 3 }
}

/** The bridge's events, as main sends them to whoever listens. */
let listeners: Set<(m: ToolkitEvent) => void>
let call: ReturnType<typeof vi.fn<(id: string, op: string, body: unknown, pressed?: boolean) => Promise<CallResult>>>
let set: ReturnType<typeof vi.fn>
let addMark: ReturnType<typeof vi.fn>
let addEntry: ReturnType<typeof vi.fn>
let resolveShow: ReturnType<typeof vi.fn>
let problems: ReturnType<typeof vi.fn>
let violated: ReturnType<typeof vi.fn<(reason: string) => void>>

const make = () => makeUiHost(toolkit, violated)
const tell = (message: ToolkitEvent): void => listeners.forEach((l) => l(message))

beforeEach(() => {
  uiViews.reset()
  uiLayers.reset()
  actions.reset()
  selectionActions.reset()
  markActions.reset()
  addMark = vi.fn(async () => ({ id: '7' }))
  briefActions.reset()
  addEntry = vi.fn(async (_id, entry) => ({ id: 'E3', ...entry, by: 'person', madeAt: '', turn: { prompt: 'u1' } }))
  navActions.reset()
  actions.openProject(project)
  resolveShow = vi.fn(async () => ({ ok: true, request: { projectId: 'p1', view: 'todo/text', ref: null, how: 'select', at: { data: { line: 2 } } } }))
  problems = vi.fn(async () => [{ message: 'too thin', severity: 'error' }, { message: 'too close' }])
  listeners = new Set()
  call = vi.fn(async () => ({ ok: true, value: { text: 'hi' } }))
  set = vi.fn(async () => ({ ok: true }))
  violated = vi.fn()
  vi.stubGlobal('window', {
    molda: {
      toolkitUi: { call, onEvent: (cb: (m: ToolkitEvent) => void) => (listeners.add(cb), () => void listeners.delete(cb)) },
      selection: { set },
      marks: { add: addMark },
      brief: { add: addEntry },
      view: { resolveShow },
      builds: { problems }
    }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('scene.controls', () => {
  const AT_5 = { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }
  beforeEach(() => sceneControls.reset())

  test("set with a part keeps the other two, and get reads the window's for the open project", () => {
    const { host } = make()
    expect(host.scene.controls.get('todo')).toEqual({ clip: null, offsets: {}, hidden: [] })
    host.scene.controls.set('todo', { offsets: { 'todo/title': [1, 2, 3] }, hidden: ['todo/body'] })
    host.scene.controls.set('todo', { clip: AT_5 })
    const all = { clip: AT_5, offsets: { 'todo/title': [1, 2, 3] }, hidden: ['todo/body'] }
    expect(host.scene.controls.get('todo')).toEqual(all)
    expect(sceneControls.get('p1', 'todo')).toEqual(all)
    host.scene.controls.set('todo', { clip: null })
    expect(host.scene.controls.get('todo')).toEqual({ ...all, clip: null })
    actions.openProject({ id: 'p2', dir: '/projects/desk', name: 'desk' })
    expect(host.scene.controls.get('todo')).toEqual({ clip: null, offsets: {}, hidden: [] })
  })

  test('set refuses what is no control, in words, and changes nothing', () => {
    const { host } = make()
    expect(() => host.scene.controls.set('todo', { clip: { at: [0, 0, 0], normal: [0, 0, 0] } })).toThrow('scene.controls.set: clip.normal is zero')
    expect(() => host.scene.controls.set('todo', { hidden: ['other/one'] })).toThrow('scene.controls.set: hidden[0] is not a ref of todo')
    expect(() => host.scene.controls.set('../x', {})).toThrow('"../x" is not an item id')
    expect(sceneControls.of('p1')).toEqual({})
  })

  test("on tells each change of that item, with a copy, until it is stopped or the toolkit is released", () => {
    const { host, release } = make()
    const heard: unknown[] = []
    const off = host.scene.controls.on('todo', (controls) => {
      heard.push(structuredClone(controls))
      controls.hidden.push('todo/mine')
    })
    host.scene.controls.set('ideas', { hidden: ['ideas/body'] })
    sceneControls.set('p2', 'todo', { hidden: ['todo/body'] })
    expect(heard).toEqual([])
    // A change of the window's own, such as its chip's Clear, is heard too.
    sceneControls.set('p1', 'todo', { hidden: ['todo/body'] })
    expect(heard).toEqual([{ clip: null, offsets: {}, hidden: ['todo/body'] }])
    expect(sceneControls.get('p1', 'todo').hidden).toEqual(['todo/body'])
    off()
    sceneControls.set('p1', 'todo', { hidden: [] })
    host.scene.controls.on('todo', () => heard.push('after'))
    release()
    sceneControls.set('p1', 'todo', { hidden: ['todo/body'] })
    expect(heard).toHaveLength(1)
    expect(() => host.scene.controls.get('todo')).toThrow('MOLDA has released the toolkit kit')
  })

  test('with no project open, there is none to read or set', () => {
    const { host } = make()
    actions.reset()
    expect(() => host.scene.controls.get('todo')).toThrow('No project is open.')
    expect(() => host.scene.controls.set('todo', {})).toThrow('No project is open.')
  })
})

describe('chat.insert', () => {
  test("hands the text to the chat's box, and takes no call once the toolkit is released", () => {
    const put = vi.fn()
    const stop = composerInsert.register({ put, focus: () => {} })
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    const rig = pressRig()
    const { host, release } = make()
    rig.deal('click', () => host.chat.insert('a line'))
    expect(put).toHaveBeenCalledExactlyOnceWith('a line')
    release()
    expect(() => host.chat.insert('again')).toThrow('MOLDA has released the toolkit kit')
    expect(put).toHaveBeenCalledOnce()
    rig.stop()
    stop()
  })

  test('throws from a call that is not the answer to a press, and puts nothing', () => {
    const put = vi.fn()
    const stop = composerInsert.register({ put, focus: () => {} })
    vi.stubGlobal('navigator', { userActivation: { isActive: false } })
    expect(() => make().host.chat.insert('late')).toThrow("only in the handler of the person's own act")
    expect(put).not.toHaveBeenCalled()
    stop()
  })
})

describe('the host a toolkit UI is handed', () => {
  test('says which toolkit it is', () => {
    const { host } = make()
    expect(host.toolkit).toEqual({ id: 'kit', version: '1.2.0' })
  })

  test('builds.url names a file in the folder of a build of an item', () => {
    expect(make().host.builds.url(project, 'todo', 12, 'maps', 'a b#1.json')).toBe('molda-project://p1/kit/builds/todo/12/maps/a%20b%231.json')
  })

  test.each([
    ['todo', 1, []], ['todo', 1, ['..']], ['todo', 1, ['a/b']], ['todo', 1, ['']], ['todo', 0, ['a']], ['todo', 1.5, ['a']], ['../x', 1, ['a']]
  ])('builds.url refuses the item %j, build %j, %j', (itemId, number, inside) => {
    expect(() => make().host.builds.url(project, itemId, number, ...inside)).toThrow(/builds\.url takes/)
  })

  test('gives no URL of a build once released, nor takes a panel', () => {
    const { host, release } = make()
    const url = (): string => host.builds.url(project, 'todo', 1, 'a.json')
    release()
    expect(url).toThrow('MOLDA has released the toolkit kit')
    expect(() => host.panels.register('note', 'count', { mount: () => () => {} })).toThrow('MOLDA has released the toolkit kit')
  })

  test('registers a panel the manifest lists, which is not a view', () => {
    const def = { mount: () => () => {} }
    make().host.panels.register('note', 'count', def)
    uiViews.stand('kit', { state: 'loaded' })
    expect(panelOf('kit', 'note', 'count')).toBe(def)
    expect(viewOf('kit', 'note', 'count')).toBeNull()
    expect(violated).not.toHaveBeenCalled()
  })

  test.each([
    ['note', 'text'],
    ['card', 'count']
  ])('registering the panel (%s, %s), which the manifest does not list, throws and is told as the failure of the UI', (kind, panelId) => {
    const words = `registers the panel "${panelId}" of the kind "${kind}", which toolkit.json does not list`
    expect(() => make().host.panels.register(kind, panelId, { mount: () => () => {} })).toThrow(words)
    expect(violated).toHaveBeenCalledWith(words)
    uiViews.stand('kit', { state: 'loaded' })
    expect(panelOf('kit', kind, panelId)).toBeNull()
  })

  test('refuses a panel with no mount', () => {
    expect(() => make().host.panels.register('note', 'count', {} as never)).toThrow('a panel has a mount function')
  })

  test('call asks main under its id, and answers with the value', async () => {
    expect(await make().host.call('read', { item: 'todo' })).toEqual({ text: 'hi' })
    expect(call).toHaveBeenCalledWith('kit', 'read', { item: 'todo' }, false)
  })

  test("call says it was made in the person's press only from the press's own handler, with transient activation", async () => {
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    const rig = pressRig()
    const { host } = make()
    let later: Promise<unknown> | undefined
    rig.deal('click', () => {
      void host.call('apply', { n: 1 })
      // What the handler asks after an await is no longer in the press.
      later = Promise.resolve().then(() => host.call('apply', { n: 2 }))
    })
    await later
    expect(call.mock.calls.map(([, , body, pressed]) => [body, pressed])).toEqual([
      [{ n: 1 }, true],
      [{ n: 2 }, false]
    ])
    // Out of any press, and in one with no activation, as Escape gives none.
    await host.call('apply', { n: 3 })
    vi.stubGlobal('navigator', { userActivation: { isActive: false } })
    rig.deal('keydown', () => void host.call('apply', { n: 4 }))
    await Promise.resolve()
    expect(call.mock.calls.slice(2).map(([, , body, pressed]) => [body, pressed])).toEqual([
      [{ n: 3 }, false],
      [{ n: 4 }, false]
    ])
    rig.stop()
  })

  test("call rejects with main's words, such as for an op no handler has or a handler that threw", async () => {
    const { host } = make()
    for (const problem of ['Kit has no "write"', 'the note is gone', 'Kit did not answer "slow" in 30 s']) {
      call.mockResolvedValueOnce({ ok: false, problem })
      await expect(host.call('write')).rejects.toThrow(new Error(problem))
    }
  })

  test('call refuses a body of 5 MB, or one that is not JSON, before it is sent', async () => {
    const { host } = make()
    await expect(host.call('read', 'x'.repeat(5 * 1024 * 1024))).rejects.toThrow('the body is over 4 MB')
    const circle: Record<string, unknown> = {}
    circle.self = circle
    await expect(host.call('read', circle)).rejects.toThrow('the body is not JSON')
    await expect(host.call('read', () => {})).rejects.toThrow('the body is not JSON')
    expect(call).not.toHaveBeenCalled()
  })

  test('on hears the events of this toolkit alone, until it is let go', () => {
    const { host } = make()
    const heard: unknown[] = []
    const off = host.on('built', (body) => heard.push(body))
    tell({ id: 'kit', event: 'built', body: 1 })
    tell({ id: 'other', event: 'built', body: 2 })
    tell({ id: 'kit', event: 'done', body: 3 })
    expect(heard).toEqual([1])
    off()
    tell({ id: 'kit', event: 'built', body: 4 })
    expect(heard).toEqual([1])
    expect(listeners.size).toBe(0)
  })

  test('a listener that throws is logged, and nothing more', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    make().host.on('built', () => {
      throw new Error('no')
    })
    expect(() => tell({ id: 'kit', event: 'built', body: null })).not.toThrow()
    expect(logged).toHaveBeenCalled()
  })

  test('registers a view the manifest lists', () => {
    const def = { mount: () => () => {} }
    make().host.views.register('note', 'text', def)
    uiViews.stand('kit', { state: 'loaded' })
    expect(viewOf('kit', 'note', 'text')).toBe(def)
    expect(violated).not.toHaveBeenCalled()
  })

  test.each([
    ['note', 'table'],
    ['card', 'text']
  ])('registering the view (%s, %s), which the manifest does not list, throws and is told as the failure of the UI', (kind, viewId) => {
    const words = `registers the view "${viewId}" of the kind "${kind}", which toolkit.json does not list`
    expect(() => make().host.views.register(kind, viewId, { mount: () => () => {} })).toThrow(words)
    expect(violated).toHaveBeenCalledWith(words)
    uiViews.stand('kit', { state: 'loaded' })
    expect(viewOf('kit', kind, viewId)).toBeNull()
  })

  test('refuses a view with no mount', () => {
    expect(() => make().host.views.register('note', 'text', {} as never)).toThrow('a view has a mount function')
  })

  test("show goes where main resolved it, as the person: no pill, and the view's onShow is told the place", async () => {
    const heard: unknown[] = []
    navActions.onPlace('todo/text', (data) => heard.push(data))
    await make().host.show({ view: 'todo', problem: 1 })
    expect(resolveShow).toHaveBeenCalledWith('p1', { view: 'todo', problem: 1 })
    expect(navStore.getState()).toMatchObject({ view: 'todo/text', mine: null, showing: null, offer: null })
    expect(heard).toEqual([{ line: 2 }])
  })

  test('show rejects with the words main refuses it with, and the window stays where it is', async () => {
    resolveShow.mockResolvedValueOnce({ ok: false, problem: 'todo #3, its latest build, has no problem 9: it has 2.' })
    await expect(make().host.show({ view: 'todo', problem: 9 })).rejects.toThrow(new Error('todo #3, its latest build, has no problem 9: it has 2.'))
    expect(navStore.getState().view).toBe('map')
  })

  test('show takes a view, with a ref or a problem and nothing else of what it is given', async () => {
    await make().host.show({ view: 'todo', ref: 'todo/title', extra: 1 } as never)
    expect(resolveShow).toHaveBeenCalledWith('p1', { view: 'todo', ref: 'todo/title' })
  })

  test('show hands on the build a problem is asked of, and none with no problem', async () => {
    await make().host.show({ view: 'todo', problem: 1, build: 3 })
    expect(resolveShow).toHaveBeenLastCalledWith('p1', { view: 'todo', problem: 1, build: 3 })
    await make().host.show({ view: 'todo', ref: 'todo/title', build: 3 })
    expect(resolveShow).toHaveBeenLastCalledWith('p1', { view: 'todo', ref: 'todo/title' })
  })

  test('show goes nowhere for an answer that comes after the project has been left, or the toolkit released', async () => {
    const left = make()
    let answer!: (value: unknown) => void
    resolveShow.mockImplementationOnce(() => new Promise((done) => (answer = done)))
    const asked = left.host.show({ view: 'todo' })
    left.release()
    answer({ ok: true, request: { projectId: 'p1', view: 'todo', ref: null, how: 'select' } })
    await expect(asked).rejects.toThrow('MOLDA has released the toolkit kit')
    resolveShow.mockResolvedValueOnce({ ok: true, request: { projectId: 'p0', view: 'todo', ref: null, how: 'select' } })
    await expect(make().host.show({ view: 'todo' })).rejects.toThrow('that project is not on show')
    expect(navStore.getState().view).toBe('map')
  })

  test('builds.problems asks main for the problems of one build, in the order the host numbers them', async () => {
    expect(await make().host.builds.problems(project, 'todo', 3)).toEqual([{ message: 'too thin', severity: 'error' }, { message: 'too close' }])
    expect(problems).toHaveBeenCalledWith('p1', 'todo', 3)
  })

  test.each([['../x', 1], ['todo', 0], ['todo', 1.5]])('builds.problems refuses the item %j, build %j, before main is asked', async (itemId, number) => {
    await expect(make().host.builds.problems(project, itemId, number)).rejects.toThrow(/builds\.problems takes/)
    expect(problems).not.toHaveBeenCalled()
  })

  test("selection is the window's: got, heard, and set as this toolkit's view", async () => {
    const { host } = make()
    const heard: Selection[] = []
    const off = host.selection.on((s) => heard.push(s))
    const box: Selection = { refs: ['box'], from: 'scene' }
    selectionStore.setState({ selection: box })
    expect(host.selection.get()).toEqual(box)
    expect(heard).toEqual([box])
    // What the toolkit is handed is its own copy.
    host.selection.get().refs.push('lid')
    heard[0].refs.push('lid')
    expect(selectionActions.get().refs).toEqual(['box'])
    off()
    selectionStore.setState({ selection: { refs: [], from: 'person' } })
    expect(heard).toHaveLength(1)
    expect(host.selection.set(['todo/title'])).toBeUndefined()
    expect(set).toHaveBeenCalledWith('p1', ['todo/title'], 'view:kit', {})
  })

  test('a pick of a view or a panel says which build of each item it was told to draw', async () => {
    buildsStore.setState({ items: { todo: { item: 'todo', status: 'ok', number: 12, stale: false, good: 12 }, box: { item: 'box', status: 'idle', number: null, stale: false } } })
    const { host } = make()
    host.selection.set(['todo/title', 'box/lid', 'ideas'])
    expect(set).toHaveBeenLastCalledWith('p1', ['todo/title', 'box/lid', 'ideas'], 'view:kit', { todo: 12 })
    const pin = { item: 'todo', anchor: { in: 'scene' as const, ref: 'todo/title', point: [0, 0, 0] as [number, number, number] }, note: '' }
    // What the module says of it is not taken.
    await host.marks.add({ ...pin, drawn: 1 } as typeof pin)
    expect(addMark).toHaveBeenLastCalledWith('p1', { ...pin, drawn: 12 })
    buildsStore.setState({ items: {} })
  })

  test("a selection main refuses is said in the window's console", async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    set.mockResolvedValueOnce({ ok: false, problem: 'There is no item "lid".' })
    make().host.selection.set(['lid'])
    await vi.waitFor(() => expect(warned).toHaveBeenCalledWith('kit: its selection was refused: There is no item "lid".'))
  })

  test('storage.url names a file under the storage of this toolkit in a project', () => {
    const { host } = make()
    expect(host.storage.url(project, 'cache', 'a b#1.png')).toBe('molda-project://p1/kit/cache/a%20b%231.png')
  })

  test.each([[[]], [['..']], [['a', '..', 'b']], [['']], [['a', '']], [['.']], [['a/b']], [['..\\b']]])(
    'storage.url refuses %j',
    (inside) => {
      expect(() => make().host.storage.url(project, ...inside)).toThrow(/storage\.url takes the names/)
    }
  )

  test("storage.url refuses builds as the first name, which is the host's", () => {
    const { host } = make()
    for (const inside of [['builds'], ['builds', 'todo', '1', 'a.json']]) {
      expect(() => host.storage.url(project, ...inside)).toThrow(new Error("builds is the host's, for build folders"))
    }
    expect(host.storage.url(project, 'cache', 'builds')).toBe('molda-project://p1/kit/cache/builds')
  })

  test('scene.three is the app’s own copy of three.js', () => {
    expect(make().host.scene.three.Group).toBe(THREE.Group)
  })

  test('scene.layers.register keeps a layer for a kind of this toolkit, and calls its attach as the layer’s own', () => {
    const attach = vi.fn(function (this: unknown) {
      return () => {}
    })
    const layer = { attach }
    make().host.scene.layers.register('note', layer)
    const [kept] = uiLayers.byKind().get('note')!
    expect(kept.toolkit).toBe('kit')
    kept.attach({} as never, {} as never)
    expect(attach.mock.contexts[0]).toBe(layer)
  })

  test('scene.layers.register refuses a kind the manifest does not list, and a layer with no attach', () => {
    const { host } = make()
    expect(() => host.scene.layers.register('card', { attach: () => () => {} })).toThrow('scene.layers.register: toolkit.json does not list the kind "card"')
    expect(() => host.scene.layers.register('note', {} as never)).toThrow('a layer has an attach function')
    expect(uiLayers.byKind().size).toBe(0)
  })

  test("marks are the window's: an item's are listed, each change is heard, and what is handed out is a copy", () => {
    const { host } = make()
    const pin = (id: string, item: string): Mark => ({ id, item, kind: 'pin', note: 'x', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'view', view: `${item}/text`, data: { line: 1 } } })
    const heard: Mark[][] = []
    const off = host.marks.on((all) => heard.push(all))
    marksStore.setState({ list: [pin('1', 'todo'), pin('2', 'ideas')] })
    expect(host.marks.list('todo')).toEqual([pin('1', 'todo')])
    expect(heard).toEqual([[pin('1', 'todo'), pin('2', 'ideas')]])
    host.marks.list('todo')[0].note = 'changed'
    heard[0][1].note = 'changed'
    expect(markActions.all().map((m) => m.note)).toEqual(['x', 'x'])
    off()
    marksStore.setState({ list: [] })
    expect(heard).toHaveLength(1)
  })

  test('marks.add asks main, and rejects with its words or for what is not JSON', async () => {
    const { host } = make()
    const asked = { item: 'todo', anchor: { in: 'view' as const, view: 'todo/text', data: { line: 2 } }, note: '' }
    expect(await host.marks.add(asked)).toEqual({ id: '7' })
    expect(addMark).toHaveBeenCalledWith('p1', asked)
    addMark.mockRejectedValueOnce(new Error('There is no item "todo".'))
    await expect(host.marks.add(asked)).rejects.toThrow('There is no item "todo".')
    addMark.mockClear()
    const circle: Record<string, unknown> = {}
    circle.self = circle
    await expect(host.marks.add({ ...asked, anchor: { ...asked.anchor, data: circle } })).rejects.toThrow('the body is not JSON')
    expect(addMark).not.toHaveBeenCalled()
  })

  test("the brief is the item's own entries and its links', as a toolkit is handed them, told as that set changes", async () => {
    const { host, release } = make()
    const entry = (id: string, scope: EntryScope, more: Partial<Entry> = {}): Entry => ({ id, kind: 'decision', scope, text: id, by: 'agent', madeAt: '', ...more })
    briefStore.setState({ projectId: 'p1', links: [{ id: 'a-b', a: 'a', b: 'b', says: 'holds', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }], entries: [] })
    const heard: BriefEntry[][] = []
    host.brief.on('a', (entries) => heard.push(entries))
    // One of `b` alone is not heard; one of the link is.
    briefStore.setState({ entries: [entry('E1', { on: 'item', item: 'b' })] })
    expect(heard).toEqual([])
    const mine = entry('E2', { on: 'link', link: 'a-b' }, { turn: { prompt: 'u1' }, from: { by: 'agent', at: '' }, was: [] })
    briefStore.setState({ entries: [entry('E1', { on: 'item', item: 'b' }), mine] })
    const handed = { id: 'E2', kind: 'decision', scope: { on: 'link', link: 'a-b' }, text: 'E2', by: 'agent', madeAt: '' }
    expect(heard).toEqual([[handed]])
    expect(host.brief.list('a')).toEqual([handed])
    // What the toolkit is handed is its own copy.
    host.brief.list('a')[0].scope = { on: 'project' }
    expect(host.brief.list('a')).toEqual([handed])
    release()
    expect(() => host.brief.list('a')).toThrow('MOLDA has released the toolkit kit')
    expect(() => host.brief.on('a', () => {})).toThrow('MOLDA has released the toolkit kit')
    await expect(host.brief.add({ item: 'a', kind: 'words', text: 'x' })).rejects.toThrow('MOLDA has released the toolkit kit')
    briefStore.setState({ entries: [] })
    expect(heard).toHaveLength(1)
  })

  test("brief.add is the person's entry of an item of the project on show, and rejects with why", async () => {
    const { host } = make()
    briefStore.setState({ projectId: 'p1' })
    expect(await host.brief.add({ item: 'a', kind: 'words', text: 'Keep it small' })).toEqual({ id: 'E3', kind: 'words', scope: { on: 'item', item: 'a' }, text: 'Keep it small', by: 'person', madeAt: '' })
    expect(addEntry).toHaveBeenCalledWith('p1', { kind: 'words', scope: { on: 'item', item: 'a' }, text: 'Keep it small' })
    addEntry.mockRejectedValueOnce(new Error('There is no item "a" in this project.'))
    await expect(host.brief.add({ item: 'a', kind: 'words', text: 'x' })).rejects.toThrow('There is no item "a" in this project.')
  })

  test("brief.add with a check names it as this toolkit's own", async () => {
    const { host } = make()
    briefStore.setState({ projectId: 'p1' })
    // Whatever else it says of the check, such as another toolkit, is not sent.
    const check = { check: 'fits-within', params: { a: 'todo/lid', mm: 2 }, toolkit: 'another' }
    await host.brief.add({ item: 'todo', kind: 'requirement', text: 'Fits', check })
    expect(addEntry).toHaveBeenCalledWith('p1', {
      kind: 'requirement',
      scope: { on: 'item', item: 'todo' },
      text: 'Fits',
      check: { test: 'toolkit', toolkit: 'kit', check: 'fits-within', params: { a: 'todo/lid', mm: 2 } }
    })
  })

  test.each<[string, unknown]>([
    ['params that are not JSON', { check: 'fits-within', params: { mm: 1n } }],
    ['no params', { check: 'fits-within' }],
    ['no name', { params: {} }],
    ['null', null]
  ])('brief.add with a check of %s rejects, and sends no entry without it', async (_what, check) => {
    const { host } = make()
    briefStore.setState({ projectId: 'p1' })
    await expect(host.brief.add({ item: 'todo', kind: 'requirement', text: 'Fits', check: check as never })).rejects.toThrow("A check is a check's name and its params")
    expect(addEntry).not.toHaveBeenCalled()
  })

  test('once released it takes no more calls, and nothing it listens to is heard', async () => {
    const { host, release } = make()
    const { layers } = host.scene
    const heard = vi.fn()
    host.on('built', heard)
    host.selection.on(heard)
    host.marks.on(heard)
    const { marks } = host
    release()
    tell({ id: 'kit', event: 'built', body: null })
    selectionStore.setState({ selection: { refs: ['box'], from: 'scene' } })
    marksStore.setState({ list: [] })
    await expect(marks.add({} as never)).rejects.toThrow('MOLDA has released the toolkit kit')
    expect(heard).not.toHaveBeenCalled()
    expect(listeners.size).toBe(0)
    const gone = 'MOLDA has released the toolkit kit: this host takes no more calls.'
    await expect(host.call('read')).rejects.toThrow(gone)
    for (const use of [
      () => host.on('built', heard),
      () => host.views.register('note', 'text', { mount: () => () => {} }),
      () => host.selection.get(),
      () => host.selection.set([]),
      () => host.selection.on(heard),
      () => host.marks,
      () => marks.list('todo'),
      () => marks.on(heard),
      () => host.storage.url(project, 'a'),
      () => host.scene,
      () => layers.register('note', { attach: () => () => {} })
    ]) {
      expect(use).toThrow(gone)
    }
    expect(violated).not.toHaveBeenCalled()
  })
})
