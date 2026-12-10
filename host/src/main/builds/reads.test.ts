// What each item's build reads of other items, as its kind says, and what stands in the way of building it.

import type { BuildState, ItemInfo, KindDef, Reads } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { MOST_READS, READS_TIMEOUT_MS, ReadsGraph, type ReadStanding } from './reads'

const project: ProjectInfo = { id: 'p0', dir: '/nowhere', name: 'lamp' }
let standings: Map<string, ReadStanding>
let good: Set<string>
let coming: Set<string>
let graph: ReadsGraph

const infoOf = (id: string): ItemInfo => ({ id, toolkit: 'kit', kind: 'note', dir: `/nowhere/${id}` })
const kindOf = (reads: KindDef['reads']): KindDef => ({ kind: 'note', name: 'Note', reads })
const ask = (id: string, answer: unknown): Promise<void> => graph.ask(project, { item: infoOf(id), kind: kindOf(async () => answer as Reads) })
const state = (id: string): BuildState => ({ item: id, status: coming.has(id) ? 'pending' : 'idle', number: null, stale: false })
const blocked = (id: string): string | null => graph.blocked(project.id, id, state)
const failed = (id: string): string | null => graph.failed(project.id, id)

beforeEach(() => {
  vi.useFakeTimers()
  standings = new Map(['a', 'b', 's1', 's2'].map((id) => [id, 'builds']))
  good = new Set(['a', 'b', 's1', 's2'])
  coming = new Set()
  graph = new ReadsGraph({
    standing: (_project, id) => standings.get(id) ?? 'gone',
    good: (_project, id) => good.has(id),
    toolkitName: () => 'Kit'
  })
})
afterEach(() => vi.useRealTimers())

describe('what an item reads', () => {
  test('is what its kind last answered, and nothing for a kind with no `reads`', async () => {
    await ask('s1', { items: ['a', 'b'], placedWith: 'a' })
    expect(graph.of(project.id, 's1')).toEqual({ items: ['a', 'b'], placedWith: 'a', waits: false })
    await graph.ask(project, { item: infoOf('a'), kind: kindOf(undefined) })
    expect(graph.of(project.id, 'a')).toEqual({ items: [], placedWith: null, waits: false })
    await ask('s1', { items: ['b'] })
    expect(graph.of(project.id, 's1')).toEqual({ items: ['b'], placedWith: null, waits: false })
  })

  test('the kind is handed the item, the project and a signal, as copies', async () => {
    const seen: unknown[] = []
    await graph.ask(project, {
      item: infoOf('s1'),
      kind: kindOf(async (item, ctx) => {
        seen.push(item, ctx.project, ctx.signal.aborted)
        return { items: [] }
      })
    })
    expect(seen).toEqual([infoOf('s1'), project, false])
    expect(seen[1]).not.toBe(project)
  })

  test('tells of an answer that reads other items than the last, apart from where it places', async () => {
    const told: string[] = []
    graph = new ReadsGraph({
      standing: () => 'builds',
      good: () => true,
      toolkitName: () => 'Kit',
      placedChanged: () => told.push('placed'),
      readsChanged: () => told.push('reads')
    })
    await ask('s1', { items: ['a'] })
    await ask('s1', { items: ['a'] })
    expect(told).toEqual(['reads'])
    await ask('s1', { items: ['a'], placedWith: 'a' })
    await ask('s1', { items: ['b', 'a'], placedWith: 'a' })
    expect(told).toEqual(['reads', 'placed', 'reads'])
    expect(graph.reads(project.id, 's1')).toEqual(['b', 'a'])
    expect(graph.reads(project.id, 'a')).toEqual([])
  })

  test('knows who reads an item, directly, until the reader is forgotten', async () => {
    await ask('s1', { items: ['a'] })
    await ask('s2', { items: ['s1', 'a'] })
    expect(graph.readersOf(project.id, 'a')).toEqual(['s1', 's2'])
    expect(graph.readersOf(project.id, 's1')).toEqual(['s2'])
    expect(graph.readersOf('another', 'a')).toEqual([])
    graph.forget(project.id, 's1')
    expect(graph.readersOf(project.id, 'a')).toEqual(['s2'])
    expect(graph.answered(project.id, 's1')).toBe(false)
  })

  test("onChange: 'wait' is held, and 'build' or none is not waiting", async () => {
    await ask('s1', { items: ['a'], onChange: 'wait' })
    await ask('s2', { items: ['a'], onChange: 'build' })
    await ask('s3', { items: ['a'] })
    expect([graph.waits(project.id, 's1'), graph.waits(project.id, 's2'), graph.waits(project.id, 's3'), graph.waits(project.id, 'none')]).toEqual([true, false, false, false])
    await ask('s1', { items: ['a'], onChange: 'now' as never })
    expect(graph.waits(project.id, 's1')).toBe(false)
    expect(graph.failed(project.id, 's1')).toBe("Not built: Kit answered an onChange that is neither 'build' nor 'wait'")
  })

  test('an id named twice is read once', async () => {
    await ask('s1', { items: ['a', 'a'] })
    expect(graph.of(project.id, 's1')).toEqual({ items: ['a'], placedWith: null, waits: false })
  })

  test('a later ask holds, whichever answers first, and whoever asked first waits for it', async () => {
    const ends: Array<(reads: Reads) => void> = []
    const slow = { item: infoOf('s1'), kind: kindOf(() => new Promise<Reads>((resolve) => ends.push(resolve))) }
    let done = false
    void graph.ask(project, slow).then(() => (done = true))
    void graph.ask(project, slow)
    ends[0]({ items: ['a'] })
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    ends[1]({ items: ['b'] })
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(true)
    expect(graph.of(project.id, 's1')).toEqual({ items: ['b'], placedWith: null, waits: false })
  })
})

