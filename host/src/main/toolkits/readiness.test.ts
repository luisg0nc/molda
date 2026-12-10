import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ReadinessCheck } from '@molda/sdk'
import { ACTION_LINE_LIMIT, MOST_ACTION_LINES, READINESS_TIMEOUT_MS, ReadinessBook } from './readiness'

const ok: ReadinessCheck = { id: 'a', label: 'A is here', ok: true, found: '1.2' }
const missing: ReadinessCheck = { id: 'b', label: 'B was not found', ok: false, fix: 'Install B.' }

afterEach(() => vi.useRealTimers())

describe('what a toolkit needs on this computer', () => {
  test('every check ok is ready; one not ok is needs', async () => {
    const book = new ReadinessBook()
    book.set('good', async () => [ok])
    book.set('poor', async () => [ok, missing])
    expect(await book.run('good')).toEqual({ state: 'ready', checks: [ok], at: expect.any(String) })
    expect(await book.run('poor')).toMatchObject({ state: 'needs', checks: [ok, missing] })
    expect(book.get('poor').state).toBe('needs')
  })

  test('a toolkit with no check is ready with no checks', async () => {
    const book = new ReadinessBook()
    expect(book.get('none')).toEqual({ state: 'ready', checks: [] })
    expect(await book.run('none')).toEqual({ state: 'ready', checks: [] })
  })

  test('one that has not been run is unknown', () => {
    const book = new ReadinessBook()
    book.set('good', async () => [ok])
    expect(book.get('good')).toEqual({ state: 'unknown', checks: [] })
  })

  test('a check that throws is no-answer with one failed check carrying the message', async () => {
    const logged: string[] = []
    const book = new ReadinessBook({ log: (id, message) => logged.push(`${id}: ${message}`) })
    book.set('bad', async () => {
      throw new Error('boom')
    })
    book.set('sudden', () => {
      throw new Error('at once')
    })
    expect(await book.run('bad')).toMatchObject({ state: 'no-answer', checks: [{ label: 'boom', ok: false }] })
    expect((await book.run('bad')).checks).toHaveLength(1)
    expect(await book.run('sudden')).toMatchObject({ state: 'no-answer', checks: [{ label: 'at once', ok: false }] })
    expect(logged).toEqual(['bad: its readiness check threw: boom', 'bad: its readiness check threw: boom', 'sudden: its readiness check threw: at once'])
  })

  test.each([
    ['nothing', undefined],
    ['no list', { ok: true }],
    ['a list of something else', ['fine']],
    ['a check with no label', [{ id: 'a', ok: true }]]
  ])('a check that answers %s is no-answer', async (_what, answer) => {
    const logged: string[] = []
    const book = new ReadinessBook({ log: (id, message) => logged.push(`${id}: ${message}`) })
    book.set('odd', async () => answer as unknown as ReadinessCheck[])
    expect(await book.run('odd')).toMatchObject({ state: 'no-answer', checks: [{ label: 'gave no list of checks', ok: false }] })
    expect(logged).toEqual(['odd: its readiness check gave no list of checks'])
  })

  test('keeps of a check only what the contract has', async () => {
    const book = new ReadinessBook()
    book.set('more', async () => [{ ...ok, run: () => 1 } as ReadinessCheck])
    expect((await book.run('more')).checks).toEqual([ok])
  })

  test('a check that does not answer in READINESS_TIMEOUT_MS is no-answer: "did not answer in 20 s"', async () => {
    vi.useFakeTimers()
    const logged: string[] = []
    const book = new ReadinessBook({ log: (id, message) => logged.push(`${id}: ${message}`) })
    book.set('slow', () => new Promise<ReadinessCheck[]>(() => {}))
    const run = book.run('slow')
    await vi.advanceTimersByTimeAsync(READINESS_TIMEOUT_MS - 1)
    expect(book.get('slow').state).toBe('checking')
    await vi.advanceTimersByTimeAsync(1)
    expect(await run).toMatchObject({ state: 'no-answer', checks: [{ label: 'did not answer in 20 s', ok: false }] })
    expect(logged).toEqual(['slow: its readiness check did not answer in 20 s'])
  })

  test('get is checking while run is under way, and run twice at once runs the check once', async () => {
    const book = new ReadinessBook()
    let calls = 0
    let answer!: (checks: ReadinessCheck[]) => void
    book.set('one', () => {
      calls++
      return new Promise<ReadinessCheck[]>((resolve) => (answer = resolve))
    })
    const first = book.run('one')
    const second = book.run('one')
    expect(book.get('one').state).toBe('checking')
    await Promise.resolve()
    answer([ok])
    expect((await first).state).toBe('ready')
    expect((await second).state).toBe('ready')
    expect(calls).toBe(1)
    const again = book.run('one')
    await Promise.resolve()
    answer([missing])
    expect((await again).state).toBe('needs')
    expect(calls).toBe(2)
  })

  test('what a removed check answers is not kept, nor does it stand in the way of the next', async () => {
    const book = new ReadinessBook()
    let answer!: (checks: ReadinessCheck[]) => void
    book.set('one', () => new Promise<ReadinessCheck[]>((resolve) => (answer = resolve)))
    const old = book.run('one')
    await Promise.resolve()
    book.remove('one')
    book.set('one', async () => [ok])
    expect((await book.run('one')).state).toBe('ready')
    answer([missing])
    await old
    expect(book.get('one').state).toBe('ready')
  })

  test('runAgain does not take the answer of a run under way, which may have looked too soon: it runs once that one ends', async () => {
    const book = new ReadinessBook()
    const answers: Array<(checks: ReadinessCheck[]) => void> = []
    book.set('one', () => new Promise((answer) => answers.push(answer)))
    const first = book.run('one')
    const again = book.runAgain('one')
    expect(answers).toHaveLength(1)
    answers[0]!([missing])
    await first
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1]!([ok])
    expect(await again).toMatchObject({ state: 'ready' })
    // With none under way it is a run like any other.
    const alone = book.runAgain('one')
    answers[2]!([missing])
    expect(await alone).toMatchObject({ state: 'needs' })
  })

  test('runAll runs every check, and one that fails does not stop the rest', async () => {
    const book = new ReadinessBook()
    book.set('bad', async () => {
      throw new Error('boom')
    })
    book.set('good', async () => [ok])
    await book.runAll()
    expect([book.get('bad').state, book.get('good').state]).toEqual(['no-answer', 'ready'])
  })

  test('what is logged of a check is one line, a check that answers logs nothing, and a log that throws stops nothing', async () => {
    const logged: string[] = []
    const book = new ReadinessBook({ log: (_id, message) => logged.push(message) })
    book.set('long', async () => {
      throw new Error('first\n  second\r\nthird')
    })
    book.set('good', async () => [ok])
    book.set('poor', async () => [missing])
    await book.runAll()
    expect(logged).toEqual(['its readiness check threw: first second third'])
    const deaf = new ReadinessBook({
      log: () => {
        throw new Error('no log')
      }
    })
    deaf.set('long', async () => Promise.reject(new Error('boom')))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await deaf.run('long')).state).toBe('no-answer')
    vi.restoreAllMocks()
  })

  test('what get gives is a copy', async () => {
    const book = new ReadinessBook()
    book.set('good', async () => [ok])
    await book.run('good')
    book.get('good').checks[0].ok = false
    expect(book.get('good').checks[0].ok).toBe(true)
  })
})

