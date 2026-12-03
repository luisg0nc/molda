import type { Mark } from '@molda/sdk'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { connectMarks, markActions, marksStore } from './marks'
import { actions } from './store'

const lamp: ProjectInfo = { id: 'p1', dir: '/work/lamp', name: 'lamp' }
const desk: ProjectInfo = { id: 'p2', dir: '/work/desk', name: 'desk' }
const mark = (id: string, item = 'todo'): Mark => ({ id, item, kind: 'pin', note: '', status: 'draft', by: 'person', madeAt: '', anchor: { in: 'scene', ref: null, point: [0, 0, 0] } })
const asking = { item: 'todo', anchor: mark('1').anchor, note: '' }

let hear: (m: { projectId: string; marks: Mark[] }) => void
const off = vi.fn()
let asked: Array<{ id: string; answer: (marks: Mark[]) => void }>
const add = vi.fn(async (_id: string, _mark: unknown) => mark('2'))
const edit = vi.fn(async (_id: string, _mark: string, _note: string) => {})
const resolve = vi.fn(async (_id: string, _mark: string) => {})
const addOnRef = vi.fn(async (_id: string, _ref: string) => mark('7'))
let stop: (() => void) | undefined

beforeEach(() => {
  actions.reset()
  markActions.reset()
  asked = []
  for (const fn of [off, add, edit, resolve, addOnRef]) fn.mockClear()
  vi.stubGlobal('window', {
    molda: { marks: { onChange: (cb: typeof hear) => ((hear = cb), off), list: (id: string) => new Promise<Mark[]>((answer) => asked.push({ id, answer })), add, addOnRef, edit, resolve } }
  })
})
afterEach(() => {
  stop?.()
  stop = undefined
  vi.unstubAllGlobals()
})

const settled = () => new Promise((done) => setTimeout(done))

test('asks main for the marks of each project shown, and takes what main tells of that one alone', async () => {
  actions.openProject(lamp)
  stop = connectMarks()
  asked[0].answer([mark('1')])
  await settled()
  expect(markActions.all()).toEqual([mark('1')])
  hear({ projectId: 'p1', marks: [mark('1'), mark('2', 'ideas')] })
  hear({ projectId: 'p2', marks: [] })
  expect(markActions.all()).toHaveLength(2)
  expect(markActions.of('ideas')).toEqual([mark('2', 'ideas')])
  actions.openProject(desk)
  expect(markActions.all()).toEqual([])
  expect(asked.map((a) => a.id)).toEqual(['p1', 'p2'])
})

test('an answer older than what was heard since is let go', async () => {
  stop = connectMarks()
  actions.openProject(lamp)
  hear({ projectId: 'p1', marks: [mark('1')] })
  asked[0].answer([])
  await settled()
  expect(markActions.all()).toEqual([mark('1')])
})

test('tells those who listen of each change of the marks, and of no other change', () => {
  stop = connectMarks()
  actions.openProject(lamp)
  const heard: Mark[][] = []
  const quit = markActions.on((marks) => heard.push(marks))
  hear({ projectId: 'p1', marks: [mark('1')] })
  markActions.setTool('pin')
  quit()
  hear({ projectId: 'p1', marks: [] })
  expect(heard).toEqual([[mark('1')]])
})

test('the pin tool is held until it is put down, those who listen are told, and another project begins without it', () => {
  stop = connectMarks()
  actions.openProject(lamp)
  const heard: string[] = []
  const quit = markActions.onTool((tool) => heard.push(tool))
  expect(markActions.tool()).toBe('none')
  markActions.setTool('pin')
  markActions.setTool('pin')
  expect(markActions.tool()).toBe('pin')
  actions.openProject(desk)
  expect(markActions.tool()).toBe('none')
  quit()
  markActions.setTool('pin')
  expect(heard).toEqual(['pin', 'none'])
})

test('add asks main, and rejects with its words', async () => {
  stop = connectMarks()
  await expect(markActions.add(asking)).rejects.toThrow('No project is open.')
  actions.openProject(lamp)
  expect(await markActions.add(asking)).toEqual(mark('2'))
  expect(add).toHaveBeenCalledWith('p1', asking)
  add.mockRejectedValueOnce(new Error('There is no item "todo".'))
  await expect(markActions.add(asking)).rejects.toThrow('There is no item "todo".')
})

test("a pin of the person's, a note and a resolve that are refused are said to the person, until one is taken", async () => {
  stop = connectMarks()
  actions.openProject(lamp)
  add.mockRejectedValueOnce(new Error('A project holds at most 500 marks, and this one has them all.'))
  await markActions.pin(asking)
  expect(marksStore.getState().problem).toBe('A project holds at most 500 marks, and this one has them all.')
  await markActions.edit('1', 'a note')
  expect(edit).toHaveBeenCalledWith('p1', '1', 'a note')
  expect(marksStore.getState().problem).toBeNull()
  resolve.mockRejectedValueOnce(new Error('Mark #1 is resolved already.'))
  await markActions.resolve('1')
  expect(marksStore.getState().problem).toBe('Mark #1 is resolved already.')
  actions.openProject(desk)
  expect(marksStore.getState().problem).toBeNull()
})

test('what stops it stops hearing main and the window', () => {
  connectMarks()()
  expect(off).toHaveBeenCalled()
  actions.openProject(lamp)
  expect(asked).toEqual([])
})

test('a note pinned on a ref asks for its words once it is there, and one that is refused says why', async () => {
  actions.openProject(lamp)
  stop = connectMarks()
  await markActions.pinOnRef('todo/title')
  expect(addOnRef).toHaveBeenCalledWith('p1', 'todo/title')
  expect(marksStore.getState().toWrite).toBe('7')
  markActions.writing()
  expect(marksStore.getState().toWrite).toBeNull()
  addOnRef.mockRejectedValueOnce(new Error('No pin can be put there.'))
  await markActions.pinOnRef('todo/nowhere')
  expect(marksStore.getState()).toMatchObject({ toWrite: null, problem: 'No pin can be put there.' })
})
