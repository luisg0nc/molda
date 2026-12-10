import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { MAX_BODY_BYTES } from '../shared/uiBody'
import { asker, pressedIn } from './toolkits/asker'
import { CALL_TIMEOUT_MS, UiCalls } from './uiCalls'

const lamp: ProjectInfo = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }

let open: ProjectInfo | null
let calls: UiCalls

beforeEach(() => {
  open = lamp
  calls = new UiCalls({ name: (id) => (id === 'kit' ? 'Kit' : id), project: () => open })
})
afterEach(() => vi.useRealTimers())

describe('what a toolkit UI asks of its main side', () => {
  test('reaches the handler of the op, with the body and the open project, and its answer comes back', async () => {
    const handler = vi.fn(async (body: unknown) => ({ got: body }))
    calls.handle('kit', 'read', handler)
    expect(await calls.call('kit', 'read', { item: 'todo' })).toEqual({ ok: true, value: { got: { item: 'todo' } } })
    expect(handler).toHaveBeenCalledWith({ item: 'todo' }, { project: lamp })
    open = null
    await calls.call('kit', 'read', undefined)
    expect(handler).toHaveBeenLastCalledWith(undefined, { project: null })
  })

  test('is refused for an op no handler has, of this toolkit or another', async () => {
    calls.handle('other', 'read', () => 1)
    expect(await calls.call('kit', 'read', null)).toEqual({ ok: false, problem: 'Kit has no "read"' })
    expect(await calls.call('nobody', 'read', null)).toEqual({ ok: false, problem: 'nobody has no "read"' })
  })

  test('takes one handler for an op, and none that is no function or has no name', () => {
    calls.handle('kit', 'read', () => 1)
    expect(() => calls.handle('kit', 'read', () => 2)).toThrow('ui.handle is called once for "read"')
    expect(() => calls.handle('kit', '', () => 2)).toThrow(/an op is a name/)
    expect(() => calls.handle('kit', 'write', 'no' as never)).toThrow(/a function/)
    expect(() => calls.handle('other', 'read', () => 2)).not.toThrow()
  })

  test("marks the handler's run as the person's, in this toolkit's UI, and as a press only when the window said so", async () => {
    const seen: unknown[] = []
    let later: () => unknown = () => null
    calls.handle('kit', 'apply', async () => {
      seen.push(asker())
      await new Promise((resolve) => setTimeout(resolve, 1))
      // Still the call's after an await and a timer it waits for.
      seen.push(pressedIn('kit'), pressedIn('other'))
      later = () => [asker(), pressedIn('kit')]
    })
    await calls.call('kit', 'apply', null, true)
    await calls.call('kit', 'apply', null)
    await calls.call('kit', 'apply', null, 'yes')
    expect(seen).toEqual([
      { by: 'person', toolkit: 'kit', pressed: true },
      true,
      false,
      { by: 'person', toolkit: 'kit' },
      false,
      false,
      { by: 'person', toolkit: 'kit' },
      false,
      false
    ])
    // What the handler left behind is nobody's.
    expect(later()).toEqual([null, false])
  })

  test('the press ends when the window has been told the answer did not come; the call stays the person\'s', async () => {
    vi.useFakeTimers()
    let go: () => void = () => {}
    const seen: unknown[] = []
    calls.handle('kit', 'slow', async () => {
      seen.push(pressedIn('kit'))
      await new Promise<void>((resolve) => (go = resolve))
      seen.push(pressedIn('kit'), asker())
    })
    const answer = calls.call('kit', 'slow', null, true)
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS)
    expect(await answer).toEqual({ ok: false, problem: 'Kit did not answer "slow" in 30 s' })
    go()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual([true, false, { by: 'person', toolkit: 'kit' }])
    vi.useRealTimers()
  })

  test("answers a handler's throw with its message", async () => {
    calls.handle('kit', 'read', () => {
      throw new Error('the note is gone')
    })
    calls.handle('kit', 'later', async () => Promise.reject(new Error('later still')))
    expect(await calls.call('kit', 'read', null)).toEqual({ ok: false, problem: 'the note is gone' })
    expect(await calls.call('kit', 'later', null)).toEqual({ ok: false, problem: 'later still' })
  })

  test('is refused when the handler has not answered in 30 s', async () => {
    vi.useFakeTimers()
    calls.handle('kit', 'slow', () => new Promise(() => {}))
    let answer: unknown
    void calls.call('kit', 'slow', null).then((a) => (answer = a))
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS - 1)
    expect(answer).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(CALL_TIMEOUT_MS).toBe(30_000)
    expect(answer).toEqual({ ok: false, problem: 'Kit did not answer "slow" in 30 s' })
  })

  test('is refused when the body is not JSON or is over 4 MB, and the handler is not run', async () => {
    const handler = vi.fn()
    calls.handle('kit', 'read', handler)
    expect(MAX_BODY_BYTES).toBe(4 * 1024 * 1024)
    expect(await calls.call('kit', 'read', 'x'.repeat(5 * 1024 * 1024))).toEqual({ ok: false, problem: 'the body is over 4 MB' })
    expect(await calls.call('kit', 'read', { n: 1n })).toEqual({ ok: false, problem: 'the body is not JSON' })
    expect(handler).not.toHaveBeenCalled()
  })

  test('is refused when the answer is not JSON or is over 4 MB; no answer is an answer', async () => {
    calls.handle('kit', 'big', () => 'x'.repeat(MAX_BODY_BYTES))
    calls.handle('kit', 'odd', () => () => {})
    calls.handle('kit', 'none', () => {})
    expect(await calls.call('kit', 'big', null)).toEqual({ ok: false, problem: 'Kit answered "big" with what cannot be passed on: it is over 4 MB' })
    expect(await calls.call('kit', 'odd', null)).toEqual({ ok: false, problem: 'Kit answered "odd" with what cannot be passed on: it is not JSON' })
    expect(await calls.call('kit', 'none', null)).toEqual({ ok: true, value: undefined })
  })

  test('takes no op that is not a string', async () => {
    expect(await calls.call('kit', 7 as never, null)).toEqual({ ok: false, problem: 'Kit has no "7"' })
  })

  test("is no longer answered once the toolkit's handlers are taken away", async () => {
    calls.handle('kit', 'read', () => 1)
    calls.handle('other', 'read', () => 2)
    calls.remove('kit')
    expect(await calls.call('kit', 'read', null)).toEqual({ ok: false, problem: 'Kit has no "read"' })
    expect(await calls.call('other', 'read', null)).toEqual({ ok: true, value: 2 })
  })
})