describe("the item's own fault", () => {
  test('is nothing for reads that can be built', async () => {
    await ask('s1', { items: ['a'] })
    expect([failed('s1'), blocked('s1')]).toEqual([null, null])
  })

  test('an item that is not in the project, or of a kind that does not build', async () => {
    await ask('s1', { items: ['gone'] })
    expect(failed('s1')).toBe('Not built: it reads gone, which is not in the project')
    standings.set('b', 'no-build')
    await ask('s1', { items: ['b'] })
    expect(failed('s1')).toBe('Not built: it reads b, which is of a kind that does not build')
  })

  test('a `reads` that throws, in its words, held as a failed build', async () => {
    await graph.ask(project, { item: infoOf('s1'), kind: kindOf(async () => Promise.reject(new Error('reads.txt is\nnot text'))) })
    expect(failed('s1')).toBe('Not built: reads.txt is not text')
    expect(graph.of(project.id, 's1')).toEqual({ failed: 'Not built: reads.txt is not text' })
  })

  test('a `reads` that passes 4 s, whose signal aborts then', async () => {
    expect(READS_TIMEOUT_MS).toBe(4000)
    let signal!: AbortSignal
    const asked = graph.ask(project, {
      item: infoOf('s1'),
      kind: kindOf((_item, ctx) => {
        signal = ctx.signal
        return new Promise<Reads>(() => {})
      })
    })
    await vi.advanceTimersByTimeAsync(READS_TIMEOUT_MS - 1)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await asked
    expect(signal.aborted).toBe(true)
    expect(failed('s1')).toBe('Not built: Kit did not say what it reads in 4 s')
  })

  test.each([null, 'a', {}, { items: 'a' }, { items: [1] }, { items: ['a'], placedWith: 'b' }, { items: ['a'], placedWith: 2 }])('an answer that is no answer: %j', async (answer) => {
    await ask('s1', answer)
    expect(failed('s1')).toBe('Not built: Kit gave no answer MOLDA could read of what it reads')
  })

  test(`more than ${MOST_READS} items`, async () => {
    expect(MOST_READS).toBe(16)
    await ask('s1', { items: Array.from({ length: 17 }, (_, i) => `i${i}`) })
    expect(failed('s1')).toBe('Not built: it reads 17 items, and an item reads at most 16')
  })

  test('a circle, named in order from the reader and back to it', async () => {
    await ask('s1', { items: ['s2'] })
    await ask('s2', { items: ['a', 's1'] })
    expect(failed('s1')).toBe('Not built: it reads itself, through s1, s2, s1')
    expect(failed('s2')).toBe('Not built: it reads itself, through s2, s1, s2')
    await ask('a', { items: ['a'] })
    expect(failed('a')).toBe('Not built: it reads itself, through a, a')
  })

  test('an item that only reads into a circle has no fault of its own', async () => {
    await ask('s1', { items: ['s2'] })
    await ask('s2', { items: ['s1'] })
    await ask('a', { items: ['s1'] })
    expect(failed('a')).toBeNull()
  })

  test('a long circle is cut after 6 names', async () => {
    const ids = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']
    for (const id of ids) standings.set(id, 'builds')
    for (const [i, id] of ids.entries()) await ask(id, { items: [ids[(i + 1) % ids.length]] })
    expect(failed('c0')).toBe('Not built: it reads itself, through c0, c1, c2, c3, c4, c5, …')
  })
})

describe('a cause outside the item', () => {
  beforeEach(() => ask('s1', { items: ['a'] }))

  test('an item read with no good build and none on its way', () => {
    good.delete('a')
    expect(blocked('s1')).toBe('Not built: a has no good build yet')
    coming.add('a')
    expect(blocked('s1')).toBeNull()
  })

  test('an item read whose toolkit is off, or not loaded, good build or not', () => {
    standings.set('a', 'off')
    expect(blocked('s1')).toBe("Not built: a's toolkit is off in this project")
    standings.set('a', 'not-loaded')
    expect(blocked('s1')).toBe("Not built: a's toolkit is not loaded")
    expect(failed('s1')).toBeNull()
  })
})