test('a run is told as it starts and as it ends, and a listener that throws stops neither', async () => {
  const book = new ReadinessBook()
  book.set('good', async () => [ok])
  const seen: string[] = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  book.onChange(() => {
    throw new Error('no')
  })
  const off = book.onChange(() => seen.push(book.get('good').state))
  await book.run('good')
  expect(seen).toEqual(['checking', 'ready'])
  off()
  await book.run('good')
  expect(seen).toHaveLength(2)
  vi.restoreAllMocks()
})

describe("a check's action", () => {
  const withButton: ReadinessCheck = { ...missing, action: { id: 'make', label: 'Make it now' } }
  const turn = () => new Promise((done) => setTimeout(done))

  /** A book of one toolkit whose check turns ok once `done`, with an action that ends when the test says. */
  function make() {
    const state = { done: false, checked: 0, runs: 0 }
    const logged: string[] = []
    const book = new ReadinessBook({ log: (id, message) => logged.push(`${id}: ${message}`) })
    book.set('kit', async () => {
      state.checked++
      return [state.done ? { ...withButton, ok: true } : withButton]
    })
    let say!: (line: string) => void
    let signal!: AbortSignal
    let end!: () => void
    let fail!: (e: Error) => void
    book.setAction('kit', 'make', (said, aborts) => {
      state.runs++
      say = said
      signal = aborts
      return new Promise<void>((resolve, reject) => {
        end = resolve
        fail = reject
      })
    })
    const lines: Array<{ id: string; actionId: string; line: string; n: number }> = []
    book.onLine((line) => lines.push(line))
    return { book, state, logged, lines, say: (line: string) => say(line), signal: () => signal, end: () => end(), fail: (e: Error) => fail(e) }
  }

  test('is kept of a check, with its id and label and no more', async () => {
    const { book } = make()
    expect((await book.run('kit')).checks).toEqual([withButton])
    book.set('odd', async () => [{ ...ok, action: { id: 'a', label: 'Go', run: 1 } as never }])
    expect((await book.run('odd')).checks).toEqual([{ ...ok, action: { id: 'a', label: 'Go' } }])
    book.set('worse', async () => [{ ...ok, action: { id: 'a' } as never }])
    expect((await book.run('worse')).state).toBe('no-answer')
  })

  test('says its lines as they come, and is told as running under its check', async () => {
    const { book, say, lines } = make()
    await book.run('kit')
    const seen: unknown[] = []
    book.onChange(() => seen.push(book.acting('kit')?.running))
    expect(book.acting('kit')).toBeUndefined()
    book.act('kit', 'make')
    expect(seen).toEqual([true])
    await turn()
    say('Fetching')
    say('half\r\n  way\n')
    expect(book.acting('kit')).toEqual({ id: 'make', check: 'b', running: true, said: 3, lines: ['Fetching', 'half', '  way'] })
    expect(lines).toEqual([
      { id: 'kit', actionId: 'make', line: 'Fetching', n: 1 },
      { id: 'kit', actionId: 'make', line: 'half', n: 2 },
      { id: 'kit', actionId: 'make', line: '  way', n: 3 }
    ])
  })

  test('keeps the last 200 lines, each cut to a length', async () => {
    const { book, say } = make()
    book.act('kit', 'make')
    await turn()
    for (let i = 1; i <= 250; i++) say(`line ${i}`)
    say('x'.repeat(10_000))
    const held = book.acting('kit')!
    expect(MOST_ACTION_LINES).toBe(200)
    expect(held.lines).toHaveLength(200)
    expect(held.lines[0]).toBe('line 52')
    expect(held.lines.at(-1)).toHaveLength(ACTION_LINE_LIMIT)
    expect(held.said).toBe(251)
  })

  test('has the checks run again when it ends, and keeps what it said', async () => {
    const { book, state, say, end } = make()
    await book.run('kit')
    book.act('kit', 'make')
    await turn()
    say('one')
    say('two')
    expect(state.checked).toBe(1)
    state.done = true
    end()
    await turn()
    expect(state.checked).toBe(2)
    expect(book.get('kit').state).toBe('ready')
    expect(book.acting('kit')).toMatchObject({ running: false, lines: ['one', 'two'] })
    say('late')
    expect(book.acting('kit')!.lines).toEqual(['one', 'two'])
  })

  test('has them run again after a run that was under way when it ended', async () => {
    const state = { made: false }
    const waiting: Array<() => void> = []
    const book = new ReadinessBook()
    book.set('kit', () => {
      const ok = state.made
      return new Promise<ReadinessCheck[]>((done) => waiting.push(() => done([{ ...withButton, ok }])))
    })
    book.setAction('kit', 'make', async () => void (state.made = true))
    const early = book.run('kit')
    // Asked before the action made anything.
    await turn()
    book.act('kit', 'make')
    await turn()
    waiting.shift()!()
    await early
    await turn()
    waiting.shift()!()
    await turn()
    expect(book.get('kit').state).toBe('ready')
  })

  test('that throws says why as its last line, logs it, and has the checks run again', async () => {
    const { book, state, say, fail, logged } = make()
    book.act('kit', 'make')
    await turn()
    say('Fetching')
    fail(new Error('no network'))
    await turn()
    expect(book.acting('kit')).toMatchObject({ running: false, lines: ['Fetching', 'It failed: no network'] })
    expect(logged).toContain('kit: its action "make" threw: no network')
    expect(state.checked).toBe(1)
  })

  test('is one at a time for a toolkit: a second press is ignored', async () => {
    const { book, state, end } = make()
    let other = 0
    book.setAction('kit', 'fetch', async () => void other++)
    book.act('kit', 'make')
    book.act('kit', 'make')
    book.act('kit', 'fetch')
    await turn()
    expect([state.runs, other]).toEqual([1, 0])
    end()
    await turn()
    book.act('kit', 'fetch')
    await turn()
    expect(other).toBe(1)
    expect(book.acting('kit')).toMatchObject({ id: 'fetch', lines: [] })
  })

  test('of another toolkit runs beside it', async () => {
    const { book, state } = make()
    let other = 0
    book.setAction('two', 'make', async () => void other++)
    book.act('kit', 'make')
    book.act('two', 'make')
    await turn()
    expect([state.runs, other]).toEqual([1, 1])
  })

  test('is cancelled by its signal, and ends when it does', async () => {
    const { book, state, signal, end } = make()
    book.act('kit', 'make')
    await turn()
    expect(signal().aborted).toBe(false)
    book.cancel('kit')
    expect(signal().aborted).toBe(true)
    expect(book.acting('kit')!.running).toBe(true)
    end()
    await turn()
    expect(book.acting('kit')!.running).toBe(false)
    expect(state.checked).toBe(1)
    book.cancel('nobody')
  })

  test('that throws once cancelled says it was cancelled, not that it failed', async () => {
    const { book, fail, logged } = make()
    book.act('kit', 'make')
    await turn()
    book.cancel('kit')
    fail(new Error('The operation was aborted'))
    await turn()
    expect(book.acting('kit')!.lines).toEqual(['Cancelled.'])
    expect(logged).toEqual([])
  })

  test('is aborted and forgotten with its toolkit', async () => {
    const { book, signal, end, state } = make()
    book.act('kit', 'make')
    await turn()
    book.remove('kit')
    expect(signal().aborted).toBe(true)
    expect(book.acting('kit')).toBeUndefined()
    end()
    await turn()
    expect(state.checked).toBe(0)
    expect(() => book.act('kit', 'make')).toThrow('There is no action "make" to run.')
  })

  test('is aborted with all the others when the app quits', async () => {
    const { book, signal } = make()
    book.act('kit', 'make')
    await turn()
    book.cancelAll()
    expect(signal().aborted).toBe(true)
  })

  test('that nothing was registered for is refused in words', () => {
    expect(() => new ReadinessBook().act('kit', 'nothing')).toThrow('There is no action "nothing" to run.')
  })
})

