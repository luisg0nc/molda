import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Notice } from '../../shared/notice'
import { connectNotices, noticeActions, noticesStore } from './notices'

let hear: (notice: Notice) => void
const off = vi.fn()

beforeEach(() => {
  noticeActions.reset()
  vi.stubGlobal('window', { molda: { notices: { onNotice: (cb: (notice: Notice) => void) => ((hear = cb), off) } } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const shown = (): string[] => noticesStore.getState().shown.map((n) => n.id)

test('a notice is shown once for each id, however often it comes', () => {
  expect(connectNotices()).toBe(off)
  hear({ id: 'a', text: 'First' })
  hear({ id: 'a', text: 'First' })
  hear({ id: 'b', text: 'Second' })
  hear({ id: 'a', text: 'First' })
  expect(shown()).toEqual(['a', 'b'])
})

test('it stays until it is dismissed: no time takes it away', () => {
  vi.useFakeTimers()
  connectNotices()
  hear({ id: 'a', text: 'First' })
  hear({ id: 'b', text: 'Second' })
  vi.advanceTimersByTime(24 * 3_600_000)
  expect(shown()).toEqual(['a', 'b'])
  noticeActions.dismiss('a')
  expect(shown()).toEqual(['b'])
})

test('one that was dismissed does not come back, though main sends it again', () => {
  connectNotices()
  hear({ id: 'a', text: 'First' })
  noticeActions.dismiss('a')
  hear({ id: 'a', text: 'First' })
  expect(shown()).toEqual([])
})
