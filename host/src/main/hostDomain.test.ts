import type { SessionPart } from '@molda/sdk'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { CONTEXT_LIMIT, CONTEXT_TIMEOUT_MS, HOST_LIMIT, HostDomain, type HostBuilds, lookingLine, MOST_HOLDS, PART_LIMIT, STOP_LIMIT, STOP_TIMEOUT_MS } from './hostDomain'
import { SELECTION_LIMIT } from './selection'
import { MOST_VIEW } from './window'

const project = { id: 'p000000000000', dir: '/work/lamp', name: 'lamp' }

/** A host's builds that say nothing, and hold a turn with what `hold` answers. */
const holding = (hold: () => string | null | Promise<string | null>): HostBuilds => ({
  turnBegins: () => {},
  lines: () => '',
  turnBuilds: () => undefined,
  hold: async () => hold()
})

afterEach(() => vi.useRealTimers())

describe('what the toolkits add to a prompt', () => {
  test('with no parts it is NO_DOMAIN: no text, no block', async () => {
    const domain = new HostDomain()
    expect(await domain.promptContext(project, 'hello')).toEqual({ text: '', sentMarkIds: [] })
    expect(await domain.stopAnswer(project, ['hello'])).toBeNull()
  })

  test('each part is asked with the project and the prompt, at once, and listed in load order', async () => {
    const domain = new HostDomain()
    const asked: unknown[] = []
    let first!: (text: string) => void
    domain.set('one', 'One', { promptContext: (p, prompt) => (asked.push([p, prompt]), new Promise<string>((resolve) => (first = resolve))) })
    domain.set('two', 'Two', {
      promptContext: () => {
        // Asked while the first still thinks: it answers the first.
        first('late')
        return 'early'
      }
    })
    domain.set('three', 'Three', {})
    expect((await domain.promptContext(project, 'hello')).text).toBe('One:\nlate\nTwo:\nearly')
    expect(asked).toEqual([[project, 'hello']])
  })

  test('a part with nothing to say has no heading', async () => {
    const domain = new HostDomain()
    domain.set('quiet', 'Quiet', { promptContext: () => '' })
    domain.set('blank', 'Blank', { promptContext: async () => ' \n ' })
    expect((await domain.promptContext(project, 'p')).text).toBe('')
  })

  test('each part is headed by its toolkit name and cut to PART_LIMIT; the whole to CONTEXT_LIMIT', async () => {
    const domain = new HostDomain()
    domain.set('a', 'Alpha', { promptContext: () => 'a'.repeat(PART_LIMIT * 2) })
    const one = (await domain.promptContext(project, 'p')).text
    expect(one.startsWith('Alpha:\naaa')).toBe(true)
    expect(one.length).toBeLessThanOrEqual('Alpha:\n'.length + PART_LIMIT)
    expect(one.length).toBeGreaterThan(PART_LIMIT - 100)
    expect(one).toContain('(cut: ')
    for (const id of ['b', 'c', 'd']) domain.set(id, id, { promptContext: () => id.repeat(PART_LIMIT) })
    const all = (await domain.promptContext(project, 'p')).text
    expect(all.length).toBeLessThanOrEqual(CONTEXT_LIMIT)
    expect(all.length).toBeGreaterThan(CONTEXT_LIMIT - PART_LIMIT)
  })

  test('a part that throws or is slower than CONTEXT_TIMEOUT_MS adds nothing; the others still do', async () => {
    vi.useFakeTimers()
    const logged: string[] = []
    const domain = new HostDomain({ log: (id, message) => logged.push(`${id}: ${message}`) })
    domain.set('thrown', 'Thrown', {
      promptContext: () => {
        throw new Error('boom')
      }
    })
    domain.set('slow', 'Slow', { promptContext: () => new Promise<string>(() => {}) })
    domain.set('odd', 'Odd', { promptContext: () => 4 as unknown as string })
    domain.set('good', 'Good', { promptContext: async () => 'here' })
    const asked = domain.promptContext(project, 'p')
    await vi.advanceTimersByTimeAsync(CONTEXT_TIMEOUT_MS)
    expect((await asked).text).toBe('Good:\nhere')
    expect(logged.sort()).toEqual([
      'odd: promptContext gave something that is no text',
      'slow: promptContext did not answer in 4 s',
      'thrown: promptContext failed: boom'
    ])
  })

  test('a part that was removed is asked no more', async () => {
    const domain = new HostDomain()
    domain.set('a', 'Alpha', { promptContext: () => 'x' })
    domain.remove('a')
    expect((await domain.promptContext(project, 'p')).text).toBe('')
  })
})

