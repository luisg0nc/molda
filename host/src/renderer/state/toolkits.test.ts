import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AddResult, ToolkitDownload, ToolkitQuestion } from '../../shared/toolkits'
import { connectToolkits, toolkitActions, toolkitsStore } from './toolkits'

let download: (now: ToolkitDownload) => void
let change: () => void
let ask: (question: ToolkitQuestion) => void
let said: (line: { id: string; actionId: string; line: string; n: number }) => void
let offs: number
let toolkits: Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  toolkitActions.reset()
  offs = 0
  toolkits = {
    list: vi.fn(async () => [{ id: 'a' }]),
    check: vi.fn(async () => {}),
    add: vi.fn(async () => ({ ok: true, id: 'a' })),
    addFrom: vi.fn(async () => null),
    remove: vi.fn(async () => {}),
    removeOther: vi.fn(async () => {}),
    answer: vi.fn(),
    action: vi.fn(async () => {}),
    cancelAction: vi.fn(async () => {}),
    onChange: vi.fn((cb: () => void) => ((change = cb), () => offs++)),
    onActionLine: vi.fn((cb: typeof said) => ((said = cb), () => offs++)),
    onAsk: vi.fn((cb: (question: ToolkitQuestion) => void) => ((ask = cb), () => offs++)),
    onDownload: vi.fn((cb: (now: ToolkitDownload) => void) => ((download = cb), () => offs++)),
    cancelDownload: vi.fn(async () => {})
  }
  vi.stubGlobal('window', { molda: { toolkits } })
})
afterEach(() => vi.unstubAllGlobals())

const state = () => toolkitsStore.getState()
const settled = () => new Promise((done) => setTimeout(done, 0))

test('the list is read at once and after each change, until it is let go', async () => {
  const off = connectToolkits()
  await settled()
  expect(state().list).toEqual([{ id: 'a' }])
  toolkits.list!.mockResolvedValueOnce([])
  change()
  await settled()
  expect(state().list).toEqual([])
  off()
  expect(offs).toBe(4)
})

test('an answer that comes after a newer one is let go', async () => {
  let late!: (list: unknown) => void
  toolkits.list!.mockImplementationOnce(() => new Promise((done) => (late = done)))
  const first = toolkitActions.refresh()
  await toolkitActions.refresh()
  late([{ id: 'old' }])
  await first
  expect(state().list).toEqual([{ id: 'a' }])
})

const QUESTION: ToolkitQuestion = { ask: 7, id: 'kit', name: 'Kit', version: '1.0.0', from: '/tmp/kit', bytes: 12 }

test('the three ways of adding are asked of main as they are', async () => {
  await toolkitActions.add('folder')
  await toolkitActions.add('file')
  await toolkitActions.add({ url: 'https://example.test/kit.tgz' })
  expect(toolkits.add!.mock.calls).toEqual([['folder'], ['file'], [{ url: 'https://example.test/kit.tgz' }]])
})

test('the question main asks is held until the person answers it', () => {
  connectToolkits()
  ask(QUESTION)
  expect(state().asked).toEqual(QUESTION)
  toolkitActions.answer(true)
  expect(toolkits.answer).toHaveBeenCalledWith(7, true)
  expect(state().asked).toBeNull()
  toolkitActions.answer(true)
  expect(toolkits.answer).toHaveBeenCalledTimes(1)
})

test('while one is being added the room knows; why it was not is said until the next try', async () => {
  connectToolkits()
  let done!: (result: AddResult) => void
  toolkits.add!.mockImplementationOnce(() => new Promise((d) => (done = d)))
  const adding = toolkitActions.add('folder')
  expect(state().adding).toBe(true)
  ask(QUESTION)
  done({ ok: false, problem: 'kit 1.0.0 is already added.' })
  expect(await adding).toEqual({ ok: false, problem: 'kit 1.0.0 is already added.' })
  expect(state()).toMatchObject({ adding: false, asked: null, problem: 'kit 1.0.0 is already added.' })
  // Cancelled: nothing to say, and what was said is gone.
  expect(await toolkitActions.addFrom({ file: '/tmp/kit.tgz' })).toBeNull()
  expect(toolkits.addFrom).toHaveBeenCalledWith({ file: '/tmp/kit.tgz' })
  expect(state().problem).toBeNull()
})

test('a copy that is not in use is removed by its toolkit and its folder, and why not is said', async () => {
  await toolkitActions.removeOther('kit', '/tmp/added/kit-old')
  expect(toolkits.removeOther).toHaveBeenCalledWith('kit', '/tmp/added/kit-old')
  toolkits.removeOther!.mockRejectedValueOnce(new Error('no'))
  await toolkitActions.removeOther('kit', '/tmp/added/kit-old')
  expect(state().problem).toBe('no')
})

