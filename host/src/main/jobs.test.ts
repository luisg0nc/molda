import type { JobEnd } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { JOB_GIVE_UP_MS, JOBS_LIMIT, Jobs, MOST_JOB_LINES } from './jobs'
import { ACTION_LINE_LIMIT } from './toolkits/readiness'

let jobs: Jobs
let logged: string[]
/** The projects a change was told of, in order. */
let changes: string[]

beforeEach(() => {
  logged = []
  changes = []
  jobs = new Jobs({ log: (owner, message) => logged.push(`${owner}: ${message}`) })
  jobs.onChange((projectId) => changes.push(projectId))
})

afterEach(() => void vi.useRealTimers())

/** A job that ends when the test says, and what it was handed. */
function held(item = 'todo', label = 'Counting', { owner = 'kit', project = 'p1' } = {}) {
  let say!: (line: string) => void
  let signal!: AbortSignal
  let end!: (end: JobEnd) => void
  let fail!: (e: unknown) => void
  const started = jobs.run(owner, project, { item, label }, (s, sig) => {
    say = s
    signal = sig
    return new Promise<JobEnd>((resolve, reject) => ((end = resolve), (fail = reject)))
  })
  const done = started.then((accepted) => accepted.done)
  // Looked at by the test that wants it.
  done.catch(() => {})
  return { done, say: (line: string) => say(line), signal: () => signal, end: (verdict: string, more: Partial<JobEnd> = {}) => end({ verdict, ...more }), fail: (e: unknown) => fail(e) }
}

/** A job's end, of one the host accepts. */
const ran = async (...args: Parameters<Jobs['run']>): Promise<JobEnd> => (await jobs.run(...args)).done

const settled = (): Promise<unknown> => new Promise((resolve) => setImmediate(resolve))