describe("what the host adds to a prompt of its own", () => {
  test("its lines come before the toolkits', with no heading, asked with the project", async () => {
    const asked: unknown[] = []
    const domain = new HostDomain({ own: async (p) => (asked.push(p), 'Selected (scene): box') })
    domain.set('a', 'Alpha', { promptContext: () => 'x' })
    expect((await domain.promptContext(project, 'p')).text).toBe('Selected (scene): box\nAlpha:\nx')
    expect(asked).toEqual([project])
  })

  test('its lines are said with every toolkit switched off in the project', async () => {
    const domain = new HostDomain({ own: () => 'Selected (scene): box', switchedOn: () => new Set() })
    domain.set('a', 'Alpha', { promptContext: () => 'x' })
    expect((await domain.promptContext(project, 'p')).text).toBe('Selected (scene): box')
  })

  test('with nothing of its own to say it adds no line', async () => {
    const domain = new HostDomain({ own: () => '' })
    expect((await domain.promptContext(project, 'p')).text).toBe('')
    domain.set('a', 'Alpha', { promptContext: () => 'x' })
    expect((await domain.promptContext(project, 'p')).text).toBe('Alpha:\nx')
  })

  test("its part is cut to HOST_LIMIT, and is still there when the toolkits' fill the rest", async () => {
    const domain = new HostDomain({ own: () => 'h'.repeat(HOST_LIMIT * 2) })
    const alone = (await domain.promptContext(project, 'p')).text
    expect(HOST_LIMIT).toBe(2000)
    expect(alone.length).toBeLessThanOrEqual(HOST_LIMIT)
    for (const id of ['a', 'b', 'c', 'd']) domain.set(id, id, { promptContext: () => id.repeat(PART_LIMIT) })
    const all = (await domain.promptContext(project, 'p')).text
    expect(all.startsWith(alone)).toBe(true)
    expect(all.length).toBeLessThanOrEqual(CONTEXT_LIMIT)
  })

  test("its lines that fail or are too slow are left out and logged; the toolkits' are still there", async () => {
    vi.useFakeTimers()
    const logged: string[] = []
    for (const own of [() => Promise.reject(new Error('boom')), () => new Promise<string>(() => {})]) {
      const domain = new HostDomain({ own, log: (id, message) => logged.push(`${id}: ${message}`) })
      domain.set('good', 'Good', { promptContext: () => 'here' })
      const asked = domain.promptContext(project, 'p')
      await vi.advanceTimersByTimeAsync(CONTEXT_TIMEOUT_MS)
      expect((await asked).text).toBe('Good:\nhere')
    }
    expect(logged).toEqual(['molda: promptContext failed: boom', 'molda: promptContext did not answer in 4 s'])
  })
})

