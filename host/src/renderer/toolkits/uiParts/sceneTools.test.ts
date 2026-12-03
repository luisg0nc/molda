import type { SceneToolDef } from '@molda/sdk/ui'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ItemState } from '../../../shared/items'
import type { ToolkitState } from '../../../shared/toolkits'
import { itemsStore } from '../../state/items'
import { sceneTools } from '../../state/sceneTools'
import { actions } from '../../state/store'
import { makeUiHost } from '../uiHost'

const PROJECT = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const toolkit = { id: 'kit', version: '1.0.0', items: [{ kind: 'note', name: 'Note' }] } as unknown as ToolkitState
const item = (id: string, over: Partial<ItemState> = {}) => ({ id, toolkit: 'kit', kind: 'note', ...over }) as ItemState
const frame: SceneToolDef = { id: 'frame', name: 'Frame', icon: 'frame.svg', type: 'switch' }

let quiet: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  sceneTools.reset()
  sceneTools.read = async () => new Response('<svg/>')
  actions.reset()
  actions.openProject(PROJECT)
  itemsStore.setState({ list: [item('todo'), item('else', { toolkit: 'other' })] })
  quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  quiet.mockRestore()
  actions.reset()
  itemsStore.setState({ list: null })
})

const made = () => makeUiHost(toolkit, () => {})

test("registers a tool for a kind of the toolkit's own, and no other", () => {
  const { host } = made()
  host.scene.tools.register('note', frame)
  expect(sceneTools.of('kit', 'note').map((one) => one.def.id)).toEqual(['frame'])
  expect(() => host.scene.tools.register('board', frame)).toThrow(/does not list the kind "board"/)
  expect(() => host.scene.tools.register('note', frame)).toThrow(/once/)
})

test("reads, sets and hears the state of a tool of one of the toolkit's items, until the stop or the release", () => {
  const { host, release } = made()
  host.scene.tools.register('note', frame)
  const state = host.scene.tools.state('todo', 'frame')
  const heard: boolean[] = []
  const others: boolean[] = []
  const stop = state.on((now) => heard.push(now.active))
  state.on((now) => others.push(now.active))
  state.set({ active: true })
  expect(state.get()).toEqual({ active: true })
  stop()
  state.set({ active: false })
  expect(heard).toEqual([true])
  expect(others).toEqual([true, false])
  release()
  sceneTools.set({ project: PROJECT, item: { id: 'todo', toolkit: 'kit', kind: 'note' } }, 'frame', { active: true })
  expect(others).toEqual([true, false])
  for (const call of [() => state.get(), () => state.set({}), () => state.on(() => {}), () => host.scene.tools.register('note', frame)]) {
    expect(call).toThrow(/released/)
  }
})

test.each([
  ["another toolkit's item", 'else', 'frame', /no item "else"/],
  ['an item there is not', 'none', 'frame', /no item "none"/],
  ['a tool there is not', 'todo', 'none', /no tool "none"/]
])('it throws for %s', (_what, itemId, toolId, why) => {
  const { host } = made()
  host.scene.tools.register('note', frame)
  expect(() => host.scene.tools.state(itemId, toolId).get()).toThrow(why)
})

test('offers say how a tool stands for one item, heard by on, and null puts the definition back', () => {
  const { host } = made()
  host.scene.tools.register('note', frame)
  const state = host.scene.tools.state('todo', 'frame')
  const heard: boolean[] = []
  state.on((now) => heard.push(now.active))
  state.set({ active: true })
  state.offer({ off: 'This part has one layout.' })
  expect(state.get()).toEqual({ active: false })
  expect(heard).toEqual([true, false])
  expect(() => state.set({ active: true })).toThrow(/one layout/)
  state.offer({ shown: false })
  expect(() => state.set({ active: true })).toThrow(/not shown/)
  state.offer(null)
  state.set({ active: true })
  expect(state.get().active).toBe(true)
  expect(() => state.offer({ shown: true } as never)).toThrow(/shown/)
  expect(() => state.offer({ options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })).toThrow(/choice/)
  expect(sceneTools.offerOf('todo', 'frame')).toBeNull()
})

test('an offer for an item that has gone does nothing, and for a held tool lets it go, with nothing thrown', () => {
  const { host } = made()
  host.scene.tools.register('note', { ...frame, id: 'probe', type: 'hold' })
  const state = host.scene.tools.state('todo', 'probe')
  sceneTools.stand({ project: PROJECT.id, item: 'todo' })
  state.set({ active: true })
  expect(sceneTools.held()).not.toBeNull()
  state.offer({ shown: false })
  expect(sceneTools.held()).toBeNull()
  itemsStore.setState({ list: [] })
  expect(() => state.offer({ off: 'Gone.' })).not.toThrow()
  expect(sceneTools.offerOf('todo', 'probe')).toEqual({ shown: false })
  expect(() => state.get()).toThrow(/no item "todo"/)
})

test('an offer throws with no project open, and after the release', () => {
  const { host, release } = made()
  host.scene.tools.register('note', frame)
  const state = host.scene.tools.state('todo', 'frame')
  actions.closeProject()
  expect(() => state.offer({ shown: false })).toThrow(/No project is open/)
  actions.openProject(PROJECT)
  release()
  expect(() => state.offer(null)).toThrow(/released/)
})

test('it throws with no project open', () => {
  const { host } = made()
  host.scene.tools.register('note', frame)
  const state = host.scene.tools.state('todo', 'frame')
  actions.closeProject()
  expect(() => state.get()).toThrow(/No project is open/)
  expect(() => host.scene.tools.state('todo', 'frame')).toThrow(/No project is open/)
})
