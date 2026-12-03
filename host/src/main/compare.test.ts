import type { BuildRecord, ItemInfo, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { type CompareDeps, compareBuilds, DIFF_TIMEOUT_MS, MOST_DIFF_LINES } from './compare'

const project: ProjectInfo = { id: 'p0123456789ab', dir: '/work/lamp', name: 'lamp' }
const item: ItemInfo = { id: 'box', toolkit: 'kit', kind: 'part', dir: '/work/lamp/box' }

const record = (number: number, more: Partial<BuildRecord> = {}): BuildRecord => ({
  item: 'box', number, status: 'ok', startedAt: '', endedAt: '', verdict: `made ${number}`, problems: [], sources: {}, kept: true,
  counts: { error: 0, warning: 0, info: 0 }, ...more
})

/** Newest first. */
let records: BuildRecord[]
let kind: KindDef
let found: { problem: string } | null
let diff: ReturnType<typeof vi.fn<NonNullable<KindDef['diff']>>>
let logged: string[]
let askedOn: Array<ReadonlySet<string> | undefined>

const deps: CompareDeps = {
  items: {
    find: async (_project, _id, on) => {
      askedOn.push(on)
      return found ?? { item, kind }
    }
  },
  builds: {
    latest: (_id, most = 1) => records.slice(0, most),
    out: (_id, number) => (records.find((one) => one.number === number)?.kept ? `/out/${number}` : null)
  },
  toolkitName: () => 'Kit',
  log: (line) => logged.push(line)
}

const compare = (ask: { from?: number; to?: number } = {}) => compareBuilds(deps, project, { item: 'box', ...ask })

beforeEach(() => {
  records = [record(3), record(2, { status: 'failed' }), record(1)]
  diff = vi.fn(async () => ({ lines: ['Added: lid'], data: { added: ['lid'] } }))
  kind = { kind: 'part', name: 'Part', sources: ['*'], build: async () => ({ ok: true, verdict: '' }), diff }
  found = null
  logged = []
  askedOn = []
})
afterEach(() => vi.useRealTimers())

describe('comparing two builds of an item', () => {
  test("takes the newest good one and the good one before, and answers the kind's lines and data", async () => {
    expect(await compare()).toEqual({ ok: true, from: 1, to: 3, lines: ['Added: lid'], data: { added: ['lid'] } })
    const [told, from, to, ctx] = diff.mock.calls[0]
    expect(told).toEqual(item)
    expect(from).toEqual({ record: record(1), out: '/out/1' })
    expect(to).toEqual({ record: record(3), out: '/out/3' })
    expect(ctx.project).toEqual(project)
    expect(ctx.signal.aborted).toBe(false)
  })

  test('takes the two it is told, a failed one among them', async () => {
    expect(await compare({ from: 2, to: 1 })).toMatchObject({ ok: true, from: 2, to: 1 })
  })

  test("asks for the item with the session's toolkits", async () => {
    const on = new Set(['kit'])
    await compareBuilds(deps, project, { item: 'box' }, on)
    expect(askedOn).toEqual([on])
  })

  test('answers no data where the diff gives none', async () => {
    diff.mockResolvedValue({ lines: [] })
    expect(await compare()).toEqual({ ok: true, from: 1, to: 3, lines: [], data: null })
  })

  test('keeps what JSON makes of the data', async () => {
    diff.mockResolvedValue({ lines: [], data: { at: new Date(0), no: undefined } })
    expect(await compare()).toMatchObject({ data: { at: '1970-01-01T00:00:00.000Z' } })
  })

  test('keeps the lines to one line each, and to so many of them', async () => {
    diff.mockResolvedValue({ lines: ['a\n  b', 'x'.repeat(2000), ...Array.from({ length: MOST_DIFF_LINES }, (_, i) => `${i}`)] })
    const answer = await compare()
    if (!answer.ok) throw new Error(answer.problem)
    expect(answer.lines[0]).toBe('a b')
    expect(answer.lines[1]).toHaveLength(500)
    expect(answer.lines).toHaveLength(MOST_DIFF_LINES + 1)
    expect(answer.lines.at(-1)).toBe('2 more lines are left out.')
  })
})

describe('what is refused', () => {
  const refusal = async (ask: { from?: number; to?: number } = {}) => {
    const answer = await compare(ask)
    expect(diff).not.toHaveBeenCalled()
    return answer.ok ? 'not refused' : answer.problem
  }

  test('an item that cannot be asked', async () => {
    found = { problem: 'Kit is switched off in this project' }
    expect(await refusal()).toBe('box cannot be compared: Kit is switched off in this project.')
  })

  test('an item whose kind does not build', async () => {
    kind = { kind: 'part', name: 'Part' }
    expect(await refusal()).toBe('box is not built, so it has no builds to compare.')
  })

  test('an item with no builds, or no two good ones', async () => {
    records = []
    expect(await refusal()).toBe('box has no builds yet.')
    records = [record(1, { status: 'failed' })]
    expect(await refusal()).toBe('box has no good build to compare.')
    records = [record(2, { status: 'failed' }), record(1)]
    expect(await refusal()).toBe('box has no good build before #1 to compare it with.')
  })

  test('a build that is not there, and one build twice', async () => {
    expect(await refusal({ from: 9 })).toBe('box has no build #9.')
    expect(await refusal({ from: 3, to: 3 })).toBe('Pick two different builds: both are #3.')
  })

  test('a build whose folder is gone, on either side', async () => {
    records = [record(8), record(7, { kept: false }), record(6)]
    const words = '#7 is no longer kept: the newest 5 and the newest good one are'
    expect(await refusal({ from: 7 })).toBe(words)
    expect(await refusal({ from: 6, to: 7 })).toBe(words)
  })

  test('a build whose folder goes while the diff runs', async () => {
    diff.mockImplementation(async () => {
      records[2].kept = false
      return { lines: ['late'] }
    })
    expect(await compare()).toEqual({ ok: false, problem: '#1 is no longer kept: the newest 5 and the newest good one are' })
  })
})

describe('a diff that gives no words', () => {
  const shown = (line: string) => ({ ok: true, from: 1, to: 3, lines: [line], data: null })

  test('a kind with no diff is said to have none', async () => {
    delete kind.diff
    expect(await compare()).toEqual(shown('Kit has no words for what changed'))
  })

  test('one that throws is said in words and logged', async () => {
    diff.mockRejectedValue(new Error('no facts'))
    expect(await compare()).toEqual(shown('Kit could not say what changed: no facts'))
    expect(logged).toEqual(['Kit could not say what changed: no facts'])
  })

  test('one that takes more than 30 s has its signal aborted, and is said to be slow', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    diff.mockImplementation((_item, _from, _to, ctx) => {
      signal = ctx.signal
      return new Promise(() => {})
    })
    const answer = compare()
    await vi.advanceTimersByTimeAsync(DIFF_TIMEOUT_MS - 1)
    expect(signal!.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await answer).toEqual(shown('Kit did not say what changed in 30 s.'))
    expect(signal!.aborted).toBe(true)
  })

  test('one that answers no lines of words', async () => {
    for (const value of [null, {}, { lines: 'x' }, { lines: [1] }]) {
      diff.mockResolvedValue(value as never)
      expect(await compare()).toEqual(shown('Kit gave no answer MOLDA could read about what changed.'))
    }
  })

  test('one whose data is more than 1 MB, or is not JSON', async () => {
    diff.mockResolvedValue({ lines: ['a'], data: 'x'.repeat(1024 * 1024) })
    expect(await compare()).toEqual(shown('Kit answered more than 1 MB of data about what changed.'))
    diff.mockResolvedValue({ lines: ['a'], data: 1n })
    expect(await compare()).toEqual(shown('Kit answered data about what changed that is not JSON.'))
    diff.mockResolvedValue({ lines: ['a'], data: 'x'.repeat(1024 * 1024 - 2) })
    expect(await compare()).toMatchObject({ lines: ['a'] })
  })
})
