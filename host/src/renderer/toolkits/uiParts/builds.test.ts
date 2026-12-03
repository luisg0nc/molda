import type { BuildState } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BuildState as WindowState } from '../../../shared/builds'
import type { ToolkitState } from '../../../shared/toolkits'
import { buildActions, buildsStore, connectBuilds } from '../../state/builds'
import { actions } from '../../state/store'
import { makeUiHost } from '../uiHost'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const toolkit: ToolkitState = {
  id: 'kit', name: 'Kit', version: '1.0.0', description: 'A fixture', dir: '/kits/kit', builtIn: false, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] }
}

const standing = (number: number, status: BuildState['status'] = 'ok', item = 'todo'): BuildState => ({ item, status, number, stale: false })
const told = (state: BuildState): WindowState => ({ item: state.item, status: 'ok', number: state.number, stale: state.stale, standing: state })
const IDLE: BuildState = { item: 'todo', status: 'idle', number: null, stale: false }

/** What main answers of the builds, and what it tells of each change. */
let answer: WindowState[]
let change: (m: { projectId: string; state: WindowState }) => void
let disconnect: () => void
const make = () => makeUiHost(toolkit, () => {})
const settled = (): Promise<void> => new Promise((done) => setTimeout(done))
const tell = (state: BuildState): void => change({ projectId: 'p1', state: told(state) })
async function connect(): Promise<void> {
  disconnect = connectBuilds('p1')
  await settled()
}

beforeEach(() => {
  buildActions.reset()
  actions.reset()
  actions.openProject(project)
  answer = []
  disconnect = () => {}
  vi.stubGlobal('window', {
    molda: {
      builds: { state: async () => answer, onChange: (cb: typeof change) => ((change = cb), () => {}) },
      items: { onChange: () => () => {} }
    }
  })
})
afterEach(() => {
  disconnect()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('host.builds.on in a toolkit’s UI', () => {
  test('calls with how the item stands as it starts to listen, after it has returned, and then at each change', async () => {
    answer = [told(standing(1))]
    await connect()
    const { host } = make()
    const heard: BuildState[] = []
    host.builds.on('todo', (state) => heard.push(state))
    expect(heard).toEqual([])
    await settled()
    expect(heard).toEqual([standing(1)])
    tell({ ...standing(2, 'pending'), stale: true, waitsFor: ['box'] })
    tell({ ...standing(2, 'building'), progress: { line: 'solving', fraction: 0.5, since: 'then' } })
    expect(heard.slice(1)).toEqual([
      { item: 'todo', status: 'pending', number: 2, stale: true, waitsFor: ['box'] },
      { item: 'todo', status: 'building', number: 2, stale: false, progress: { line: 'solving', fraction: 0.5, since: 'then' } }
    ])
  })

  test('says nothing before the window has heard how the builds stand', async () => {
    answer = [told(standing(3, 'failed'))]
    const { host } = make()
    const heard: BuildState[] = []
    host.builds.on('todo', (state) => heard.push(state))
    await settled()
    expect(heard).toEqual([])
    await connect()
    expect(heard).toEqual([standing(3, 'failed')])
  })

  test('says an item with no builds is idle, as the main side is told', async () => {
    await connect()
    const heard: BuildState[] = []
    make().host.builds.on('todo', (state) => heard.push(state))
    await settled()
    expect(heard).toEqual([IDLE])
  })

  test('says nothing again for a change of another item, or of what a toolkit is not told', async () => {
    answer = [told(standing(1))]
    await connect()
    const heard: BuildState[] = []
    make().host.builds.on('todo', (state) => heard.push(state))
    await settled()
    tell(standing(7, 'ok', 'box'))
    change({ projectId: 'p1', state: { ...told(standing(1)), good: 1, empty: true } })
    expect(heard).toEqual([standing(1)])
  })

  test('hands each listener its own copy, and one that throws costs no other', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    answer = [told({ ...standing(1), waitsFor: ['box'] })]
    await connect()
    const { host, release } = make()
    const heard: BuildState[] = []
    host.builds.on('todo', (state) => {
      state.waitsFor!.push('mine')
      throw new Error('mine')
    })
    host.builds.on('todo', (state) => heard.push(state))
    await settled()
    expect(heard[0]!.waitsFor).toEqual(['box'])
    expect(buildsStore.getState().items.todo!.standing!.waitsFor).toEqual(['box'])
    expect(quiet).toHaveBeenCalled()
    // Or the next tests' states would reach it: the store outlives a test.
    release()
  })

  test('stops when stopped, even before the first call, and when the toolkit is released', async () => {
    answer = [told(standing(1))]
    await connect()
    const { host, release } = make()
    const heard: string[] = []
    host.builds.on('todo', () => heard.push('stopped'))()
    host.builds.on('todo', () => heard.push('released'))
    await settled()
    release()
    tell(standing(2))
    expect(heard).toEqual(['released'])
    expect(() => host.builds.on('todo', () => {})).toThrow('MOLDA has released the toolkit kit')
  })

  test('is of the project open as it starts to listen, and hears nothing of another', async () => {
    answer = [told(standing(1))]
    await connect()
    const heard: BuildState[] = []
    make().host.builds.on('todo', (state) => heard.push(state))
    await settled()
    disconnect()
    actions.openProject({ id: 'p2', dir: '/projects/desk', name: 'desk' })
    answer = [told(standing(9))]
    disconnect = connectBuilds('p2')
    await settled()
    expect(heard).toEqual([standing(1)])
  })

  test('refuses what is no item’s id, and a call with no project open', () => {
    const { host } = make()
    expect(() => host.builds.on('../x', () => {})).toThrow('"../x" is not an item id')
    actions.reset()
    expect(() => host.builds.on('todo', () => {})).toThrow('No project is open.')
  })
})