describe('checks that wait, and first-run steps', () => {
  const make = { id: 'make', label: 'Make it now' }
  const base: ReadinessCheck = { id: 'base', label: 'The base is not made', ok: false, setup: true, action: make }
  const after = (id: string, waitsFor: string, more: Partial<ReadinessCheck> = {}): ReadinessCheck => ({ id, label: `${id} cannot be judged`, ok: false, waitsFor, ...more })

  async function answered(checks: ReadinessCheck[], optional: string[] = []) {
    const logged: string[] = []
    const book = new ReadinessBook({ log: (id, message) => logged.push(`${id}: ${message}`) })
    book.set('kit', async () => checks, optional)
    const found = await book.run('kit')
    return { book, found, logged }
  }

  test('a setup step with its action is kept', async () => {
    const { found, logged } = await answered([base])
    expect(found).toMatchObject({ state: 'needs', checks: [base] })
    expect(logged).toEqual([])
  })

  test('a setup step with no action is an ordinary failure, and is logged', async () => {
    const { found, logged } = await answered([{ id: 'base', label: 'The base is not made', ok: false, setup: true }])
    expect(found.checks).toStrictEqual([{ id: 'base', label: 'The base is not made', ok: false }])
    expect(logged).toEqual(['kit: its check "base" says setup and has no action: it is taken for an ordinary failure'])
  })

  test('only true is a setup step, and a check that is ok is none', async () => {
    const { found, logged } = await answered([{ ...base, setup: 'yes' as never }, { ...base, id: 'made', ok: true }])
    expect(found.checks.map((one) => one.setup)).toEqual([undefined, undefined])
    expect(logged).toEqual([])
  })

  test('a chain of three waits link by link', async () => {
    const { found, logged } = await answered([base, after('second', 'base'), after('third', 'second')])
    expect(found.checks.map((one) => one.waitsFor)).toEqual([undefined, 'base', 'second'])
    expect(logged).toEqual([])
  })

  test('a check that answers ok is ok, whatever it waits for', async () => {
    const { found } = await answered([base, { id: 'fine', label: 'Fine', ok: true, waitsFor: 'base' }])
    expect(found.checks[1]).toStrictEqual({ id: 'fine', label: 'Fine', ok: true })
  })

  test('a check waits for nothing once its target is ok', async () => {
    const { found } = await answered([{ ...base, ok: true }, after('second', 'base')])
    expect(found.checks[1]).not.toHaveProperty('waitsFor')
  })

  test('an id the answer has no check for is as none, and is logged once for the toolkit', async () => {
    const { book, found, logged } = await answered([after('second', 'nothing'), after('third', 'nowhere')])
    expect(found.checks.map((one) => one.waitsFor)).toEqual([undefined, undefined])
    await book.run('kit')
    expect(logged).toEqual(['kit: its check "second" waits for "nothing", which is no check of its answer: it is taken to wait for none'])
  })

  test('the checks of a circle wait for none, and one that leads into it waits still', async () => {
    const { book, found, logged } = await answered([after('one', 'two'), after('two', 'one'), after('self', 'self'), after('in', 'one')])
    expect(found.checks.map((one) => one.waitsFor)).toEqual([undefined, undefined, undefined, 'one'])
    await book.run('kit')
    expect(logged).toEqual(['kit: its check "one" waits in a circle: it is taken to wait for none'])
  })

  test('a circle through a check that is ok is none', async () => {
    const { found, logged } = await answered([after('one', 'two'), { id: 'two', label: 'Two', ok: true, waitsFor: 'one' }])
    expect(found.checks.map((one) => one.waitsFor)).toEqual([undefined, undefined])
    expect(logged).toEqual([])
  })

  test('a check may wait for an optional id the answer left out', async () => {
    const { found, logged } = await answered([after('second', 'index')], ['index'])
    expect(found.checks[0].waitsFor).toBe('index')
    expect(logged).toEqual([])
  })

  test('a waiting required check keeps the toolkit from ready', async () => {
    const { found } = await answered([{ id: 'base', label: 'Base', ok: false }, after('second', 'base')], ['base'])
    expect(found.state).toBe('needs')
  })

  test("an action is shown under the check that offers it and does not wait", async () => {
    const { book } = await answered([after('second', 'base', { action: make }), base])
    book.setAction('kit', 'make', async () => {})
    book.act('kit', 'make')
    expect(book.acting('kit')!.check).toBe('base')
  })
})

