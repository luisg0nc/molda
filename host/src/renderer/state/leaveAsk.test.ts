import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LeaveRequest } from '../../shared/builds'
import { connectLeaveAsk, leaveAskActions, leaveAskStore } from './leaveAsk'

let ask: (question: { id: number; kind: string; request: unknown }) => void
let answer: ReturnType<typeof vi.fn>
let heard: ReturnType<typeof vi.fn>
let off: ReturnType<typeof vi.fn>

const request = (more: Partial<LeaveRequest> = {}): LeaveRequest => ({
  label: 'solve is still building (solving, 50%). Quit and lose it?',
  lines: [],
  accept: 'Quit',
  cancel: 'Keep building',
  timeoutMs: 1000,
  ...more
})

beforeEach(() => {
  vi.useFakeTimers()
  answer = vi.fn()
  heard = vi.fn()
  off = vi.fn()
  vi.stubGlobal('window', { molda: { view: { answer, heard, onAsk: (cb: typeof ask) => ((ask = cb), off) } } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the question before a quit or a close loses a long build', () => {
  test('is held until the person answers, and answered once', () => {
    const stop = connectLeaveAsk()
    ask({ id: 4, kind: 'leave', request: request() })
    expect(leaveAskStore.getState().asked).toEqual({ id: 4, label: 'solve is still building (solving, 50%). Quit and lose it?', lines: [], accept: 'Quit', cancel: 'Keep building' })
    expect(answer).not.toHaveBeenCalled()
    leaveAskActions.answer(false)
    leaveAskActions.answer(true)
    expect(answer.mock.calls).toEqual([[4, { yes: false }]])
    expect(leaveAskStore.getState().asked).toBeNull()
    stop()
    expect(off).toHaveBeenCalled()
  })

  test('says at once that it has the question, and of no other kind', () => {
    const stop = connectLeaveAsk()
    ask({ id: 7, kind: 'leave', request: request() })
    expect(heard.mock.calls).toEqual([[7]])
    ask({ id: 8, kind: 'confirm', request: { projectId: 'p1', label: 'Make it?', lines: [], timeoutMs: 1000 } })
    expect(heard.mock.calls).toEqual([[7]])
    stop()
  })

  test('leaves the other questions main asks alone', () => {
    const stop = connectLeaveAsk()
    ask({ id: 1, kind: 'confirm', request: { projectId: 'p1', label: 'Make it?', lines: [], timeoutMs: 1000 } })
    expect(leaveAskStore.getState().asked).toBeNull()
    expect(answer).not.toHaveBeenCalled()
    stop()
  })

  test('goes once main has stopped waiting, and a newer one takes its place with a no to the one before', () => {
    const stop = connectLeaveAsk()
    ask({ id: 1, kind: 'leave', request: request() })
    ask({ id: 2, kind: 'leave', request: request({ accept: 'Close' }) })
    expect(answer.mock.calls).toEqual([[1, { yes: false }]])
    expect(leaveAskStore.getState().asked).toMatchObject({ id: 2, accept: 'Close' })
    vi.advanceTimersByTime(1000)
    expect(leaveAskStore.getState().asked).toBeNull()
    stop()
  })

  test('one that is open when it stops listening is answered no', () => {
    const stop = connectLeaveAsk()
    ask({ id: 3, kind: 'leave', request: request() })
    stop()
    expect(answer.mock.calls).toEqual([[3, { yes: false }]])
  })
})