describe('whether a turn may end', () => {
  test("a Stop's answer is the host's hold alone", async () => {
    const asked: string[] = []
    // What a toolkit of an older SDK still hands in: it is not asked.
    const old = { stopHold: () => (asked.push('a'), 'mine') } as unknown as SessionPart
    for (const domain of [new HostDomain(), new HostDomain({ builds: holding(() => null) })]) {
      domain.set('a', 'Alpha', old)
      expect(await domain.stopAnswer(project, ['i1'])).toBeNull()
    }
    expect(asked).toEqual([])
  })

  test('the same prompts are held MOST_HOLDS times, then let go', async () => {
    const domain = new HostDomain({ builds: holding(() => 'not yet') })
    for (let i = 0; i < MOST_HOLDS; i++) expect(await domain.stopAnswer(project, ['i1'])).toEqual({ decision: 'block', reason: 'not yet' })
    expect(await domain.stopAnswer(project, ['i1'])).toBeNull()
    expect(await domain.stopAnswer(project, ['i1'])).toBeNull()
    // Another turn is held anew, and another project's turns count for themselves.
    expect(await domain.stopAnswer(project, ['i2'])).not.toBeNull()
  })

  test('a new prompt begins a new turn; one folded into the turn at work does not', async () => {
    const domain = new HostDomain({ builds: holding(() => 'wait') })
    for (let i = 0; i < MOST_HOLDS; i++) await domain.stopAnswer(project, [])
    expect(await domain.stopAnswer(project, [])).toBeNull()
    await domain.promptContext(project, 'folded', true)
    expect(await domain.stopAnswer(project, [])).toBeNull()
    await domain.promptContext(project, 'next')
    expect(await domain.stopAnswer(project, [])).not.toBeNull()
  })

  test('the reason is cut to STOP_LIMIT, and a blank one holds nothing', async () => {
    const domain = new HostDomain({ builds: holding(() => 'r'.repeat(STOP_LIMIT * 2)) })
    const held = await domain.stopAnswer(project, ['i1'])
    expect(held!.reason.length).toBeLessThanOrEqual(STOP_LIMIT)
    expect(await new HostDomain({ builds: holding(() => ' \n ') }).stopAnswer(project, ['i1'])).toBeNull()
  })

  test('a hold that does not answer is passed over after STOP_TIMEOUT_MS, and logged', async () => {
    vi.useFakeTimers()
    const logged: string[] = []
    const domain = new HostDomain({ log: (id, message) => logged.push(`${id}: ${message}`), builds: holding(() => new Promise<string>(() => {})) })
    let answer: unknown = 'none yet'
    void domain.stopAnswer(project, ['i1']).then((a) => (answer = a))
    await vi.advanceTimersByTimeAsync(STOP_TIMEOUT_MS - 1)
    expect(answer).toBe('none yet')
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBeNull()
    expect(STOP_TIMEOUT_MS).toBe(20_000)
    expect(logged).toEqual(['molda: stopHold did not answer in 20 s'])
  })
})

describe('a toolkit that is switched off in the project', () => {
  test('adds no line to a prompt, and is not asked', async () => {
    const asked: string[] = []
    const domain = new HostDomain({ switchedOn: (id) => (id === project.id ? new Set(['two']) : undefined) })
    for (const id of ['one', 'two']) {
      domain.set(id, id, { promptContext: () => (asked.push(`prompt ${id}`), `${id} here`) })
    }
    expect((await domain.promptContext(project, 'p')).text).toBe('two:\ntwo here')
    expect(asked).toEqual(['prompt two'])
  })
})

describe('the view the person looks at', () => {
  test('is one line, and none before the window has said', () => {
    expect(lookingLine('todo/text')).toBe('Looking at: todo/text')
    expect(lookingLine(null)).toBe('')
  })

  test("with the longest selection there is, it stays within the host's part of a prompt", () => {
    expect(`${lookingLine('v'.repeat(MOST_VIEW))}\n${'s'.repeat(SELECTION_LIMIT)}`.length).toBeLessThanOrEqual(HOST_LIMIT)
  })
})

