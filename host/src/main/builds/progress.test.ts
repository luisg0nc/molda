import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BuildProgress, PROGRESS_LINE_LIMIT } from './progress'

let told: string[]
let progress: BuildProgress

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'))
  told = []
  progress = new BuildProgress((projectId, item) => void told.push(`${projectId}/${item}: ${progress.of(projectId, item)?.line}`))
})
afterEach(() => vi.useRealTimers())

describe('what a build says it is doing', () => {
  test('keeps the newest line and how far it is, and since when that line has stood', async () => {
    progress.note('p', 'a', 3, 'meshing', 0.1)
    expect(progress.of('p', 'a')).toEqual({ line: 'meshing', fraction: 0.1, since: '2026-03-01T10:00:00.000Z' })
    await vi.advanceTimersByTimeAsync(2000)
    progress.note('p', 'a', 3, 'meshing', 0.2)
    expect(progress.of('p', 'a')).toEqual({ line: 'meshing', fraction: 0.2, since: '2026-03-01T10:00:00.000Z' })
    progress.note('p', 'a', 3, 'solving')
    expect(progress.of('p', 'a')).toStrictEqual({ line: 'solving', since: '2026-03-01T10:00:02.000Z' })
    expect(progress.of('p', 'b')).toBeUndefined()
    expect(progress.of('q', 'a')).toBeUndefined()
  })

  test(`cuts a line to ${PROGRESS_LINE_LIMIT} characters, on one line`, () => {
    progress.note('p', 'a', 1, `two\nlines\t${'x'.repeat(500)}`)
    const { line } = progress.of('p', 'a')!
    expect(PROGRESS_LINE_LIMIT).toBe(200)
    expect(line).toHaveLength(200)
    expect(line.startsWith('two lines xxx')).toBe(true)
    expect(line.endsWith('x…')).toBe(true)
  })

  test('holds a fraction to 0 to 1, and drops what is no number; a line that is no text is passed over', () => {
    progress.note('p', 'a', 1, 'one', 7)
    expect(progress.of('p', 'a')!.fraction).toBe(1)
    progress.note('p', 'a', 1, 'two', -1)
    expect(progress.of('p', 'a')!.fraction).toBe(0)
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, '0.5' as never]) {
      progress.note('p', 'a', 1, 'three', bad)
      expect(progress.of('p', 'a')).not.toHaveProperty('fraction')
    }
    progress.note('p', 'a', 1, 42 as never)
    progress.note('p', 'a', 1, '  \n ')
    expect(progress.of('p', 'a')!.line).toBe('three')
  })

  test('is told of at most 4 times a second, the first at once and the newest last', async () => {
    // All within the first second.
    for (let i = 0; i < 100; i++) {
      progress.note('p', 'a', 1, `step ${i}`)
      await vi.advanceTimersByTimeAsync(i < 99 ? 10 : 0)
    }
    expect(told[0]).toBe('p/a: step 0')
    expect(told).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(1000)
    expect(told).toHaveLength(5)
    expect(told.at(-1)).toBe('p/a: step 99')
  })

  test('of two items is told of each on its own', () => {
    progress.note('p', 'a', 1, 'one')
    progress.note('p', 'b', 1, 'two')
    expect(told).toEqual(['p/a: one', 'p/b: two'])
  })

  test('is forgotten when the build ends, and nothing more is told of it', async () => {
    progress.note('p', 'a', 1, 'one')
    progress.note('p', 'a', 1, 'two')
    progress.clear('p', 'a')
    expect(progress.of('p', 'a')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1000)
    expect(told).toEqual(['p/a: one'])
  })
})
