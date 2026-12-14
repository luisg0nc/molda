import type { BuildRecord, ItemInfo, KindDef, Need } from '@molda/sdk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { MOST_NEEDS_KEPT } from '../shared/needs'
import type { ProjectInfo } from '../shared/project'
import { goodBuild, NeedsDesk, type NeedsDeps } from './needs'

const project: ProjectInfo = { id: 'p000000000000', dir: '/a/lamp', name: 'lamp' }
const item: ItemInfo = { id: 'a', toolkit: 'example', kind: 'bolt', dir: '/a/lamp/a' }

const line = (key: string): Need => ({ key, group: 'buy', count: 2, name: `Line ${key}` })

type Needs = NonNullable<KindDef['needs']>
let needs: ReturnType<typeof vi.fn<Needs>>
let kind: KindDef
let version: string | undefined
let found: { item: ItemInfo; kind: KindDef } | { problem: string }
let good: (number?: number) => { number: number; out: string } | { problem: string }
let logged: string[]

function desk(over: Partial<NeedsDeps> = {}): NeedsDesk {
  return new NeedsDesk({
    find: async () => found,
    good: (_project, _item, number) => good(number),
    toolkitName: () => 'Example',
    toolkitVersion: () => version,
    log: (toolkit, text) => logged.push(`${toolkit}: ${text}`),
    ...over
  })
}

beforeEach(() => {
  needs = vi.fn<Needs>(async () => [line('a'), line('b')])
  kind = { kind: 'bolt', name: 'Bolt', needs }
  version = '1.0.0'
  found = { item, kind }
  good = (number) => ({ number: number ?? 3, out: `/a/lamp/.molda/example/builds/a/${number ?? 3}` })
  logged = []
})

describe('what an item needs, asked of its kind', () => {
  test('a kind with no needs answers null and is never asked', async () => {
    found = { item, kind: { kind: 'bolt', name: 'Bolt' } }
    expect(await desk().ask(project, 'a')).toBeNull()
    expect(needs).not.toHaveBeenCalled()
  })

  test('the newest good build is asked, and the answer names it', async () => {
    expect(await desk().ask(project, 'a')).toEqual({ build: 3, needs: [line('a'), line('b')] })
    expect(needs).toHaveBeenCalledWith(item, expect.objectContaining({ project, build: { number: 3, out: '/a/lamp/.molda/example/builds/a/3' } }))
  })

  test('a build that is named is asked with its own folder', async () => {
    expect(await desk().ask(project, 'a', 2)).toMatchObject({ build: 2 })
    expect(needs.mock.calls[0]![1].build).toEqual({ number: 2, out: '/a/lamp/.molda/example/builds/a/2' })
  })

  test('an answer is held to its limits: lines left out are counted', async () => {
    needs.mockResolvedValue([line('a'), line('a'), { key: 'a b', group: 'buy', count: 1, name: 'x' }] as Need[])
    expect(await desk().ask(project, 'a')).toEqual({ build: 3, needs: [line('a')], leftOut: 2 })
  })

  test('the answer is a copy: what a caller changes is not what is kept', async () => {
    const d = desk()
    const first = await d.ask(project, 'a')
    first!.needs.length = 0
    expect((await d.ask(project, 'a'))!.needs).toHaveLength(2)
  })
})

