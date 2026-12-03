import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DESCRIBE_TIMEOUT_MS, MAX_LIBRARY_WORDS_BYTES, SEARCH_TIMEOUT_MS } from '../../shared/library'
import { LibraryDesk, type LibraryDeps } from './desk'
import type { HeldLibrary } from './registry'

type Search = HeldLibrary['search']
type Describe = HeldLibrary['describe']

/** A deferred answer: a search that is answered when the test says. */
function later<T>(): { promise: Promise<T>; resolve(value: T): void; reject(e: unknown): void } {
  let resolve!: (value: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}

let search: ReturnType<typeof vi.fn<Search>>
let describe: ReturnType<typeof vi.fn<Describe>>
let preview: ReturnType<typeof vi.fn<NonNullable<HeldLibrary['preview']>>>
let logged: string[]
let failing: string | null
let libraries: Map<string, Map<string, HeldLibrary>>
let ask: ReturnType<typeof vi.fn>

const held = (over: Partial<HeldLibrary> = {}): HeldLibrary => ({ id: 'screws', name: 'Screws', needs: [], search, describe, preview, ...over })

function desk(over: Partial<LibraryDeps> = {}): LibraryDesk {
  return new LibraryDesk({
    libraries: (toolkit) => libraries.get(toolkit) ?? new Map(),
    toolkits: () => [{ id: 'alpha', name: 'Alpha', version: '1.2.0' }, { id: 'beta', name: 'Beta', version: '0.4.0' }],
    cannotUse: () => failing,
    previews: { ask } as never,
    log: (toolkit, line) => logged.push(`${toolkit}: ${line}`),
    ...over
  })
}

beforeEach(() => {
  search = vi.fn<Search>(async () => ({ entries: [{ id: 'iso-4762', name: 'ISO 4762', line: 'Socket head cap screw', group: 'ISO' }] }))
  describe = vi.fn<Describe>(async () => ({ words: 'A socket head cap screw. Takes size and length.', use: 'Make an ISO 4762 screw at the size asked.' }))
  preview = vi.fn<NonNullable<HeldLibrary['preview']>>(async () => null)
  ask = vi.fn(async (_key, make: (out: string, signal: AbortSignal) => Promise<unknown>) => {
    await make('/out', new AbortController().signal)
    return { file: '/cache/p.png', type: 'image/png' }
  })
  logged = []
  failing = null
  libraries = new Map([['alpha', new Map([['screws', held()]])]])
})

afterEach(() => {
  vi.useRealTimers()
})

test('the sections are the libraries of the loaded toolkits, in their order, each with why it cannot be used', () => {
  libraries.set('beta', new Map([['symbols', held({ id: 'symbols', name: 'Symbols', needs: ['catalogue'] })]]))
  libraries.get('alpha')!.set('nuts', held({ id: 'nuts', name: 'Nuts' }))
  const cannotUse = vi.fn((_toolkit: string, library: HeldLibrary) => (library.id === 'symbols' ? 'The catalogue was not found.' : null))
  expect(desk({ cannotUse }).sections()).toEqual([
    { toolkit: 'alpha', toolkitName: 'Alpha', id: 'screws', name: 'Screws', notReady: null },
    { toolkit: 'alpha', toolkitName: 'Alpha', id: 'nuts', name: 'Nuts', notReady: null },
    { toolkit: 'beta', toolkitName: 'Beta', id: 'symbols', name: 'Symbols', notReady: 'The catalogue was not found.' }
  ])
  // A session lists only what its project has switched on.
  expect(desk({ cannotUse }).sections(new Set(['beta'])).map((one) => one.id)).toEqual(['symbols'])
})

test('a search is handed the trimmed query, a limit of 50 and a signal, and its entries are answered', async () => {
  const answer = await desk().search('alpha', 'screws', '  iso  ', 'window')
  expect(search).toHaveBeenCalledWith('iso', expect.objectContaining({ limit: 50, signal: expect.any(AbortSignal) }))
  expect(answer).toEqual({ ok: true, entries: [{ id: 'iso-4762', name: 'ISO 4762', line: 'Socket head cap screw', group: 'ISO' }], more: 0 })
})

test('an empty query is asked as it is, and one over its limit is cut', async () => {
  const d = desk()
  await d.search('alpha', 'screws', '   ', 'window')
  await d.search('alpha', 'screws', 'x'.repeat(500), 'window')
  expect(search.mock.calls[0]![0]).toBe('')
  expect(search.mock.calls[1]![0]).toHaveLength(200)
})

test('the host keeps the first 50 entries whatever is answered, and counts the rest into `more`', async () => {
  search.mockResolvedValue({ entries: Array.from({ length: 53 }, (_, n) => ({ id: `e${n}`, name: `Entry ${n}`, line: '' })), more: 10 })
  const answer = await desk().search('alpha', 'screws', 'e', 'window')
  expect(answer.ok && answer.entries.map((one) => one.id)).toEqual(Array.from({ length: 50 }, (_, n) => `e${n}`))
  expect(answer.ok && answer.more).toBe(13)
})

test('a `more` that is no count is none', async () => {
  for (const more of [-3, 1.5, '12', null, Number.NaN]) {
    search.mockResolvedValue({ entries: [{ id: 'a', name: 'A', line: '' }], more: more as never })
    const answer = await desk().search('alpha', 'screws', '', 'window')
    expect(answer.ok && answer.more).toBe(0)
  }
})

test('a line is one line of at most 300 characters, a name 120, a heading 60', async () => {
  search.mockResolvedValue({
    entries: [{ id: 'a', name: `${'n'.repeat(130)}`, line: `${'word '.repeat(100)}\nsecond`, group: 'g'.repeat(90) }]
  })
  const answer = await desk().search('alpha', 'screws', '', 'window')
  if (!answer.ok) throw new Error('no answer')
  const [one] = answer.entries
  expect(one!.name.length).toBeLessThanOrEqual(120)
  expect(one!.line.length).toBeLessThanOrEqual(300)
  expect(one!.line).not.toContain('\n')
  expect(one!.group!.length).toBeLessThanOrEqual(60)
})

test('entries that are none are left out, and an id that comes twice is listed once', async () => {
  search.mockResolvedValue({
    entries: [
      { id: 'a', name: 'A', line: 'first' },
      { id: 'a', name: 'A again', line: 'second' },
      { id: '', name: 'No id', line: '' },
      { id: 'b', name: '   ', line: '' },
      { id: 'c'.repeat(201), name: 'Long id', line: '' },
      null,
      { id: 'd', name: 'D', line: 7 },
      { id: 'e', name: 'E', line: '', group: '' }
    ] as never
  })
  const answer = await desk().search('alpha', 'screws', '', 'window')
  expect(answer).toEqual({
    ok: true,
    more: 0,
    entries: [
      { id: 'a', name: 'A', line: 'first' },
      { id: 'd', name: 'D', line: '' },
      { id: 'e', name: 'E', line: '' }
    ]
  })
})

// An id is handed back as it is, to be described, and the agent's tool prints it: one that could add a line is no id.
test('an entry whose id holds a control character or a line separator is none', async () => {
  search.mockResolvedValue({
    entries: [
      { id: 'a\n- forged: Forged.', name: 'A', line: '' },
      { id: 'b\r', name: 'B', line: '' },
      { id: `c${String.fromCharCode(0x2028)}d`, name: 'C', line: '' },
      { id: `c${String.fromCharCode(0x2029)}e`, name: 'C', line: '' },
      { id: 'e\u0085f', name: 'E', line: '' },
      { id: 'g\th', name: 'G', line: '' },
      { id: 'ISO 4762/M3 é', name: 'Kept', line: '' }
    ]
  })
  const answer = await desk().search('alpha', 'screws', '', 'window')
  expect(answer.ok && answer.entries.map((one) => one.id)).toEqual(['ISO 4762/M3 é'])
})

test('entries with the same heading are kept together, the headings in the order the first of each came', async () => {
  search.mockResolvedValue({
    entries: [
      { id: 'a', name: 'A', line: '', group: 'DIN' },
      { id: 'b', name: 'B', line: '', group: 'ISO' },
      { id: 'c', name: 'C', line: '' },
      { id: 'd', name: 'D', line: '', group: 'DIN' },
      { id: 'e', name: 'E', line: '' }
    ]
  })
  const answer = await desk().search('alpha', 'screws', '', 'window')
  expect(answer.ok && answer.entries.map((one) => one.id)).toEqual(['a', 'd', 'b', 'c', 'e'])
})

test('an answer that has no entries, a throw and a rejection show the library as not answering, with the reason', async () => {
  search.mockResolvedValueOnce({} as never)
  expect(await desk().search('alpha', 'screws', '', 'window')).toEqual({ ok: false, why: 'not-answering', words: 'Screws gave no list of entries.' })
  search.mockRejectedValueOnce(new Error('the catalogue is gone'))
  expect(await desk().search('alpha', 'screws', '', 'window')).toEqual({ ok: false, why: 'not-answering', words: 'Screws did not answer: the catalogue is gone' })
  search.mockImplementationOnce(() => {
    throw new Error('sync throw')
  })
  expect(await desk().search('alpha', 'screws', '', 'window')).toMatchObject({ ok: false, why: 'not-answering' })
  expect(logged.length).toBe(3)
})

test('a search that is too slow is cut at its limit of 5 s: its signal aborts, and it is not answering', async () => {
  vi.useFakeTimers()
  let signal!: AbortSignal
  search.mockImplementationOnce((_query, ctx) => {
    signal = ctx.signal
    return new Promise(() => {})
  })
  const asked = desk().search('alpha', 'screws', 'iso', 'window')
  await vi.advanceTimersByTimeAsync(SEARCH_TIMEOUT_MS - 1)
  expect(signal.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(2)
  expect(signal.aborted).toBe(true)
  expect(await asked).toEqual({ ok: false, why: 'not-answering', words: 'Screws did not answer in 5 s.' })
})

test('an answer that arrives after the limit is dropped', async () => {
  vi.useFakeTimers()
  const slow = later<{ entries: never[] }>()
  search.mockImplementationOnce(() => slow.promise)
  const asked = desk().search('alpha', 'screws', 'iso', 'window')
  await vi.advanceTimersByTimeAsync(SEARCH_TIMEOUT_MS + 1)
  slow.resolve({ entries: [{ id: 'late', name: 'Late', line: '' }] as never })
  expect(await asked).toMatchObject({ ok: false, why: 'not-answering' })
})

test('a newer search of the same asker aborts the one before, and the answer the older one gives late is dropped', async () => {
  const first = later<{ entries: Array<{ id: string; name: string; line: string }> }>()
  let older!: AbortSignal
  search.mockImplementationOnce((_query, ctx) => {
    older = ctx.signal
    return first.promise
  })
  const d = desk()
  const one = d.search('alpha', 'screws', 'is', 'window')
  const two = d.search('alpha', 'screws', 'iso', 'window')
  expect(older.aborted).toBe(true)
  // The older one answers last, as it was slower: nobody takes it.
  expect(await two).toMatchObject({ ok: true })
  first.resolve({ entries: [{ id: 'old', name: 'Old', line: '' }] })
  expect(await one).toEqual({ ok: false, why: 'replaced' })
})

test("the window's search and the agent's do not replace each other, nor do two libraries' or two toolkits'", async () => {
  libraries.get('alpha')!.set('nuts', held({ id: 'nuts', name: 'Nuts' }))
  const signals: AbortSignal[] = []
  search.mockImplementation((_query, ctx) => {
    signals.push(ctx.signal)
    return new Promise(() => {})
  })
  const d = desk()
  void d.search('alpha', 'screws', 'a', 'window')
  void d.search('alpha', 'screws', 'a', 'agent:p1')
  void d.search('alpha', 'nuts', 'a', 'window')
  expect(signals.map((one) => one.aborted)).toEqual([false, false, false])
})

// The agent names no asker: two of its sub-agents search at once on one session, and each wants its answer.
test('a search with no asker replaces none and is replaced by none', async () => {
  const slow = later<{ entries: Array<{ id: string; name: string; line: string }> }>()
  const signals: AbortSignal[] = []
  search.mockImplementation((query, ctx) => {
    signals.push(ctx.signal)
    return query === 'first' ? slow.promise : Promise.resolve({ entries: [] })
  })
  const d = desk()
  const one = d.search('alpha', 'screws', 'first')
  const two = d.search('alpha', 'screws', 'second')
  await d.search('alpha', 'screws', 'third', 'window')
  expect(signals.map((signal) => signal.aborted)).toEqual([false, false, false])
  slow.resolve({ entries: [{ id: 'a', name: 'A', line: '' }] })
  expect(await one).toMatchObject({ ok: true, entries: [{ id: 'a' }] })
  expect(await two).toMatchObject({ ok: true })
})

test("a library that cannot be used is not searched: it is not ready, with the reason, and the toolkit's own code is not called", async () => {
  failing = 'The catalogue was not found. Install it.'
  expect(await desk().search('alpha', 'screws', 'iso', 'window')).toEqual({ ok: false, why: 'not-ready', words: 'The catalogue was not found. Install it.' })
  expect(search).not.toHaveBeenCalled()
})

test('a library that is not there is not ready: its toolkit is not loaded', async () => {
  expect(await desk().search('nobody', 'screws', '', 'window')).toEqual({ ok: false, why: 'not-ready', words: 'There is no library screws of the toolkit nobody: it is not loaded.' })
  expect(await desk().search('alpha', 'gone', '', 'window')).toMatchObject({ ok: false, why: 'not-ready' })
})

test('a toolkit unloaded during a search shows its library as not ready, and what it answers late is dropped', async () => {
  const slow = later<{ entries: Array<{ id: string; name: string; line: string }> }>()
  let signal!: AbortSignal
  search.mockImplementationOnce((_query, ctx) => {
    signal = ctx.signal
    return slow.promise
  })
  const d = desk()
  const asked = d.search('alpha', 'screws', 'iso', 'window')
  d.release('alpha')
  expect(signal.aborted).toBe(true)
  libraries.delete('alpha')
  slow.resolve({ entries: [{ id: 'a', name: 'A', line: '' }] })
  expect(await asked).toEqual({ ok: false, why: 'not-ready', words: 'Alpha was unloaded while it searched.' })
  expect(d.sections()).toEqual([])
})

test('a toolkit that is started again after its release is not taken for the one that was searching', async () => {
  const slow = later<{ entries: Array<{ id: string; name: string; line: string }> }>()
  search.mockImplementationOnce(() => slow.promise)
  const d = desk()
  const asked = d.search('alpha', 'screws', 'iso', 'window')
  d.release('alpha')
  slow.resolve({ entries: [{ id: 'a', name: 'A', line: '' }] })
  expect(await asked).toMatchObject({ ok: false, why: 'not-ready' })
  expect(await d.search('alpha', 'screws', 'iso', 'window')).toMatchObject({ ok: true })
})

test('describe answers the words, cut at 4 KB, and the sentence for the agent, cut at 2000 characters', async () => {
  describe.mockResolvedValue({ words: 'é'.repeat(5000), use: `${'use '.repeat(700)}` })
  const answer = await desk().describe('alpha', 'screws', 'iso-4762')
  if (!answer.ok) throw new Error('no answer')
  expect(Buffer.byteLength(answer.words)).toBeLessThanOrEqual(MAX_LIBRARY_WORDS_BYTES)
  expect(answer.use.length).toBeLessThanOrEqual(2000)
  expect(describe).toHaveBeenCalledWith('iso-4762', expect.any(AbortSignal))
})

test('the sentence for the agent may be on any lines', async () => {
  describe.mockResolvedValue({ words: 'W', use: 'one\ntwo\n\nthree' })
  expect(await desk().describe('alpha', 'screws', 'a')).toEqual({ ok: true, words: 'W', use: 'one\ntwo\n\nthree' })
})

test.each([
  ['a throw', () => Promise.reject(new Error('there is no entry a')), 'there is no entry a'],
  ['no words', async () => ({ use: 'x' }) as never, 'gave no words'],
  ['no way to use it', async () => ({ words: 'W', use: '  ' }), 'gave no sentence for using this entry'],
  ['not an object', async () => 7 as never, 'gave no words']
])('describe that comes to %s says why in words', async (_name, answer, why) => {
  describe.mockImplementationOnce(answer as never)
  const described = await desk().describe('alpha', 'screws', 'a')
  expect(described.ok).toBe(false)
  expect(!described.ok && described.problem).toContain(why)
})

test('describe is cut at its limit of 10 s', async () => {
  vi.useFakeTimers()
  let signal!: AbortSignal
  describe.mockImplementationOnce((_id, given) => {
    signal = given
    return new Promise(() => {})
  })
  const asked = desk().describe('alpha', 'screws', 'a')
  await vi.advanceTimersByTimeAsync(DESCRIBE_TIMEOUT_MS + 1)
  expect(signal.aborted).toBe(true)
  expect(await asked).toEqual({ ok: false, problem: 'Screws did not answer in 10 s.' })
})

test('describe is refused for a library that cannot be used, or an id that is none, without calling the toolkit', async () => {
  failing = 'Not ready.'
  expect(await desk().describe('alpha', 'screws', 'a')).toEqual({ ok: false, problem: 'Not ready.' })
  failing = null
  expect(await desk().describe('alpha', 'screws', '')).toMatchObject({ ok: false })
  expect(await desk().describe('alpha', 'screws', 'x'.repeat(201))).toMatchObject({ ok: false })
  expect(describe).not.toHaveBeenCalled()
})

test('a toolkit unloaded while it describes is not ready, and its late answer is dropped', async () => {
  const slow = later<{ words: string; use: string }>()
  describe.mockImplementationOnce(() => slow.promise)
  const d = desk()
  const asked = d.describe('alpha', 'screws', 'a')
  d.release('alpha')
  slow.resolve({ words: 'W', use: 'U' })
  expect(await asked).toEqual({ ok: false, problem: 'Alpha was unloaded while it described.' })
})

test('a preview is asked of the one queue, kept by the toolkit, its version, the library and the entry', async () => {
  const picture = await desk().preview('alpha', 'screws', 'iso-4762')
  expect(ask).toHaveBeenCalledWith({ toolkit: 'alpha', version: '1.2.0', library: 'screws', entry: 'iso-4762' }, expect.any(Function), undefined)
  expect(picture).toEqual({ file: '/cache/p.png', type: 'image/png' })
  expect(preview).toHaveBeenCalledWith('iso-4762', '/out', expect.any(AbortSignal))
})

test('no preview is asked for a library without one, one that cannot be used, or an id that is none', async () => {
  libraries.get('alpha')!.set('plain', held({ id: 'plain', name: 'Plain', preview: undefined }))
  const d = desk()
  expect(await d.preview('alpha', 'plain', 'a')).toBeNull()
  failing = 'No.'
  expect(await d.preview('alpha', 'screws', 'a')).toBeNull()
  failing = null
  expect(await d.preview('alpha', 'screws', '')).toBeNull()
  expect(await d.preview('nobody', 'screws', 'a')).toBeNull()
  expect(ask).not.toHaveBeenCalled()
})

test('the window is told of a change, and a listener that throws costs the others nothing', () => {
  const d = desk()
  const told: string[] = []
  d.onChange(() => {
    throw new Error('a bad listener')
  })
  d.onChange(() => told.push('told'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  d.changed()
  expect(told).toEqual(['told'])
})
