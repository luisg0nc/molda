import { expect, test, vi } from 'vitest'
import type { LibrarySearched } from '../../shared/library'
import { newestSearch, searchingOf } from './library'

function later<T>(): { promise: Promise<T>; resolve(value: T): void; reject(e: unknown): void } {
  let resolve!: (value: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}
const answered = (...ids: string[]): LibrarySearched => ({ ok: true, entries: ids.map((id) => ({ id, name: id, line: '' })), more: 0 })
const flush = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

test('the person types fast: only the newest query\'s answer is drawn, and the older one that arrives late is dropped', async () => {
  const slow = later<LibrarySearched>()
  const fast = later<LibrarySearched>()
  const asked = [slow, fast]
  const shown: Array<[string, string[]]> = []
  const searcher = newestSearch(
    () => asked.shift()!.promise,
    (answer, query) => shown.push([query, answer.ok ? answer.entries.map((one) => one.id) : []])
  )
  searcher.search('is')
  searcher.search('iso')
  fast.resolve(answered('iso-4762'))
  await flush()
  // The older one answers last.
  slow.resolve(answered('is-something-else'))
  await flush()
  expect(shown).toEqual([['iso', ['iso-4762']]])
})

test('an older answer is dropped even when it comes first', async () => {
  const one = later<LibrarySearched>()
  const two = later<LibrarySearched>()
  const asked = [one, two]
  const show = vi.fn()
  const searcher = newestSearch(() => asked.shift()!.promise, show)
  searcher.search('a')
  searcher.search('ab')
  one.resolve(answered('a'))
  await flush()
  expect(show).not.toHaveBeenCalled()
  two.resolve(answered('ab'))
  await flush()
  expect(show).toHaveBeenCalledTimes(1)
})

test("one library's answer is never shown as another's: until the other answers, nothing is", () => {
  const found = { toolkit: 'a', library: 'stock', query: 'x', answer: answered('a-1') }
  expect(searchingOf(found, 'a', 'stock', 'x')).toEqual({ query: 'x', answer: answered('a-1') })
  // As the person types on in the one library, what it last answered stays until it answers again.
  expect(searchingOf(found, 'a', 'stock', 'xy')).toEqual({ query: 'x', answer: answered('a-1') })
  expect(searchingOf(found, 'b', 'stock', 'x')).toEqual({ query: null, answer: null })
  expect(searchingOf(found, 'a', 'sheets', 'x')).toEqual({ query: null, answer: null })
  expect(searchingOf(found, 'a', 'stock', null)).toEqual({ query: null, answer: null })
  expect(searchingOf(null, 'a', 'stock', 'x')).toEqual({ query: null, answer: null })
})

test('what main says was replaced by a newer search is never drawn', async () => {
  const show = vi.fn()
  const searcher = newestSearch(async () => ({ ok: false, why: 'replaced' }), show)
  searcher.search('a')
  await flush()
  expect(show).not.toHaveBeenCalled()
})

test('a library that is not ready is drawn as that, with the reason', async () => {
  const show = vi.fn()
  const searcher = newestSearch(async () => ({ ok: false, why: 'not-ready', words: 'The catalogue was not found.' }), show)
  searcher.search('a')
  await flush()
  expect(show).toHaveBeenCalledWith({ ok: false, why: 'not-ready', words: 'The catalogue was not found.' }, 'a')
})

test('a call that fails is drawn as not reachable, in words, for the newest search alone', async () => {
  const show = vi.fn()
  const searcher = newestSearch(async () => Promise.reject(new Error("Error invoking remote method 'library:search': Error: gone")), show)
  searcher.search('a')
  await flush()
  expect(show).toHaveBeenCalledWith({ ok: false, why: 'unreachable', words: expect.stringContaining('gone') }, 'a')
})

test('once stopped, nothing is drawn: the library left the screen', async () => {
  const one = later<LibrarySearched>()
  const show = vi.fn()
  const searcher = newestSearch(() => one.promise, show)
  searcher.search('a')
  searcher.stop()
  one.resolve(answered('a'))
  await flush()
  expect(show).not.toHaveBeenCalled()
})
