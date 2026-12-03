import type { Selection } from '@molda/sdk'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { connectSelection, selectionActions, selectionStore } from './selection'
import { actions } from './store'

const lamp: ProjectInfo = { id: 'p1', dir: '/work/lamp', name: 'lamp' }
const desk: ProjectInfo = { id: 'p2', dir: '/work/desk', name: 'desk' }
const nothing: Selection = { refs: [], from: 'person' }
const box: Selection = { refs: ['box'], from: 'scene' }

let hear: (m: { projectId: string; selection: Selection }) => void
const off = vi.fn()
/** What main was asked for, with what answers each. */
let asked: Array<{ id: string; answer: (s: Selection) => void }>
const set = vi.fn(async (_id: string, _refs: string[], _from: string) => ({ ok: true as const }))
let stop: (() => void) | undefined

beforeEach(() => {
  actions.reset()
  selectionActions.reset()
  asked = []
  set.mockClear()
  off.mockClear()
  vi.stubGlobal('window', {
    molda: {
      selection: {
        onChange: (cb: typeof hear) => ((hear = cb), off),
        get: (id: string) => new Promise<Selection>((answer) => asked.push({ id, answer })),
        set
      }
    }
  })
})
afterEach(() => {
  stop?.()
  stop = undefined
  vi.unstubAllGlobals()
})

const settled = () => new Promise((done) => setTimeout(done))

test('asks main for the selection of the project on show, from the start and with each other one', async () => {
  actions.openProject(lamp)
  stop = connectSelection()
  asked[0].answer(box)
  await settled()
  expect(selectionActions.get()).toEqual(box)
  actions.openProject(desk)
  // What was selected in the one that is left is not this one's.
  expect(selectionActions.get()).toEqual(nothing)
  expect(asked.map((a) => a.id)).toEqual(['p1', 'p2'])
})

test('with no project nothing is asked and nothing is selected', () => {
  stop = connectSelection()
  expect(asked).toEqual([])
  expect(selectionActions.get()).toEqual(nothing)
})

test("takes what main tells of the project on show, and nothing of another's", () => {
  stop = connectSelection()
  actions.openProject(lamp)
  hear({ projectId: 'p1', selection: box })
  expect(selectionStore.getState().selection).toEqual(box)
  hear({ projectId: 'p2', selection: { refs: ['lid'], from: 'agent' } })
  expect(selectionStore.getState().selection).toEqual(box)
})

test('an answer older than what was heard since, or of a project that was left, is let go', async () => {
  stop = connectSelection()
  actions.openProject(lamp)
  hear({ projectId: 'p1', selection: box })
  asked[0].answer(nothing)
  await settled()
  expect(selectionActions.get()).toEqual(box)
  actions.openProject(desk)
  actions.openProject(lamp)
  asked[1].answer({ refs: ['desk-thing'], from: 'agent' })
  await settled()
  expect(selectionActions.get()).toEqual(nothing)
})

test('tells those who listen of each change, and no one who has stopped', () => {
  stop = connectSelection()
  actions.openProject(lamp)
  const heard: Selection[] = []
  const quit = selectionActions.on((s) => heard.push(s))
  hear({ projectId: 'p1', selection: box })
  // The window changing for another reason tells nothing.
  actions.notice('x')
  quit()
  hear({ projectId: 'p1', selection: nothing })
  expect(heard).toEqual([box])
})

test('setting asks main, which tells what came of it; the store does not guess', async () => {
  stop = connectSelection()
  actions.openProject(lamp)
  expect(await selectionActions.set(['box/a'], 'view:box/text')).toEqual({ ok: true })
  expect(set).toHaveBeenCalledWith('p1', ['box/a'], 'view:box/text', undefined)
  // With the build the window drew where they were picked.
  await selectionActions.set(['box/a'], 'scene', { box: 4 })
  expect(set).toHaveBeenLastCalledWith('p1', ['box/a'], 'scene', { box: 4 })
  expect(selectionActions.get()).toEqual(nothing)
})

test("setting with no project, or when the call fails, answers why", async () => {
  stop = connectSelection()
  expect(await selectionActions.set([], 'scene')).toEqual({ ok: false, problem: 'No project is open.' })
  expect(set).not.toHaveBeenCalled()
  actions.openProject(lamp)
  set.mockRejectedValueOnce(new Error('not heard'))
  expect(await selectionActions.set(['box'], 'scene')).toEqual({ ok: false, problem: 'not heard' })
})

test('what stops it stops hearing main and the window', () => {
  connectSelection()()
  expect(off).toHaveBeenCalled()
  actions.openProject(lamp)
  expect(asked).toEqual([])
})