describe('how the jobs that ended did', () => {
  test("is said once the parts have answered, after the host's own lines and before the marks and the toolkits'", async () => {
    const asked: string[] = []
    let answer!: (lines: string) => void
    const domain = new HostDomain({
      own: () => 'Looking at: map',
      jobs: (id) => (asked.push(id), 'Counting for box ended: done'),
      marks: () => ({ text: 'Marks', ids: [] })
    })
    domain.set('a', 'Alpha', { promptContext: () => new Promise<string>((resolve) => (answer = resolve)) })
    const told = domain.promptContext(project, 'p')
    await new Promise((resolve) => setImmediate(resolve))
    // Not taken while the prompt may still be a while: what is taken, the prompt carries.
    expect(asked).toEqual([])
    answer('here')
    expect((await told).text).toBe('Looking at: map\nCounting for box ended: done\nMarks\nAlpha:\nhere')
    expect(asked).toEqual([project.id])
  })

  test('costs the prompt nothing else when it fails, which is logged', async () => {
    const logged: string[] = []
    const domain = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      own: () => 'Looking at: map',
      jobs: () => {
        throw new Error('boom')
      }
    })
    expect((await domain.promptContext(project, 'p')).text).toBe('Looking at: map')
    expect(logged).toEqual(['molda: jobs failed: boom'])
  })
})

describe('that the person went back', () => {
  test("is said once the parts have answered, after the host's own lines and before the builds', whose numbers it names", async () => {
    const asked: string[] = []
    let answer!: (lines: string) => void
    const domain = new HostDomain({
      own: () => 'Looking at: map',
      wentBack: (id) => (asked.push(id), 'The person went back: box to #12 (2 files written, 1 removed); this is #15.'),
      builds: { turnBegins: () => {}, lines: () => 'Build box #15 ok: made', hold: async () => null, turnBuilds: () => undefined }
    })
    domain.set('a', 'Alpha', { promptContext: () => new Promise<string>((resolve) => (answer = resolve)) })
    const told = domain.promptContext(project, 'p')
    await new Promise((resolve) => setImmediate(resolve))
    expect(asked).toEqual([])
    answer('here')
    expect((await told).text).toBe('Looking at: map\nThe person went back: box to #12 (2 files written, 1 removed); this is #15.\nBuild box #15 ok: made\nAlpha:\nhere')
    expect(asked).toEqual([project.id])
  })

  test('costs the prompt nothing else when it fails, which is logged', async () => {
    const logged: string[] = []
    const domain = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      own: () => 'Looking at: map',
      wentBack: () => {
        throw new Error('boom')
      }
    })
    expect((await domain.promptContext(project, 'p')).text).toBe('Looking at: map')
    expect(logged).toEqual(['molda: going back failed: boom'])
  })
})

describe("what the person changed in a toolkit's panel", () => {
  const line = 'The person changed wing/study.json in Kit\'s panel; #4 builds it. Read it again before you change it.'

  test("is said after the going back and before the builds', once the parts have answered", async () => {
    const asked: string[] = []
    let answer!: (lines: string) => void
    const domain = new HostDomain({
      own: () => 'Looking at: map',
      wentBack: () => 'The person went back: box to #12 (1 file written, 0 removed); this is #15.',
      edited: (id) => (asked.push(id), line),
      builds: { turnBegins: () => {}, lines: () => 'Build wing #4 ok: made', hold: async () => null, turnBuilds: () => undefined }
    })
    domain.set('a', 'Alpha', { promptContext: () => new Promise<string>((resolve) => (answer = resolve)) })
    const told = domain.promptContext(project, 'p')
    await new Promise((resolve) => setImmediate(resolve))
    expect(asked).toEqual([])
    answer('here')
    expect((await told).text).toBe(
      `Looking at: map\nThe person went back: box to #12 (1 file written, 0 removed); this is #15.\n${line}\nBuild wing #4 ok: made\nAlpha:\nhere`
    )
    expect(asked).toEqual([project.id])
  })

  test("is cut to the host's limit, and costs the prompt nothing else when it fails, which is logged", async () => {
    const domain = new HostDomain({ edited: () => 'x'.repeat(HOST_LIMIT + 50) })
    expect((await domain.promptContext(project, 'p')).text.length).toBeLessThanOrEqual(HOST_LIMIT)
    const logged: string[] = []
    const failing = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      own: () => 'Looking at: map',
      edited: () => {
        throw new Error('boom')
      }
    })
    expect((await failing.promptContext(project, 'p')).text).toBe('Looking at: map')
    expect(logged).toEqual(['molda: the changes made in panels failed: boom'])
  })
})

