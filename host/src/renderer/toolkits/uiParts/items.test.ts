import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../../shared/items'
import type { ToolkitState } from '../../../shared/toolkits'
import { itemsStore, itemActions } from '../../state/items'
import { actions } from '../../state/store'
import { makeUiHost } from '../uiHost'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const toolkit: ToolkitState = {
  id: 'kit', name: 'Kit', version: '1.0.0', description: 'A fixture', dir: '/kits/kit', builtIn: false, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] }
}
const item = (id: string, owner: string): ItemState => ({ id, toolkit: owner, kind: 'note', kindName: 'Note', frame: null, placedWith: null, state: 'ready', views: [] })

let createFor: ReturnType<typeof vi.fn<(projectId: string, toolkit: string, spec: unknown) => Promise<{ id: string } | null>>>
const make = () => makeUiHost(toolkit, () => {})

beforeEach(() => {
  actions.reset()
  itemActions.reset()
  actions.openProject(project)
  createFor = vi.fn(async () => ({ id: 'note-1' }))
  vi.stubGlobal('window', { molda: { items: { createFor } } })
})
afterEach(() => vi.unstubAllGlobals())

describe('host.items in a toolkit’s UI', () => {
  test('list answers the project’s items, each with its id, toolkit and kind and no more, as its own copy', () => {
    const { host } = make()
    expect(host.items.list()).toEqual([])
    itemsStore.setState({ list: [item('todo', 'kit'), item('desk', 'another')] })
    const listed = host.items.list()
    expect(listed).toEqual([{ id: 'todo', toolkit: 'kit', kind: 'note' }, { id: 'desk', toolkit: 'another', kind: 'note' }])
    listed[0]!.id = 'changed'
    expect(host.items.list()[0]!.id).toBe('todo')
  })

  test('create asks main, for the open project and this toolkit, and answers what main does', async () => {
    const { host } = make()
    const spec = { kind: 'note', input: { title: 'Mine' }, pick: { key: 'source', title: 'Choose a file', extensions: ['txt'] } }
    expect(await host.items.create(spec)).toEqual({ id: 'note-1' })
    expect(createFor.mock.calls).toEqual([['p1', 'kit', spec]])
    createFor.mockResolvedValueOnce(null)
    expect(await host.items.create({ kind: 'note' })).toBeNull()
    createFor.mockRejectedValueOnce(new Error('The id "todo" is taken.'))
    await expect(host.items.create({ kind: 'note', id: 'todo' })).rejects.toThrow('The id "todo" is taken.')
  })

  test.each<[string, unknown, string]>([
    ['a kind of another toolkit', { kind: 'drawing' }, 'items.create: toolkit.json does not list the kind "drawing"'],
    ['no spec', undefined, 'items.create takes { kind, id?, reference?, input?, pick? }'],
    ['input that is not JSON', { kind: 'note', input: { size: 1n } }, 'the body is not JSON']
  ])('create refuses %s, and sends nothing', async (_what, spec, words) => {
    const { host } = make()
    await expect(host.items.create(spec as { kind: string })).rejects.toThrow(words)
    expect(createFor).not.toHaveBeenCalled()
  })

  test('with no project open it makes nothing, and a released host takes no call', async () => {
    const { host, release } = make()
    actions.reset()
    await expect(host.items.create({ kind: 'note' })).rejects.toThrow('No project is open.')
    release()
    expect(() => host.items.list()).toThrow('MOLDA has released the toolkit kit')
    await expect(host.items.create({ kind: 'note' })).rejects.toThrow('MOLDA has released the toolkit kit')
    expect(createFor).not.toHaveBeenCalled()
  })
})
