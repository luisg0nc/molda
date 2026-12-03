import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ExportItemView, ExportReport, ExportRow, UsualAnswer } from '../../shared/exports'
import { ALL, connectExportItem, connectExportPage, connectExports, exportActions, exportsStore } from './exports'

const report: ExportReport = { item: 'todo', saved: 'S1', name: 'Words', ok: true, words: 'Made 1.' }
const row = (build: number): ExportRow => ({ item: 'todo', toolkit: 'example', build, saved: [] })
const view = (build: number): ExportItemView => ({ item: 'todo', toolkit: 'example', build, exports: [], first: null, saved: [], sets: [] })

let changed: Set<(message: { projectId: string }) => void>
let pages: Array<(rows: ExportRow[]) => void>
let usuals: Array<(answer: UsualAnswer) => void>
const exports = {
  saved: vi.fn(async () => [{ id: 'S1', item: 'todo' }]),
  page: vi.fn(() => new Promise<ExportRow[]>((resolve) => pages.push(resolve))),
  item: vi.fn(async () => view(1)),
  usual: vi.fn(() => new Promise<UsualAnswer>((resolve) => usuals.push(resolve))),
  run: vi.fn(async () => [report]),
  keepUpToDate: vi.fn(async () => 'S1 is kept up to date.'),
  replaceAll: vi.fn(async (): Promise<ExportReport> => ({ ...report, ok: false, words: 'a and b and c', brief: '3 files are in the way.' })),
  remove: vi.fn(async () => {
    throw new Error('That set cannot be removed while its job runs.')
  }),
  onChange: (cb: (message: { projectId: string }) => void) => (changed.add(cb), () => void changed.delete(cb))
}
const change = (projectId = 'p1'): void => changed.forEach((cb) => cb({ projectId }))
const tick = (): Promise<unknown> => new Promise((done) => setTimeout(done, 0))

beforeEach(() => {
  changed = new Set()
  pages = []
  usuals = []
  vi.clearAllMocks()
  vi.stubGlobal('window', { molda: { exports, items: { onChange: () => () => {} } } })
})
afterEach(() => {
  exportActions.reset()
  vi.unstubAllGlobals()
})

test('what is saved is read at once, and again when main says it changed, of this project alone', async () => {
  const off = connectExports('p1')
  await tick()
  expect(exportsStore.getState().saved).toEqual([{ id: 'S1', item: 'todo' }])
  change('p2')
  change()
  expect(exports.saved).toHaveBeenCalledTimes(2)
  off()
  expect(exportsStore.getState().saved).toEqual([])
})

test("the page's rows are read by one ask at a time, and once more for all that changed meanwhile", async () => {
  const off = connectExportPage('p1')
  change()
  change()
  expect(exports.page).toHaveBeenCalledTimes(1)
  pages[0]!([row(1)])
  await tick()
  expect(exports.page).toHaveBeenCalledTimes(2)
  pages[1]!([row(2)])
  await tick()
  expect(exports.page).toHaveBeenCalledTimes(2)
  expect(exportsStore.getState().rows).toEqual([row(2)])
  off()
  expect(exportsStore.getState().rows).toBeNull()
})

test('the item under the table is read by itself, and put away with it', async () => {
  const off = connectExportItem('p1', 'todo')
  await tick()
  expect(exports.item).toHaveBeenCalledWith('p1', 'todo')
  expect(exportsStore.getState().detail).toEqual(view(1))
  off()
  expect(exportsStore.getState().detail).toBeNull()
})

test('the chosen item is kept while the page is left, for the run', () => {
  exportActions.choose('lid')
  connectExportPage('p1')()
  expect(exportsStore.getState().chosen).toBe('lid')
})

test('a usual export is asked once while it is on its way, and once more if asked again meanwhile', async () => {
  exportActions.seeUsual('p1', 'todo')
  exportActions.seeUsual('p1', 'todo')
  exportActions.seeUsual('p1', 'todo')
  expect(exports.usual).toHaveBeenCalledTimes(1)
  usuals[0]!({ build: 1, usual: null })
  await tick()
  expect(exports.usual).toHaveBeenCalledTimes(2)
  usuals[1]!({ build: 2, usual: null })
  await tick()
  expect(exports.usual).toHaveBeenCalledTimes(2)
  expect(exportsStore.getState().usual).toEqual({ todo: { build: 2, usual: null } })
})

test('an answer that comes after the project is left is nobody\'s', async () => {
  exportActions.seeUsual('p1', 'todo')
  exportActions.reset()
  usuals[0]!({ build: 1, usual: null })
  await tick()
  expect(exportsStore.getState().usual).toEqual({})
})

test('"Export" keeps what came of each and whose press it was, and its item is busy while it runs', async () => {
  const run = exportActions.run('p1', 'todo')
  expect(exportsStore.getState().busy).toEqual(['todo'])
  await run
  expect(exports.run).toHaveBeenCalledWith('p1', 'todo')
  expect(exportsStore.getState()).toMatchObject({ busy: [], reports: [report], ran: 'todo' })
  exportActions.closeReports()
  expect(exportsStore.getState().reports).toBeNull()
  await exportActions.run('p1', null)
  expect(exportsStore.getState().ran).toBe(ALL)
})

test('"Replace all" asks for the files it listed, and says what came of it in the shorter words', async () => {
  await exportActions.replaceAll('p1', 'S1', [{ name: 'a', seen: 'x' }])
  expect(exports.replaceAll).toHaveBeenCalledWith('p1', 'S1', [{ name: 'a', seen: 'x' }])
  expect(exportsStore.getState().said).toBe('3 files are in the way.')
})

test('what a switch came to is said, and what is refused is said in its words', async () => {
  await exportActions.keepUpToDate('p1', 'S1', true)
  expect(exportsStore.getState()).toMatchObject({ said: 'S1 is kept up to date.', problem: null })
  await exportActions.remove('p1', 'x')
  expect(exportsStore.getState()).toMatchObject({ said: null, problem: 'That set cannot be removed while its job runs.' })
})