test('what main refuses is said in its words', async () => {
  toolkits.remove!.mockRejectedValueOnce(new Error('Own comes with MOLDA and cannot be removed.'))
  await toolkitActions.remove('own')
  expect(state().problem).toBe('Own comes with MOLDA and cannot be removed.')
  await toolkitActions.check('own')
  expect(toolkits.check).toHaveBeenCalledWith('own')
  toolkits.add!.mockRejectedValueOnce(new Error('no'))
  expect(await toolkitActions.add('folder')).toBeUndefined()
  expect(state()).toMatchObject({ adding: false, problem: 'no' })
})

const coming = (id: number, bytes: number): ToolkitDownload => ({ download: id, from: 'https://example.test/kit.tgz', bytes })

test('a download is held as main tells it, until it is over', () => {
  connectToolkits()
  download(coming(1, 0))
  download(coming(1, 500))
  expect(state().downloading).toEqual(coming(1, 500))
  // The end of another is not this one's.
  download({ download: 9, over: true })
  expect(state().downloading).toEqual(coming(1, 500))
  download({ download: 1, over: true })
  expect(state().downloading).toBeNull()
})

test('Cancel frees the room at once, and nothing the cancelled one says after is heard', async () => {
  connectToolkits()
  const done: Array<(result: AddResult | null) => void> = []
  toolkits.add!.mockImplementation(() => new Promise((d) => done.push(d)))
  const first = toolkitActions.add({ url: 'https://example.test/kit.tgz' })
  download(coming(1, 10))
  toolkitActions.cancelDownload()
  expect(toolkits.cancelDownload).toHaveBeenCalledExactlyOnceWith(1)
  expect(state()).toMatchObject({ adding: false, downloading: null, problem: null })
  // What was on its way when it was cancelled.
  download(coming(1, 20))
  expect(state().downloading).toBeNull()

  void toolkitActions.add('folder')
  ask(QUESTION)
  // The cancelled one ends only now: the one under way keeps its question.
  done[0]!({ ok: false, problem: 'too late' })
  await first
  expect(state()).toMatchObject({ adding: true, asked: QUESTION, problem: null })
  download(coming(2, 0))
  expect(state().downloading).toEqual(coming(2, 0))
})

test('with no download there is nothing to cancel', () => {
  toolkitActions.cancelDownload()
  expect(toolkits.cancelDownload).not.toHaveBeenCalled()
})

const working = (lines: string[], count = lines.length) => [{ id: 'a', action: { id: 'make', check: 'b', running: true, said: count, lines } }]
const lines = () => state().list![0].action!.lines
const line = (n: number, text = `line ${n}`) => said({ id: 'a', actionId: 'make', line: text, n })

test("an action's lines are added as main says them", async () => {
  toolkits.list!.mockResolvedValue(working(['line 1']))
  connectToolkits()
  await settled()
  line(2)
  line(3)
  expect(lines()).toEqual(['line 1', 'line 2', 'line 3'])
  // One the list already holds.
  line(3)
  expect(lines()).toHaveLength(3)
  expect(toolkits.list).toHaveBeenCalledTimes(1)
})

test('no more than 200 of them are held', async () => {
  toolkits.list!.mockResolvedValue(working([]))
  connectToolkits()
  await settled()
  for (let n = 1; n <= 230; n++) line(n)
  expect(lines()).toHaveLength(200)
  expect(lines()[0]).toBe('line 31')
})

test('a line the list cannot take, as one that skips some, has the list read again', async () => {
  toolkits.list!.mockResolvedValue(working(['line 1']))
  connectToolkits()
  await settled()
  toolkits.list!.mockResolvedValue(working(['line 1', 'line 2', 'line 3']))
  line(3)
  await settled()
  expect(lines()).toEqual(['line 1', 'line 2', 'line 3'])
})

test('a line said while the list is being read is not lost to an answer made before it', async () => {
  toolkits.list!.mockResolvedValue(working([]))
  connectToolkits()
  await settled()
  let late!: (list: unknown) => void
  toolkits.list!.mockImplementationOnce(() => new Promise((done) => (late = done)))
  change()
  toolkits.list!.mockResolvedValue(working(['line 1']))
  line(1)
  late(working([]))
  await settled()
  expect(lines()).toEqual(['line 1'])
})

test("a button and its Cancel are main's to act on, and a refusal is said", async () => {
  await toolkitActions.action('a', 'make')
  await toolkitActions.cancelAction('a')
  expect(toolkits.action).toHaveBeenCalledWith('a', 'make')
  expect(toolkits.cancelAction).toHaveBeenCalledWith('a')
  toolkits.action!.mockRejectedValueOnce(new Error('There is no action "make" to run.'))
  await toolkitActions.action('a', 'make')
  expect(state().problem).toBe('There is no action "make" to run.')
})