describe('a job', () => {
  test('runs, is listed while it does, and answers what its work answered', async () => {
    const job = held()
    expect(jobs.state('p1', 'todo')).toEqual({ label: 'Counting', startedAt: expect.stringMatching(/^\d{4}-/), lines: [] })
    expect(jobs.running('p1')).toEqual([{ item: 'todo', label: 'Counting', startedAt: expect.any(String), line: null, cancelling: false }])
    job.end('Counted to 3.')
    await expect(job.done).resolves.toEqual({ verdict: 'Counted to 3.' })
    expect(jobs.state('p1', 'todo')).toBeNull()
    expect(jobs.running('p1')).toEqual([])
    expect(jobs.last('p1')).toMatchObject([{ item: 'todo', label: 'Counting', verdict: 'Counted to 3.', problems: [], endedAt: expect.any(String) }])
  })

  test('is one at a time for an item: a second run is refused, and its work is not called', async () => {
    const first = held()
    const second = vi.fn(async () => ({ verdict: 'no' }))
    await expect(jobs.run('other', 'p1', { item: 'todo', label: 'Sorting' }, second)).rejects.toThrow('todo is already running Counting.')
    expect(second).not.toHaveBeenCalled()
    // Another item, and the same id in another project, have their own.
    held('lid')
    held('todo', 'Counting', { project: 'p2' })
    expect(jobs.running('p1').map((one) => one.item)).toEqual(['todo', 'lid'])
    first.end('done')
    await first.done
    await expect(ran('kit', 'p1', { item: 'todo', label: 'Sorting' }, second)).resolves.toEqual({ verdict: 'no' })
  })

  test.each([
    ['no label', ''],
    ['a label of spaces', '  \n '],
    ['a label that is no string', 4]
  ])('is refused with %s', async (_what, label) => {
    await expect(jobs.run('kit', 'p1', { item: 'todo', label: label as string }, async () => ({ verdict: 'x' }))).rejects.toThrow('a job has a label')
    expect(jobs.running('p1')).toEqual([])
  })

  test('keeps its label to one line of at most 80 characters', () => {
    held('todo', `Counting\n${'x'.repeat(200)}`)
    const { label } = jobs.state('p1', 'todo')!
    expect(label).toHaveLength(80)
    expect(label.startsWith('Counting x')).toBe(true)
  })

  test(`keeps the last ${MOST_JOB_LINES} lines it says, each line of what is said, cut as an action's`, () => {
    const job = held()
    job.say('one\ntwo\r\n\nthree')
    expect(jobs.state('p1', 'todo')!.lines).toEqual(['one', 'two', 'three'])
    job.say('y'.repeat(ACTION_LINE_LIMIT + 50))
    expect(jobs.state('p1', 'todo')!.lines.at(-1)).toHaveLength(ACTION_LINE_LIMIT)
    for (let i = 0; i < MOST_JOB_LINES + 10; i++) job.say(`line ${i}`)
    const { lines } = jobs.state('p1', 'todo')!
    expect(MOST_JOB_LINES).toBe(200)
    expect(lines).toHaveLength(200)
    expect([lines[0], lines.at(-1)]).toEqual(['line 10', 'line 209'])
    expect(jobs.running('p1')[0].line).toBe('line 209')
  })

  test('hands out copies, and hears nothing said once it has ended', async () => {
    const job = held()
    job.say('one')
    jobs.state('p1', 'todo')!.lines.push('not said')
    expect(jobs.state('p1', 'todo')!.lines).toEqual(['one'])
    job.end('done')
    await job.done
    const before = changes.length
    job.say('late')
    expect(changes).toHaveLength(before)
  })

  test('tells of its start, of what it says, of a cancel and of its end', async () => {
    const job = held()
    job.say('a\nb')
    jobs.cancel('p1', 'todo')
    job.end('stopped')
    await job.done
    expect(changes).toEqual(['p1', 'p1', 'p1', 'p1'])
  })

  test('that throws is ended with why, which run rejects with, and is logged', async () => {
    const job = held()
    job.fail(new Error('no such file'))
    await expect(job.done).rejects.toThrow('no such file')
    expect(jobs.last('p1')[0].verdict).toBe('It failed: no such file')
    expect(logged).toEqual(['kit: its job "Counting" for todo threw: no such file'])
  })

  test('whose work throws before it answers a promise fails the same way', async () => {
    await expect(
      ran('kit', 'p1', { item: 'todo', label: 'Counting' }, () => {
        throw new Error('at once')
      })
    ).rejects.toThrow('at once')
    expect(jobs.state('p1', 'todo')).toBeNull()
    expect(jobs.last('p1')[0].verdict).toBe('It failed: at once')
  })

  test('that answers no verdict is refused in words', async () => {
    const done = ran('kit', 'p1', { item: 'todo', label: 'Counting' }, async () => ({}) as JobEnd)
    await expect(done).rejects.toThrow('Counting for todo gave no verdict.')
    expect(jobs.last('p1')[0].verdict).toBe('It gave no verdict.')
  })

  test('keeps its verdict to one line of 500 characters, and of its problems those it can read', async () => {
    const job = held()
    job.end(`Made.\n${'v'.repeat(600)}`, {
      problems: [{ message: 'one', severity: 'warning', ref: 'todo/title' }, null as never, { message: 4 } as never, { message: 'm'.repeat(3000), severity: 'nonsense' as never }]
    })
    await job.done
    const [{ verdict, problems }] = jobs.last('p1')
    expect(verdict).toHaveLength(500)
    expect(verdict.startsWith('Made. vv')).toBe(true)
    expect(problems).toEqual([{ message: 'one', severity: 'warning', ref: 'todo/title' }, { message: 'm'.repeat(2000) }])
  })

  test("keeps a problem's code and its place as a build's are kept", async () => {
    const job = held()
    const data = { x: 1.5, y: 2, left: undefined, on: new Date(0) }
    job.end('Routed.', { problems: [{ message: 'unrouted', code: 'c'.repeat(300), at: { view: 'todo/text', data } }] })
    await job.done
    expect(jobs.last('p1')[0].problems).toStrictEqual([
      // The data is what JSON makes of it.
      { message: 'unrouted', code: 'c'.repeat(200), at: { view: 'todo/text', data: { x: 1.5, y: 2, on: '1970-01-01T00:00:00.000Z' } } }
    ])
  })

  test('takes a place with 4 KB of data', async () => {
    const job = held()
    job.end('Routed.', { problems: [{ message: 'm', at: { view: 'todo/text', data: 'x'.repeat(4094) } }] })
    await expect(job.done).resolves.toMatchObject({ verdict: 'Routed.' })
    expect(jobs.last('p1')[0].problems).toHaveLength(1)
  })

  test.each<[string, unknown, string]>([
    ['more than 4 KB of data', 'x'.repeat(4095), 'answered a problem with more than 4 KB of data in its place'],
    ['data that is not JSON', 10n, "answered a problem whose place's data is not JSON"]
  ])('whose problem has a place with %s is refused, as a build is', async (_what, data, why) => {
    const job = held()
    job.end('Routed.', { problems: [{ message: 'fine' }, { message: 'm', at: { view: 'todo/text', data } }] })
    await expect(job.done).rejects.toThrow(`Counting for todo ${why}.`)
    expect(jobs.last('p1')).toMatchObject([{ verdict: `It ${why}.`, problems: [] }])
    expect(logged).toEqual([`kit: its job "Counting" for todo ${why}`])
    expect(jobs.state('p1', 'todo')).toBeNull()
  })

  test('last answers the last ended job of each item, newest first', async () => {
    for (const [item, verdict] of [['todo', 'first'], ['lid', 'second'], ['todo', 'third']]) {
      const job = held(item)
      job.end(verdict)
      await job.done
    }
    expect(jobs.last('p1').map(({ item, verdict }) => `${item} ${verdict}`)).toEqual(['todo third', 'lid second'])
    expect(jobs.last('p2')).toEqual([])
  })
})

