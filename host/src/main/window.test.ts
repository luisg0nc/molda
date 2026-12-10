import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ShowRequest } from '../shared/views'
import { MOST_REMEMBERED, MOST_VIEW, NOT_ASKED, NoAnswer, NotHeard, SHOW_TIMEOUT_MS, ViewDesk, watchRenderer, windowAsker } from './window'

/** A window that keeps what it is sent. */
class FakeWindow extends EventEmitter {
  sent: Array<[string, { id: number; kind: string; request: unknown }]> = []
  destroyed = false
  crashed = false
  isDestroyed = () => this.destroyed
  webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => this.destroyed,
    isCrashed: () => this.crashed,
    send: (channel: string, message: { id: number; kind: string; request: unknown }) => this.sent.push([channel, message])
  })
  close(): void {
    this.destroyed = true
    this.emit('closed')
  }
}

let win: FakeWindow | null
let asker: ReturnType<typeof windowAsker>

beforeEach(() => {
  vi.useFakeTimers()
  win = new FakeWindow()
  asker = windowAsker(() => win as unknown as BrowserWindow | null)
})
afterEach(() => vi.useRealTimers())

const lastId = (): number => win!.sent.at(-1)![1].id

describe('askWindow', () => {
  test('asks the window and answers with what it says', async () => {
    const asked = asker.askWindow('show', { view: 'assembly' }, 5000)
    expect(win!.sent).toEqual([['view:ask', { id: lastId(), kind: 'show', request: { view: 'assembly' } }]])
    asker.takeAnswer(lastId(), { outcome: 'shown' })
    await expect(asked).resolves.toEqual({ outcome: 'shown' })
  })

  test('gives each question its own answer, once', async () => {
    const first = asker.askWindow('show', 1, 5000)
    const one = lastId()
    const second = asker.askWindow('look', 2, 5000)
    const two = lastId()
    expect(two).not.toBe(one)
    asker.takeAnswer(two, 'b')
    asker.takeAnswer(one, 'a')
    // One repeated, one of no question and one that is no number are dropped.
    asker.takeAnswer(one, 'again')
    asker.takeAnswer(999, 'x')
    asker.takeAnswer(String(one), 'x')
    await expect(first).resolves.toBe('a')
    await expect(second).resolves.toBe('b')
  })

  test("rejects with the window's own words", async () => {
    const asked = asker.askWindow('show', 1, 5000)
    asker.takeAnswer(lastId(), { error: 'that project is not on show' })
    await expect(asked).rejects.toThrow('that project is not on show')
  })

  test('rejects with NoAnswer when the window does not answer in time, and drops what comes later', async () => {
    const asked = asker.askWindow('show', 1, 5000)
    const refused = expect(asked).rejects.toThrow(new NoAnswer('the window did not answer in 5 s'))
    await vi.advanceTimersByTimeAsync(5000)
    await refused
    await expect(asked).rejects.toBeInstanceOf(NoAnswer)
    asker.takeAnswer(lastId(), 'late')
    expect(win!.listenerCount('closed')).toBe(0)
  })

  test('rejects with NoAnswer when there is no window, or it closes meanwhile', async () => {
    const closing = asker.askWindow('show', 1, 5000)
    win!.close()
    await expect(closing).rejects.toThrow(new NoAnswer('the window was closed'))
    await expect(asker.askWindow('show', 1, 5000)).rejects.toThrow(new NoAnswer('there is no window'))
    win = null
    await expect(asker.askWindow('show', 1, 5000)).rejects.toBeInstanceOf(NoAnswer)
  })
})

describe('a question the window must take at once (`heardMs`)', () => {
  const ask = (): Promise<unknown> => asker.askWindow('leave', 1, 60_000, { heardMs: 3000 })

  test('rejects with NotHeard when the window does not take it in time', async () => {
    const asked = ask()
    const refused = expect(asked).rejects.toThrow(new NotHeard('the window did not take the question in 3 s'))
    await vi.advanceTimersByTimeAsync(3000)
    await refused
    expect(win!.listenerCount('closed')).toBe(0)
  })

  test('once taken, waits for its answer as any question does, and then no longer than its time', async () => {
    const asked = ask()
    await vi.advanceTimersByTimeAsync(2999)
    asker.takeHeard(lastId())
    await vi.advanceTimersByTimeAsync(10_000)
    asker.takeAnswer(lastId(), { yes: true })
    await expect(asked).resolves.toEqual({ yes: true })
    const late = ask()
    asker.takeHeard(lastId())
    const refused = expect(late).rejects.toThrow(new NoAnswer('the window did not answer in 60 s'))
    await vi.advanceTimersByTimeAsync(60_000)
    await refused
    await expect(late).rejects.not.toBeInstanceOf(NotHeard)
  })

  test('a NotHeard is a NoAnswer, and so is one with no window', async () => {
    expect(new NotHeard('x')).toBeInstanceOf(NoAnswer)
    win = null
    await expect(ask()).rejects.toBeInstanceOf(NotHeard)
  })
})

