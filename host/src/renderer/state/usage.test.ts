import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProjectUsage } from '../../shared/usage'
import { actions } from './store'
import { usageActions, usageStore } from './usage'

let asked: Array<{ id: string; answer: (u: ProjectUsage) => void }>

beforeEach(() => {
  asked = []
  vi.stubGlobal('window', { molda: { usage: { project: (id: string) => new Promise<ProjectUsage>((answer) => asked.push({ id, answer })) } } })
  actions.reset()
  usageActions.refresh()
})

afterEach(() => vi.unstubAllGlobals())

it("reads the open project's usage, and lets an older answer go", async () => {
  actions.openProject({ id: 'p1', dir: '/tmp/a', name: 'a' })
  usageActions.refresh()
  usageActions.refresh()
  asked[1]!.answer({ rows: [], median: 2 })
  asked[0]!.answer({ rows: [], median: 1 })
  await vi.waitFor(() => expect(usageStore.getState().usage?.median).toBe(2))
  actions.closeProject()
  usageActions.refresh()
  expect(usageStore.getState()).toMatchObject({ of: null, usage: null })
})

it('opens its view over the meter, on a conversation when a turn asks, and not for another project', () => {
  actions.openProject({ id: 'p1', dir: '/tmp/a', name: 'a' })
  usageActions.refresh()
  usageActions.show()
  expect(usageStore.getState().shown).toBe(true)
  usageActions.hide()
  usageActions.openConversation('c', 'prompt')
  usageActions.show()
  expect(usageStore.getState()).toMatchObject({ shown: true, conversation: 'c', lit: 'prompt' })
  actions.openProject({ id: 'p2', dir: '/tmp/b', name: 'b' })
  usageActions.refresh()
  expect(usageStore.getState()).toMatchObject({ shown: false, conversation: null, lit: null })
})