describe('the marks that go with a prompt', () => {
  test("their line comes after the host's own and before the toolkits', and the prompt carries their ids", async () => {
    const domain = new HostDomain({ own: () => 'Selected (scene): box', marks: () => ({ text: 'Marks with this prompt: #3 on box: "a"', ids: ['3'] }) })
    domain.set('a', 'Alpha', { promptContext: () => 'a here' })
    expect(await domain.promptContext(project, 'p')).toEqual({
      text: 'Selected (scene): box\nMarks with this prompt: #3 on box: "a"\nAlpha:\na here',
      sentMarkIds: ['3']
    })
  })

  test('are taken once the rest of the prompt is ready, so that none is taken for a prompt that is not answered', async () => {
    vi.useFakeTimers()
    const taken: string[] = []
    const domain = new HostDomain({ marks: (p) => (taken.push(p.id), { text: 'Marks', ids: ['1'] }) })
    domain.set('slow', 'Slow', { promptContext: () => new Promise<string>(() => {}) })
    const answered = domain.promptContext(project, 'p')
    await vi.advanceTimersByTimeAsync(CONTEXT_TIMEOUT_MS - 1)
    expect(taken).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(await answered).toEqual({ text: 'Marks', sentMarkIds: ['1'] })
    expect(taken).toEqual([project.id])
  })

  test("are not cut with the host's other lines", async () => {
    expect(HOST_LIMIT).toBe(2000)
    const domain = new HostDomain({ own: () => 'o'.repeat(HOST_LIMIT * 2), marks: () => ({ text: 'm'.repeat(900), ids: ['1'] }) })
    expect((await domain.promptContext(project, 'p')).text).toContain('m'.repeat(900))
  })

  test('that cannot be taken cost the prompt nothing else', async () => {
    const logged: string[] = []
    const domain = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      own: () => 'own',
      marks: () => {
        throw new Error('boom')
      }
    })
    expect(await domain.promptContext(project, 'p')).toEqual({ text: 'own', sentMarkIds: [] })
    expect(logged).toEqual(['molda: marks failed: boom'])
  })
})

describe("the brief's line", () => {
  test("comes after the marks' and before the toolkits', asked with the project once the rest is ready", async () => {
    vi.useFakeTimers()
    const asked: string[] = []
    const domain = new HostDomain({ marks: () => ({ text: 'Marks', ids: ['1'] }), brief: (p) => (asked.push(p.id), 'Brief: 1 entry') })
    domain.set('slow', 'Slow', { promptContext: () => new Promise<string>(() => {}) })
    domain.set('a', 'Alpha', { promptContext: () => 'a here' })
    const answered = domain.promptContext(project, 'p')
    await vi.advanceTimersByTimeAsync(CONTEXT_TIMEOUT_MS - 1)
    expect(asked).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect((await answered).text).toBe('Marks\nBrief: 1 entry\nAlpha:\na here')
    expect(asked).toEqual([project.id])
  })

  test('is not cut with the lines before it', async () => {
    const domain = new HostDomain({ own: () => 'o'.repeat(HOST_LIMIT * 2), marks: () => ({ text: 'm'.repeat(900), ids: ['1'] }), brief: () => 'b'.repeat(900) })
    expect((await domain.promptContext(project, 'p')).text).toContain('b'.repeat(900))
  })

  test('that cannot be made costs the prompt nothing else', async () => {
    const logged: string[] = []
    const domain = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      own: () => 'own',
      brief: () => {
        throw new Error('boom')
      }
    })
    expect((await domain.promptContext(project, 'p')).text).toBe('own')
    expect(logged).toEqual(['molda: brief failed: boom'])
  })
})