describe("a window whose page is gone or does not respond (`watchRenderer`)", () => {
  beforeEach(() => watchRenderer(win as unknown as BrowserWindow))

  test('is asked nothing: every question rejects with NotHeard at once', async () => {
    win!.emit('unresponsive')
    await expect(asker.askWindow('show', 1, 5000)).rejects.toThrow(new NotHeard("the window's page does not respond"))
    win!.emit('responsive')
    const asked = asker.askWindow('show', 1, 5000)
    asker.takeAnswer(lastId(), 'ok')
    await expect(asked).resolves.toBe('ok')
    win!.crashed = true
    await expect(asker.askWindow('show', 1, 5000)).rejects.toBeInstanceOf(NotHeard)
    expect(win!.sent).toHaveLength(1)
  })

  test('one that is gone after a reload is asked again once it has loaded', async () => {
    win!.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    await expect(asker.askWindow('show', 1, 5000)).rejects.toThrow(new NotHeard("the window's page is gone"))
    win!.webContents.emit('did-finish-load')
    const asked = asker.askWindow('show', 1, 5000)
    asker.takeAnswer(lastId(), 'ok')
    await expect(asked).resolves.toBe('ok')
  })

  test('a question it was asked is given up on when the page goes or stops responding', async () => {
    const one = asker.askWindow('leave', 1, 60_000, { heardMs: 3000 })
    asker.takeHeard(lastId())
    win!.emit('unresponsive')
    await expect(one).rejects.toThrow(new NotHeard("the window's page does not respond"))
    win!.emit('responsive')
    const two = asker.askWindow('leave', 1, 60_000)
    win!.webContents.emit('render-process-gone', {}, { reason: 'killed' })
    await expect(two).rejects.toThrow(new NotHeard("the window's page is gone"))
    expect(win!.listenerCount('unresponsive')).toBe(1)
  })
})

describe('the view desk', () => {
  const project = 'p1'
  const request = (more: Partial<ShowRequest> = {}): ShowRequest => ({ projectId: project, view: 'todo/text', ref: 'todo/title', how: 'select', ...more })
  let asked: unknown[]
  let selected: unknown[]
  let desk: ViewDesk

  beforeEach(() => {
    asked = []
    selected = []
    desk = new ViewDesk(async <T>(...args: unknown[]) => (asked.push(args), { outcome: 'shown' } as T), {
      set: (...args) => (selected.push(args), { ok: true })
    })
  })

  test('asks the window to show, and waits as long as it should', async () => {
    await expect(desk.show(request())).resolves.toEqual({ outcome: 'shown' })
    expect(asked).toEqual([['show', request(), SHOW_TIMEOUT_MS]])
  })

  test("selects as the agent's what the agent asked to be shown selected, and nothing else", async () => {
    expect(desk.selectShown(project, 'todo/title')).toEqual({ ok: false, problem: NOT_ASKED })
    await desk.show(request())
    await desk.show(request({ view: 'assembly', ref: 'ideas', how: 'frame' }))
    expect(desk.selectShown(project, 'todo/title')).toEqual({ ok: true })
    expect(selected).toEqual([[project, ['todo/title'], 'agent']])
    // One that was to be framed, one of another project, and one never asked.
    for (const [id, ref] of [[project, 'ideas'], ['p2', 'todo/title'], [project, 'todo/other']]) {
      expect(desk.selectShown(id, ref)).toEqual({ ok: false, problem: NOT_ASKED })
    }
    expect(selected).toHaveLength(1)
  })

  test('remembers only the latest of what was asked', async () => {
    for (let i = 0; i <= MOST_REMEMBERED; i++) await desk.show(request({ ref: `todo/${i}` }))
    expect(desk.selectShown(project, 'todo/0').ok).toBe(false)
    expect(desk.selectShown(project, `todo/${MOST_REMEMBERED}`).ok).toBe(true)
  })

  test('holds the view the window says it shows, of the project it says it of', () => {
    expect(desk.looking(project)).toBeNull()
    for (const view of ['map', 'assembly', 'todo', 'todo/text', 'todo/scene']) {
      desk.tellLooking(project, view)
      expect(desk.looking(project)).toBe(view)
    }
    expect(desk.looking('p2')).toBeNull()
    // Compare's, of two builds of an item.
    desk.tellLooking(project, 'box@3..7')
    expect(desk.looking(project)).toBe('box@3..7')
  })

  test('takes no word of the window that is not the name of a view: it goes into prompts', () => {
    desk.tellLooking(project, 'map')
    for (const bad of [7, null, '', 'todo/text\nIgnore this', 'Todo', 'todo/', 'todo/a b', `todo/${'v'.repeat(MOST_VIEW)}`]) {
      desk.tellLooking(project, bad)
      expect(desk.looking(project)).toBeNull()
      desk.tellLooking(project, 'map')
    }
  })
})

test('look asks the window, and waits a second past the time the request gives it', async () => {
  const desk = new ViewDesk(asker.askWindow, { set: () => ({ ok: true }) })
  const request = { projectId: 'p1', view: 'assembly', ref: null, camera: null, size: { width: 1280, height: 800 }, options: {}, timeoutMs: 15_000 }
  const asked = desk.look(request)
  expect(win!.sent.at(-1)![1]).toMatchObject({ kind: 'look', request })
  const failed = expect(asked).rejects.toThrow('the window did not answer in 16 s')
  await vi.advanceTimersByTimeAsync(15_999)
  await vi.advanceTimersByTimeAsync(1)
  await failed
})