describe('optional checks', () => {
  const index: ReadinessCheck = { id: 'index', label: 'The index is not made', ok: false, fix: 'Make it.', action: { id: 'make', label: 'Make' } }

  test('one that fails leaves the toolkit ready, and is kept as failed and marked optional', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [ok, index], ['index'])
    expect(await book.run('kit')).toMatchObject({ state: 'ready', checks: [ok, { ...index, optional: true }] })
  })

  test('beside a required one that fails the toolkit needs it still', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [index, missing], ['index'])
    expect((await book.run('kit')).state).toBe('needs')
  })

  test('one that passes is marked optional too', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [ok], ['a'])
    expect((await book.run('kit')).checks).toEqual([{ ...ok, optional: true }])
  })

  test('which checks are optional is not for an answer to say', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [{ ...missing, optional: true } as ReadinessCheck])
    expect(await book.run('kit')).toMatchObject({ state: 'needs', checks: [missing] })
    expect((await book.run('kit')).checks[0]).not.toHaveProperty('optional')
  })

  test('an optional id the check did not answer with counts as missing', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [ok], ['index'])
    expect(await book.run('kit')).toMatchObject({
      state: 'ready',
      checks: [ok, { id: 'index', label: 'The check gave no answer for "index"', ok: false, optional: true }]
    })
  })

  test('before the first answer there is nothing missing', () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [], ['index'])
    expect(book.get('kit')).toEqual({ state: 'unknown', checks: [] })
  })

  test('a check that throws is no-answer, optional ids or not', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => Promise.reject(new Error('boom')), ['index'])
    expect(await book.run('kit')).toMatchObject({ state: 'no-answer', checks: [{ id: 'check', label: 'boom', ok: false }] })
    expect((await book.run('kit')).checks).toHaveLength(1)
  })

  test('and so is one that does not answer in time', async () => {
    vi.useFakeTimers()
    const book = new ReadinessBook()
    book.set('kit', () => new Promise<ReadinessCheck[]>(() => {}), ['index'])
    const run = book.run('kit')
    await vi.advanceTimersByTimeAsync(READINESS_TIMEOUT_MS)
    expect(await run).toMatchObject({ state: 'no-answer', checks: [{ id: 'check', ok: false }] })
  })
})

describe("a check's how (1.2): the person's own steps, folded under it", () => {
  const how = { label: 'How to start Docker', intro: 'Docker is here and does not answer.', steps: [{ words: 'Start its daemon:', commands: 'sudo systemctl start docker' }] }

  test('a whole how is kept', async () => {
    const book = new ReadinessBook()
    book.set('kit', async () => [{ ...missing, how }])
    expect((await book.run('kit')).checks).toEqual([{ ...missing, how }])
  })

  test('one that is not whole is left out, and the check is kept', async () => {
    const book = new ReadinessBook()
    for (const bad of [{ label: 'x' }, { ...how, steps: [{ words: 1, commands: '' }] }, { ...how, intro: null }, 'how', { ...how, steps: 'x' }]) {
      book.set('kit', async () => [{ ...missing, how: bad as never }])
      expect((await book.run('kit')).checks).toEqual([missing])
    }
  })
})
