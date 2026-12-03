import { describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import type { BuildSummary } from '../../shared/compare'
import { byDay, dayWords, historyKey, newestSaid, pendingBuild, trailOf, TRAIL_MOST } from './buildHistory'

const build = (number: number, over: Partial<BuildSummary> = {}): BuildSummary => ({ number, status: 'ok', verdict: `made ${number}`, kept: true, ...over })
const state = (over: Partial<BuildState> = {}): BuildState => ({ item: 'box', status: 'ok', number: 1, stale: false, ...over })
const NOW = new Date(2026, 2, 10, 15, 0).getTime()
const at = (day: number, hour: number, minute = 0, month = 2, year = 2026): string => new Date(year, month, day, hour, minute).toISOString()

describe('the build that runs', () => {
  test('is pending until its record is listed', () => {
    expect(pendingBuild([build(4)], state({ status: 'building', number: 5 }))).toBe(5)
    expect(pendingBuild(null, state({ status: 'building', number: 5 }))).toBe(5)
    expect(pendingBuild([build(4)], state({ status: 'building', number: 4 }))).toBeNull()
    expect(pendingBuild([build(4)], state())).toBeNull()
  })
})

describe('the days of the table', () => {
  test('are today, yesterday, and the date, with its year where it is another', () => {
    expect(dayWords(at(10, 0, 1), NOW)).toBe('Today')
    expect(dayWords(at(9, 23, 59), NOW)).toBe('Yesterday')
    expect(dayWords(at(8, 12), NOW)).toBe('8 Mar')
    expect(dayWords(at(31, 12, 0, 11, 2025), NOW)).toBe('31 Dec 2025')
    expect(dayWords(undefined, NOW)).toBe('No date')
  })

  test('take the days before the first of a month', () => {
    expect(dayWords(at(28, 22, 0, 1), new Date(2026, 2, 1, 1, 0).getTime())).toBe('Yesterday')
  })

  test('gather the builds that follow one another, newest first', () => {
    const builds = [build(4, { endedAt: at(10, 9) }), build(3, { endedAt: at(10, 8) }), build(2, { endedAt: at(9, 8) }), build(1, { endedAt: at(8, 8) })]
    expect(byDay(builds, NOW).map((one) => [one.day, one.builds.map((b) => b.number)])).toEqual([
      ['Today', [4, 3]],
      ['Yesterday', [2]],
      ['8 Mar', [1]]
    ])
  })
})

describe('the trail', () => {
  test('is a bar for each of the last twenty, the newest at the right, by how each came out', () => {
    const builds = Array.from({ length: 30 }, (_, i) => build(30 - i))
    const bars = trailOf(builds, null)
    expect(TRAIL_MOST).toBe(20)
    expect(bars).toHaveLength(20)
    expect([bars[0]!.number, bars.at(-1)!.number]).toEqual([11, 30])
  })

  test('tells a failed one and one made with errors from a good one, and has the running one last of the twenty', () => {
    const builds = [build(3, { status: 'failed' }), build(2, { counts: { error: 1, warning: 0, info: 0 } }), build(1)]
    expect(trailOf(builds, 4).map((bar) => [bar.number, bar.tone, bar.words])).toEqual([
      [1, 'ok', '#1 ok'],
      [2, 'errors', '#2 made, 1 error'],
      [3, 'failed', '#3 failed'],
      [4, 'running', '#4 building']
    ])
    expect(trailOf(Array.from({ length: 25 }, (_, i) => build(25 - i)), 26).map((bar) => bar.number).slice(0, 2)).toEqual([7, 8])
  })

  test('is empty while the builds are not read', () => {
    expect(trailOf(null, null)).toEqual([])
  })
})

describe('the sentence about the newest build', () => {
  const newest = build(4, { status: 'failed', verdict: 'No model', endedAt: at(10, 14, 32), cause: { by: 'outside' }, changed: ['part.py'] })

  test('says its number and outcome, its verdict, when, why, what changed, and how many failed lately', () => {
    const said = newestSaid([newest, build(3), build(2, { status: 'failed' }), build(1)], state({ status: 'failed', number: 4 }), 'Kit', NOW)
    expect(said).toEqual({ tone: 'failed', head: '#4 failed', rest: 'No model. 14:32, a file changed outside. Changed part.py. Two of the last four failed.' })
  })

  test('counts the last five alone, and says nothing of failures where there are none or only one build', () => {
    const six = [build(6), build(5), build(4), build(3), build(2), build(1, { status: 'failed' })]
    expect(newestSaid(six, state(), 'Kit', NOW)!.rest).toBe('made 6.')
    expect(newestSaid([build(1, { status: 'failed', verdict: 'No model' })], state(), 'Kit', NOW)!.rest).toBe('No model.')
    expect(newestSaid([build(2, { status: 'failed', verdict: 'No model.' }), build(1, { status: 'failed' })], state(), 'Kit', NOW)!.rest).toBe('No model. All of the last two failed.')
  })

  test('says that a build runs, what it is doing, since when, and what it follows', () => {
    const running = state({ status: 'building', number: 5, startedAt: at(10, 14, 50), progress: { line: 'solving', fraction: 0.5, since: at(10, 14, 55) } })
    expect(newestSaid([newest, build(3)], running, 'Kit', NOW)).toEqual({
      tone: 'running',
      head: '#5 building',
      rest: 'solving (50%). Since 14:50, after #4 failed at 14:32. One of the last two failed.'
    })
    expect(newestSaid([], state({ status: 'building', number: 1 }), 'Kit', NOW)).toEqual({ tone: 'running', head: '#1 building', rest: '' })
  })

  test('says there are none, and nothing while they are not read', () => {
    expect(newestSaid([], state({ status: 'idle', number: null }), 'Kit', NOW)).toEqual({ tone: null, head: '', rest: 'No builds yet' })
    expect(newestSaid(null, state(), 'Kit', NOW)).toBeNull()
    expect(newestSaid(null, state({ status: 'building', number: 2 }), 'Kit', NOW)!.head).toBe('#2 building')
  })
})

describe("a key on a row of the table", () => {
  const numbers = [5, 4, 3]
  const key = (name: string, over: object = {}) => ({ key: name, ...over })

  test('walks the rows and goes to the ends, staying within them', () => {
    expect(historyKey(key('ArrowDown'), numbers, 5)).toEqual({ to: 4 })
    expect(historyKey(key('ArrowUp'), numbers, 4)).toEqual({ to: 5 })
    expect(historyKey(key('ArrowUp'), numbers, 5)).toEqual({ to: 5 })
    expect(historyKey(key('ArrowDown'), numbers, 3)).toEqual({ to: 3 })
    expect(historyKey(key('End'), numbers, 5)).toEqual({ to: 3 })
    expect(historyKey(key('Home'), numbers, 3)).toEqual({ to: 5 })
  })

  test('asks for Compare or Go back of the row, once for a key held down, and never of a chord', () => {
    expect(historyKey(key('c'), numbers, 4)).toBe('compare')
    expect(historyKey(key('g'), numbers, 4)).toBe('back')
    expect(historyKey(key('c', { repeat: true }), numbers, 4)).toBeNull()
    expect(historyKey(key('c', { ctrlKey: true, code: 'KeyC' }), numbers, 4)).toBeNull()
    expect(historyKey(key('v'), numbers, 4)).toBeNull()
  })
})
