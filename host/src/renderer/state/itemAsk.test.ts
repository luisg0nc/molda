import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ConfirmItemRequest } from '../../shared/items'
import { connectItemAsk, itemAskActions, itemAskStore } from './itemAsk'

let ask: (question: { id: number; kind: string; request: unknown }) => void
let answer: ReturnType<typeof vi.fn>
let off: ReturnType<typeof vi.fn>

const request = (more: Partial<ConfirmItemRequest> = {}): ConfirmItemRequest => ({
  projectId: 'p1', label: 'Make a new Note?', lines: ['Id: note-1'], timeoutMs: 1000, ...more
})

beforeEach(() => {
  vi.useFakeTimers()
  answer = vi.fn()
  off = vi.fn()
  vi.stubGlobal('window', { molda: { view: { answer, onAsk: (cb: typeof ask) => ((ask = cb), off) } } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the question before an item a toolkit’s UI asked for', () => {
  test('is held until the person answers, and answered once', () => {
    const stop = connectItemAsk('p1')
    ask({ id: 4, kind: 'confirm', request: request() })
    expect(itemAskStore.getState().asked).toEqual({ id: 4, label: 'Make a new Note?', lines: ['Id: note-1'] })
    expect(answer).not.toHaveBeenCalled()
    itemAskActions.answer(true)
    itemAskActions.answer(true)
    expect(answer.mock.calls).toEqual([[4, { yes: true }]])
    expect(itemAskStore.getState().asked).toBeNull()
    stop()
    expect(off).toHaveBeenCalled()
    expect(answer).toHaveBeenCalledTimes(1)
  })

  test('leaves what main asks of others alone', () => {
    const stop = connectItemAsk('p1')
    ask({ id: 1, kind: 'look', request: {} })
    ask({ id: 2, kind: 'show', request: {} })
    expect(itemAskStore.getState().asked).toBeNull()
    stop()
    expect(answer).not.toHaveBeenCalled()
  })

  test('is a no when the project is left, and when it is of another project', () => {
    const stop = connectItemAsk('p1')
    ask({ id: 1, kind: 'confirm', request: request({ projectId: 'p2' }) })
    ask({ id: 2, kind: 'confirm', request: request() })
    stop()
    expect(answer.mock.calls).toEqual([[1, { yes: false }], [2, { yes: false }]])
    expect(itemAskStore.getState().asked).toBeNull()
  })

  test('goes once main has stopped waiting for it, and a later one is a question of its own', () => {
    const stop = connectItemAsk('p1')
    ask({ id: 1, kind: 'confirm', request: request() })
    vi.advanceTimersByTime(1000)
    expect(itemAskStore.getState().asked).toBeNull()
    ask({ id: 2, kind: 'confirm', request: request({ timeoutMs: 5000 }) })
    vi.advanceTimersByTime(1000)
    expect(itemAskStore.getState().asked?.id).toBe(2)
    itemAskActions.answer(false)
    expect(answer.mock.calls.at(-1)).toEqual([2, { yes: false }])
    stop()
  })
})