describe('what is refused, in words', () => {
  test('an item that is not ready says why find says', async () => {
    found = { problem: 'its toolkit is switched off' }
    await expect(desk().ask(project, 'a')).rejects.toThrow('a is not ready to say what it needs: its toolkit is switched off.')
    expect(needs).not.toHaveBeenCalled()
  })

  test('no good build says what good says', async () => {
    good = () => ({ problem: 'a has no good build yet.' })
    await expect(desk().ask(project, 'a')).rejects.toThrow('a has no good build yet.')
    good = () => ({ problem: '#1 of a is not a good build that is kept.' })
    await expect(desk().ask(project, 'a', 1)).rejects.toThrow('#1 of a is not a good build that is kept.')
  })

  test('a throw is said with the toolkit named', async () => {
    needs.mockRejectedValue(new Error('no price list'))
    await expect(desk().ask(project, 'a')).rejects.toThrow('Example could not say what a needs: no price list')
    expect(logged).toEqual(['example: what a needs could not be said: no price list'])
  })

  test('a getter that throws in what the kind answered is a refusal in words, not a raw throw', async () => {
    const hostile = { get key(): string { throw new Error('boom') }, group: 'buy', count: 1, name: 'x' }
    needs.mockResolvedValue([hostile] as unknown as Need[])
    await expect(desk().ask(project, 'a')).rejects.toThrow('Example could not say what a needs: boom')
    expect(logged).toEqual(['example: what a needs could not be said: boom'])
    const proxy = new Proxy([], { get() { throw new Error('proxy') } })
    needs.mockResolvedValue(proxy as unknown as Need[])
    await expect(desk().ask(project, 'a')).rejects.toThrow('Example could not say what a needs: proxy')
  })

  test('an answer that is no list is refused', async () => {
    needs.mockResolvedValue({ key: 'a' } as never)
    await expect(desk().ask(project, 'a')).rejects.toThrow('Example answered what is no list of needs for a.')
  })

  test('a slow kind is let go, and its signal aborts', async () => {
    let seen: AbortSignal | undefined
    needs.mockImplementation((_item, ctx) => ((seen = ctx.signal), new Promise<Need[]>(() => undefined)))
    await expect(desk({ timeoutMs: 20 }).ask(project, 'a')).rejects.toThrow('Example did not say what a needs within 0.02 s.')
    expect(seen?.aborted).toBe(true)
  })

  test('the real limit is 5 s', async () => {
    vi.useFakeTimers()
    try {
      needs.mockImplementation(() => new Promise<Need[]>(() => undefined))
      const asked = desk().ask(project, 'a')
      const failed = expect(asked).rejects.toThrow('Example did not say what a needs within 5 s.')
      await vi.advanceTimersByTimeAsync(5_000)
      await failed
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('what is kept', () => {
  test('the second ask of one key calls the kind once', async () => {
    const d = desk()
    await d.ask(project, 'a')
    await d.ask(project, 'a')
    expect(needs).toHaveBeenCalledTimes(1)
  })

  test('two asks at once call it once', async () => {
    const d = desk()
    const [one, two] = await Promise.all([d.ask(project, 'a'), d.ask(project, 'a')])
    expect(needs).toHaveBeenCalledTimes(1)
    expect(one).toEqual(two)
  })

  test('another build, item, project or toolkit version is another key', async () => {
    const d = desk()
    await d.ask(project, 'a')
    await d.ask(project, 'a', 2)
    await d.ask({ ...project, id: 'p111111111111' }, 'a')
    version = '1.1.0'
    await d.ask(project, 'a')
    expect(needs).toHaveBeenCalledTimes(4)
  })

  test('a rejection is not kept', async () => {
    needs.mockRejectedValueOnce(new Error('later'))
    const d = desk()
    await expect(d.ask(project, 'a')).rejects.toThrow('later')
    expect(await d.ask(project, 'a')).toMatchObject({ build: 3 })
    expect(needs).toHaveBeenCalledTimes(2)
  })

  test('past the most kept, the oldest is asked again', async () => {
    const d = desk()
    for (let n = 1; n <= MOST_NEEDS_KEPT + 1; n++) await d.ask(project, 'a', n)
    expect(needs).toHaveBeenCalledTimes(MOST_NEEDS_KEPT + 1)
    await d.ask(project, 'a', MOST_NEEDS_KEPT + 1)
    expect(needs).toHaveBeenCalledTimes(MOST_NEEDS_KEPT + 1)
    await d.ask(project, 'a', 1)
    expect(needs).toHaveBeenCalledTimes(MOST_NEEDS_KEPT + 2)
  })
})

describe('release and close', () => {
  const hang = (): { signals: AbortSignal[] } => {
    const signals: AbortSignal[] = []
    needs.mockImplementation((_item, ctx) => (signals.push(ctx.signal), new Promise<Need[]>(() => undefined)))
    return { signals }
  }

  test("a toolkit's release aborts a call under way, which then rejects", async () => {
    const { signals } = hang()
    const d = desk()
    const asked = d.ask(project, 'a')
    const failed = expect(asked).rejects.toThrow('Example was unloaded')
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    d.release('example')
    expect(signals[0]!.aborted).toBe(true)
    await failed
  })

  test("a release drops the toolkit's kept answers and no other's", async () => {
    const d = desk()
    await d.ask(project, 'a')
    d.release('another')
    await d.ask(project, 'a')
    expect(needs).toHaveBeenCalledTimes(1)
    d.release('example')
    await d.ask(project, 'a')
    expect(needs).toHaveBeenCalledTimes(2)
  })

  test("a project's close aborts its calls and drops its answers, and no other project's", async () => {
    const d = desk()
    await d.ask(project, 'a')
    await d.ask({ ...project, id: 'p111111111111' }, 'a')
    d.closed(project.id)
    await d.ask(project, 'a')
    await d.ask({ ...project, id: 'p111111111111' }, 'a')
    expect(needs).toHaveBeenCalledTimes(3)

    const { signals } = hang()
    const asked = d.ask(project, 'a', 9)
    const failed = expect(asked).rejects.toThrow('Example')
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    d.closed(project.id)
    expect(signals[0]!.aborted).toBe(true)
    await failed
  })

  test("a project closed while the item is being found is not asked, and nothing is kept for it", async () => {
    let found!: () => void
    const d = desk({ find: () => new Promise((resolve) => (found = () => resolve({ item, kind }))) })
    const asked = d.ask(project, 'a')
    const failed = expect(asked).rejects.toThrow('was unloaded, or its project closed')
    d.closed(project.id)
    found()
    await failed
    expect(needs).not.toHaveBeenCalled()
  })

  test('a toolkit released while the item is being found is not asked either', async () => {
    let found!: () => void
    const d = desk({ find: () => new Promise((resolve) => (found = () => resolve({ item, kind }))) })
    const asked = d.ask(project, 'a')
    const failed = expect(asked).rejects.toThrow('was unloaded, or its project closed')
    d.release('example')
    found()
    await failed
    expect(needs).not.toHaveBeenCalled()
  })

  test('a project closed after more than the most kept were asked still aborts every call that is under way', async () => {
    const { signals } = hang()
    const d = desk()
    const asks = Array.from({ length: MOST_NEEDS_KEPT + 1 }, (_, n) => d.ask(project, 'a', n + 1).catch(() => 'ended'))
    await vi.waitFor(() => expect(signals).toHaveLength(MOST_NEEDS_KEPT + 1))
    d.closed(project.id)
    expect(signals.every((signal) => signal.aborted)).toBe(true)
    expect(new Set(await Promise.all(asks))).toEqual(new Set(['ended']))
  })

  test('an answer that comes after the release is not kept', async () => {
    let answer!: (value: Need[]) => void
    needs.mockImplementationOnce(() => new Promise<Need[]>((resolve) => (answer = resolve)))
    const d = desk()
    const asked = d.ask(project, 'a')
    const failed = expect(asked).rejects.toThrow('was unloaded')
    await vi.waitFor(() => expect(answer).toBeDefined())
    d.release('example')
    answer([line('a')])
    await failed
    expect(await d.ask(project, 'a')).toMatchObject({ needs: [line('a'), line('b')] })
  })
})

describe('the good build', () => {
  const record = (number: number, over: Partial<BuildRecord> = {}): BuildRecord => ({
    item: 'a', number, status: 'ok', startedAt: '', endedAt: '', verdict: 'Made.', problems: [], sources: {}, kept: true, counts: { error: 0, warning: 0, info: 0 }, ...over
  })
  const builds = (records: BuildRecord[], gone: number[] = []) => ({
    latest: () => records,
    out: (_item: string, number: number) => (gone.includes(number) ? null : `/out/${number}`)
  })

  test('the newest ok record whose folder is there', () => {
    expect(goodBuild(builds([record(4, { status: 'failed' }), record(3), record(2)]), 'a')).toEqual({ number: 3, out: '/out/3' })
  })

  test('none is no good build yet', () => {
    expect(goodBuild(builds([record(1, { status: 'failed' })]), 'a')).toEqual({ problem: 'a has no good build yet.' })
    expect(goodBuild(builds([record(3)], [3]), 'a')).toEqual({ problem: 'a has no good build yet.' })
  })

  test('a build that is named must be ok and kept', () => {
    const all = builds([record(4, { status: 'failed' }), record(3), record(2, { kept: false })])
    expect(goodBuild(all, 'a', 3)).toEqual({ number: 3, out: '/out/3' })
    for (const number of [4, 2, 9, 1.5]) expect(goodBuild(all, 'a', number)).toEqual({ problem: `#${number} of a is not a good build that is kept.` })
    expect(goodBuild(builds([record(3)], [3]), 'a', 3)).toEqual({ problem: '#3 of a is not a good build that is kept.' })
  })
})