describe('what a toolkit sends its UI', () => {
  test('is passed on with the id, the event and the body as JSON carries it', () => {
    const heard: unknown[] = []
    const off = calls.onSend((m) => heard.push(m))
    calls.send('kit', 'built', { at: new Date(0), skipped: undefined })
    calls.send('kit', 'done')
    expect(heard).toEqual([
      { id: 'kit', event: 'built', body: { at: '1970-01-01T00:00:00.000Z' } },
      { id: 'kit', event: 'done', body: undefined }
    ])
    off()
    calls.send('kit', 'built')
    expect(heard).toHaveLength(2)
  })

  test('is refused to the toolkit when it cannot be passed on', () => {
    const heard = vi.fn()
    calls.onSend(heard)
    expect(() => calls.send('kit', 'built', 'x'.repeat(MAX_BODY_BYTES))).toThrow('the body is over 4 MB')
    expect(() => calls.send('kit', 'built', Symbol('no'))).toThrow('the body is not JSON')
    expect(() => calls.send('kit', '')).toThrow(/an event is a name/)
    expect(heard).not.toHaveBeenCalled()
  })

  test('reaches the other listeners when one throws', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard = vi.fn()
    calls.onSend(() => {
      throw new Error('no')
    })
    calls.onSend(heard)
    calls.send('kit', 'built')
    expect(heard).toHaveBeenCalled()
    quiet.mockRestore()
  })
})