describe('a job that is cancelled', () => {
  test('has its signal aborted, and is listed as cancelling until it ends', async () => {
    const job = held()
    expect(job.signal().aborted).toBe(false)
    jobs.cancel('p1', 'todo')
    expect(job.signal().aborted).toBe(true)
    expect(jobs.running('p1')[0].cancelling).toBe(true)
    job.end('Cancelled at 3.')
    await expect(job.done).resolves.toEqual({ verdict: 'Cancelled at 3.' })
    expect(jobs.last('p1')[0].verdict).toBe('Cancelled at 3.')
  })

  test('and throws, ends as "Cancelled.", with nothing logged', async () => {
    const job = held()
    jobs.cancel('p1', 'todo')
    job.fail(new Error('aborted'))
    await expect(job.done).rejects.toThrow('aborted')
    expect(jobs.last('p1')[0].verdict).toBe('Cancelled.')
    expect(logged).toEqual([])
  })

  test('and does not heed it is given up on after 10 s, which is logged', async () => {
    vi.useFakeTimers()
    const job = held()
    let outcome = 'running'
    job.done.then(() => (outcome = 'ended'), (e: Error) => (outcome = e.message))
    jobs.cancel('p1', 'todo')
    await vi.advanceTimersByTimeAsync(5000)
    // A second cancel does not give it more time.
    jobs.cancel('p1', 'todo')
    await vi.advanceTimersByTimeAsync(JOB_GIVE_UP_MS - 5001)
    expect(outcome).toBe('running')
    expect(logged).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(JOB_GIVE_UP_MS).toBe(10_000)
    expect(outcome).toBe('Counting for todo did not stop in 10 s.')
    expect(jobs.state('p1', 'todo')).toBeNull()
    expect(jobs.last('p1')[0].verdict).toBe('Cancelled. It did not stop in 10 s.')
    expect(logged).toEqual(['kit: its job "Counting" for todo did not stop in 10 s: it is given up on'])
    // What it does after that is of no one.
    const before = changes.length
    job.say('still here')
    job.end('at last')
    await vi.advanceTimersByTimeAsync(0)
    expect(changes).toHaveLength(before)
    expect(jobs.last('p1')[0].verdict).toBe('Cancelled. It did not stop in 10 s.')
    expect(jobs.takeLines('p1')).toBe('Counting for todo ended: Cancelled. It did not stop in 10 s.')
    expect(jobs.takeLines('p1')).toBe('')
  })

  test('as soon as it is told of is given up on like any other', async () => {
    vi.useFakeTimers()
    jobs.onChange((projectId) => jobs.cancel(projectId, 'todo'))
    const job = held()
    expect(job.signal().aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(JOB_GIVE_UP_MS)
    expect(jobs.state('p1', 'todo')).toBeNull()
  })

  test('with the toolkit that is released, and no other toolkit\'s', () => {
    const mine = held('todo')
    const theirs = held('lid', 'Counting', { owner: 'other' })
    const elsewhere = held('todo', 'Counting', { project: 'p2' })
    jobs.cancelOwner('kit')
    expect([mine, theirs, elsewhere].map((job) => job.signal().aborted)).toEqual([true, false, true])
  })

  test('with its project, and no other project\'s', () => {
    const mine = held('todo')
    const theirs = held('todo', 'Counting', { project: 'p2' })
    jobs.cancelProject('p1')
    expect([mine, theirs].map((job) => job.signal().aborted)).toEqual([true, false])
  })

  test('with its toolkit, once the toolkit is switched off in the project', () => {
    const off = held('todo')
    const on = held('lid', 'Counting', { owner: 'other' })
    const elsewhere = held('todo', 'Counting', { project: 'p2' })
    jobs.keepOwners('p1', (owner) => owner === 'other')
    expect([off, on, elsewhere].map((job) => job.signal().aborted)).toEqual([true, false, false])
  })

  test('with its item, once the project has it no more', () => {
    const gone = held('todo')
    const kept = held('lid')
    const theirs = held('todo', 'Counting', { project: 'p2' })
    jobs.keepItems('p1', (item) => item === 'lid')
    expect([gone, kept, theirs].map((job) => job.signal().aborted)).toEqual([true, false, false])
  })

  test('at a quit, which waits for it and after which none starts', async () => {
    expect(jobs.ending()).toBeNull()
    const one = held('todo')
    const two = held('lid', 'Counting', { project: 'p2' })
    // One that runs and was not cancelled is waited for by no one.
    expect(jobs.ending()).toBeNull()
    jobs.close()
    expect([one, two].map((job) => job.signal().aborted)).toEqual([true, true])
    let left = false
    void jobs.ending()!.then(() => (left = true))
    one.end('stopped')
    await settled()
    expect(left).toBe(false)
    two.fail(new Error('stopped'))
    await settled()
    expect(left).toBe(true)
    expect(jobs.ending()).toBeNull()
    await expect(jobs.run('kit', 'p1', { item: 'box', label: 'Counting' }, async () => ({ verdict: 'x' }))).rejects.toThrow('MOLDA is quitting: no job starts.')
  })

  test('and ignores a cancel of an item with no job', () => {
    expect(() => jobs.cancel('p1', 'todo')).not.toThrow()
    expect(changes).toEqual([])
  })
})

describe("what a prompt is told of jobs", () => {
  const ends = async (item: string, verdict: string, more: Partial<JobEnd> = {}, project = 'p1'): Promise<void> => {
    const job = held(item, 'Counting', { project })
    job.end(verdict, more)
    await job.done
  }

  test('is how each ended, oldest first, once; a running one is not told', async () => {
    held('box')
    await ends('todo', 'Counted to 3.')
    await ends('lid', 'Counted to 4.')
    await ends('pin', 'Counted to 5.', {}, 'p2')
    expect(jobs.takeLines('p1')).toBe('Counting for todo ended: Counted to 3.\nCounting for lid ended: Counted to 4.')
    expect(jobs.takeLines('p1')).toBe('')
    expect(jobs.takeLines('p2')).toBe('Counting for pin ended: Counted to 5.')
  })

  test('has at most 5 of its problems, errors first and notes last, and counts the rest', async () => {
    const problems: JobEnd['problems'] = [
      { message: 'i1', severity: 'info' },
      { message: 'w1', severity: 'warning' },
      { message: 'e1' },
      { message: 'w2', severity: 'warning' },
      { message: 'e2', severity: 'error', ref: 'todo/title' },
      { message: 'i2', severity: 'info' },
      { message: 'e3' }
    ]
    await ends('todo', 'Done.', { problems })
    expect(jobs.takeLines('p1').split('\n')).toEqual([
      'Counting for todo ended: Done.',
      '  - problem 3: e1',
      '  - problem 5: e2 (todo/title)',
      '  - problem 7: e3',
      '  - problem 2: warning: w1',
      '  - problem 4: warning: w2',
      '  - and 2 more'
    ])
  })

  test("says where a problem is as a build's is said: its ref, and the view of its place", async () => {
    await ends('todo', 'Done.', { problems: [{ message: 'two\nlines', ref: 'todo/title', at: { view: 'todo/text', data: 1 } }] })
    expect(jobs.takeLines('p1').split('\n')[1]).toBe('  - problem 1: two lines (todo/title) (in todo/text)')
  })

  test('is kept to its limit: the newest that fit, and how many more ended', async () => {
    const problems = Array.from({ length: 5 }, () => ({ message: 'm'.repeat(2000), ref: 'r'.repeat(200) }))
    for (const item of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) await ends(item, 'v'.repeat(500), { problems })
    const told = jobs.takeLines('p1')
    expect(told.length).toBeLessThanOrEqual(JOBS_LIMIT)
    expect(told.split('\n')[0]).toMatch(/^Counting for g ended: v+…$/)
    expect(told.split('\n').at(-1)).toBe('and 6 more jobs ended: call mcp__molda__jobs')
    expect(jobs.takeLines('p1')).toBe('')
  })

  test('counts one more as one', async () => {
    for (let i = 1; i <= 6; i++) await ends(`box-${i}`, 'ok')
    expect(jobs.takeLines('p1').split('\n').at(-1)).toBe('and 1 more job ended: call mcp__molda__jobs')
  })

  test('names at most 5 jobs', async () => {
    for (let i = 1; i <= 8; i++) await ends(`box-${i}`, 'ok')
    expect(jobs.takeLines('p1').split('\n')).toEqual([
      ...[4, 5, 6, 7, 8].map((i) => `Counting for box-${i} ended: ok`),
      'and 3 more jobs ended: call mcp__molda__jobs'
    ])
  })
})

describe('whether a job starts is told apart from how it ends', () => {
  test('an accepted job is told of while it runs, and `done` is another promise', async () => {
    let end!: (end: JobEnd) => void
    const asked = jobs.run('kit', 'p1', { item: 'todo', label: 'Counting' }, () => new Promise((resolve) => (end = resolve)))
    const accepted = await asked
    expect(accepted).toEqual({ done: expect.any(Promise) })
    expect(accepted.done).not.toBe(asked)
    expect(jobs.state('p1', 'todo')).not.toBeNull()
    end({ verdict: 'Counted.' })
    await expect(accepted.done).resolves.toEqual({ verdict: 'Counted.' })
  })

  test('it has the item at once: two asked in one tick are one job and one refusal', async () => {
    const work = () => new Promise<JobEnd>(() => {})
    const first = jobs.run('kit', 'p1', { item: 'todo', label: 'Counting' }, work)
    const second = jobs.run('kit', 'p1', { item: 'todo', label: 'Sorting' }, work)
    await expect(second).rejects.toThrow('todo is already running Counting.')
    await expect(first).resolves.toHaveProperty('done')
  })

  test.each<[string, () => Promise<JobEnd>, string]>([
    ['throws', () => { throw new Error('at once') }, 'at once'],
    ['rejects', () => Promise.reject(new Error('at once')), 'at once'],
    ['answers no verdict', async () => ({}) as JobEnd, 'Counting for todo gave no verdict.']
  ])('a job whose work %s at once is accepted, and `done` rejects', async (_what, work, why) => {
    const { done } = await jobs.run('kit', 'p1', { item: 'todo', label: 'Counting' }, work)
    await expect(done).rejects.toThrow(why)
  })

  test('a job that ends at once is accepted, and `done` resolves', async () => {
    const { done } = await jobs.run('kit', 'p1', { item: 'todo', label: 'Counting' }, async () => ({ verdict: 'Done.' }))
    await expect(done).resolves.toEqual({ verdict: 'Done.' })
  })

  test('a toolkit that looks at no `done` leaves no rejection unheard', async () => {
    const unheard: unknown[] = []
    const hear = (reason: unknown): void => void unheard.push(reason)
    process.on('unhandledRejection', hear)
    try {
      await jobs.run('kit', 'p1', { item: 'todo', label: 'Counting' }, async () => Promise.reject(new Error('nobody asks')))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(unheard).toEqual([])
    } finally {
      process.off('unhandledRejection', hear)
    }
  })
})
