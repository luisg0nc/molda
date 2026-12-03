import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import type { BuildSummary } from '../../shared/compare'
import { drive, elements, type Props } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { BuildRow, type BuildRowProps } from './BuildRow'
import { BuildStripView, BuildTable, type BuildStripViewProps, type BuildTableProps } from './BuildStrip'

const NOW = new Date(2026, 2, 10, 15, 0).getTime()
const at = (day: number, hour: number): string => new Date(2026, 2, day, hour, 0).toISOString()
const build = (number: number, over: Partial<BuildSummary> = {}): BuildSummary => ({ number, status: 'ok', verdict: `made ${number}`, kept: true, cause: { by: 'person' }, endedAt: at(10, number), ...over })
/** Newest first, as main lists them. */
const builds = [build(4, { status: 'failed', verdict: 'No model', cause: { by: 'outside' } }), build(3), build(2, { endedAt: at(9, 2) }), build(1, { kept: false, endedAt: at(8, 1) })]
const state = (over: Partial<BuildState> = {}): BuildState => ({ item: 'box', status: 'failed', number: 4, stale: true, ...over })

const props = (over: Partial<BuildStripViewProps> = {}): BuildStripViewProps => ({
  item: 'box',
  toolkit: 'Kit',
  builds,
  state: state(),
  open: true,
  problem: null,
  onToggle: () => {},
  onCompare: () => {},
  onGoBack: () => {},
  onCancel: () => {},
  now: NOW,
  ...over
})
const draw = (over: Partial<BuildStripViewProps> = {}): string => renderToStaticMarkup(<BuildStripView {...props(over)} />)
const said = (html: string): string => plainText(html.replace(/<\/(li|p|span|button|div|td|th|tr)>/g, '$& ')).replace(/\s+/g, ' ')
const numbers = (html: string): string[] => [...html.matchAll(/<tr[^>]*data-number="(\d+)"/g)].map((m) => m[1]!)

describe('the strip of builds, folded', () => {
  test('is one line: a sentence about the newest build, and no table', () => {
    const html = draw({ open: false })
    expect(said(html)).toContain('Build history')
    expect(said(html)).toContain('#4 failed No model. 04:00, a file changed outside. One of the last four failed.')
    expect(said(html)).not.toContain('#3 ok: made 3')
    expect(html).not.toContain('<table')
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-label="Build history of box"/)
  })

  test('has the trail at its right: a bar for each build by how it came out, the newest last', () => {
    const html = draw({ open: false })
    expect([...html.matchAll(/class="build-trail-bar build-trail-(\w+)" title="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ['ok', '#1 ok'],
      ['ok', '#2 ok'],
      ['ok', '#3 ok'],
      ['failed', '#4 failed']
    ])
    expect(html.indexOf('build-strip-newest')).toBeLessThan(html.indexOf('build-trail'))
  })

  test('says that a build runs, before it has a record', () => {
    const html = draw({ open: false, state: state({ status: 'building', number: 5 }) })
    expect(said(html)).toContain('#5 building')
    expect(html).toContain('build-trail-running')
  })

  test('says there are none, and nothing of them while they are not read', () => {
    expect(said(draw({ open: false, builds: [], state: state({ status: 'idle', number: null }) }))).toContain('No builds yet')
    expect(said(draw({ open: false, builds: null }))).not.toContain('No builds')
    expect(draw({ open: false, builds: null })).not.toContain('build-trail-bar')
  })
})

describe('the strip of builds, open', () => {
  test('keeps its line, with a table of every build under it, the newest first, grouped by day', () => {
    const html = draw()
    expect(html).toMatch(/<button[^>]*aria-expanded="true"/)
    expect(html).toContain('build-trail')
    expect(html).toContain('aria-label="The history of box, newest first"')
    expect(numbers(html)).toEqual(['4', '3', '2', '1'])
    expect([...html.matchAll(/<th[^>]*scope="rowgroup"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Today', 'Yesterday', '8 Mar'])
    expect([...html.matchAll(/<th[^>]*scope="col"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Build', 'Outcome', 'Why it was made', 'What changed', 'When', 'Kit', ''])
  })

  test('is one stop for the keys, the newest row, and marks a failed row', () => {
    const html = draw()
    expect([...html.matchAll(/<tr[^>]*tabindex="(-?\d)"/g)].map((m) => m[1])).toEqual(['0', '-1', '-1', '-1'])
    expect(html).toMatch(/<tr[^>]*class="build-row"[^>]*data-number="4"[^>]*data-tone="failed"/)
  })

  test('offers each row Compare with the good build before it, and Go back for the good ones', () => {
    const html = draw()
    expect([...html.matchAll(/aria-label="(Compare #\d+ with #\d+)"/g)].map((m) => m[1])).toEqual(['Compare #3 with #2'])
    expect([...said(html).matchAll(/Go back to #(\d)/g)].map((m) => m[1])).toEqual(['3', '2', '1'])
  })

  test('draws each row with BuildRow, and hands Compare and Go back on', () => {
    const asked: unknown[] = []
    const table: BuildTableProps = { item: 'box', toolkit: 'Kit', builds, pending: null, state: state(), now: NOW, onCompare: (from, to) => asked.push(['compare', from, to]), onGoBack: (to) => asked.push(['back', to]), onCancel: () => {} }
    let tree: ReactNode
    drive(BuildTable, table, [(drawn) => (tree = drawn)])
    const rows = elements(tree).filter((one) => one.type === BuildRow)
    expect(rows).toHaveLength(4)
    const third = rows.map((one) => one.props as Props as BuildRowProps).find((one) => one.build.number === 3)!
    expect(third.cells).toBe(true)
    third.compare!.onCompare(2, 3)
    third.onGoBack!(3, null)
    expect(asked).toEqual([['compare', 2, 3], ['back', 3]])
  })

  test('has the build that runs at its top, under today, with Cancel for a long one alone', () => {
    const running = state({ status: 'building', number: 5, startedAt: at(10, 14), progress: { line: 'solving', since: at(10, 14) } })
    const html = draw({ state: running })
    expect(numbers(html)).toEqual(['5', '4', '3', '2', '1'])
    expect(said(html.split('<table')[1]!)).toMatch(/Today #5 .*building ?: solving .*since 14:00 .*#4/)
    expect(html).not.toContain('aria-label="Cancel the build of box"')
    expect(draw({ state: { ...running, long: true } })).toContain('aria-label="Cancel the build of box"')
  })

  test('says why its builds could not be read', () => {
    expect(draw({ builds: null, problem: 'That project is not open' })).toMatch(/role="alert"[^>]*>That project is not open</)
  })
})
