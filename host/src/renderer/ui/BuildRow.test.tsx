import type { BuildRecord } from '@molda/sdk'
import type { ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { buildSummaries } from '../../main/builds/summaries'
import type { BuildSummary } from '../../shared/compare'
import { plainText } from '../../test/plainText'
import { BuildRow, builtWhen, changedWords, comparedWith, type BuildRowProps } from './BuildRow'

const build = (number: number, over: Partial<BuildSummary> = {}): BuildSummary => ({ number, status: 'ok', verdict: `made ${number}`, kept: true, ...over })

const NOW = new Date(2026, 2, 10, 15, 0).getTime()
const draw = (over: Partial<BuildRowProps> & { build: BuildSummary }): string => renderToStaticMarkup(<BuildRow item="box" toolkit="Kit" now={NOW} {...over} />)
const said = (html: string): string => plainText(html).replace(/\s+/g, ' ').trim()
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => plainText(m[1]!).trim())

describe('what changed, in words', () => {
  test('is the files by name, and how many more past the ones named', () => {
    expect(changedWords(build(2, { changed: ['a.py', 'sub/b.toml'] }))).toBe('Changed a.py, sub/b.toml')
    expect(changedWords(build(2, { changed: ['a.py', 'b.py'], changedMore: 53 }))).toBe('Changed a.py, b.py and 53 more')
  })

  test('is that no file changed where none did, and nothing of a record that does not say', () => {
    expect(changedWords(build(2, { changed: [] }))).toBe('No file changed')
    // A shared file is named by its path from the project's folder, after the item's own.
    expect(changedWords(build(2, { changed: ['a.py'], changedShared: ['common/p1s.py'], changedMore: 2 }))).toBe('Changed a.py, common/p1s.py and 2 more')
    expect(changedWords(build(2, { changed: [], changedShared: ['common/p1s.py'] }))).toBe('Changed common/p1s.py')
    expect(changedWords(build(1))).toBeNull()
  })
})

describe('when a build ended', () => {
  test('is the time today, the day before it, and the year where it is another', () => {
    expect(builtWhen(new Date(2026, 2, 10, 9, 5).toISOString(), NOW, 'en-GB')).toBe('09:05')
    expect(builtWhen(new Date(2026, 2, 8, 22, 40).toISOString(), NOW, 'en-GB')).toBe('8 Mar, 22:40')
    expect(builtWhen(new Date(2025, 11, 31, 22, 40).toISOString(), NOW, 'en-GB')).toBe('31 Dec 2025, 22:40')
  })

  test('is nothing for a time that is no time', () => {
    expect(builtWhen(undefined, NOW)).toBe('')
    expect(builtWhen('soon', NOW)).toBe('')
  })
})

describe('a build in a row', () => {
  const made = build(14, {
    cause: { by: 'agent', turn: { prompt: 'u7' }, note: 'wall set to 2' },
    prompt: 12,
    promptSaid: 'Thicker walls',
    changed: ['part.py'],
    endedAt: new Date(2026, 2, 10, 14, 32).toISOString()
  })

  test('has its number, how it ended, who made it and why, what changed and when', () => {
    const text = said(draw({ build: made }))
    expect(text).toContain('#14 ok: made 14')
    expect(text).toContain('Claude, prompt 12: Thicker walls · wall set to 2')
    expect(text).toContain('Changed part.py')
    expect(text).toContain('14:32')
  })

  test('names the version of the toolkit that made it among its details, and nothing where that is not known', () => {
    const html = draw({ build: { ...made, toolkitVersion: '1.1.0' } })
    expect(said(html.slice(html.indexOf('class="build-row-foot"')))).toContain('Kit 1.1.0')
    expect(said(draw({ build: made }))).not.toMatch(/Kit \d/)
  })

  test('says it ran in a container where the newest good one did not, with its image in the tooltip, and nothing where not', () => {
    const html = draw({ build: { ...made, container: '0123456789ab' } })
    expect(said(html)).toContain('in a container')
    expect(html).toMatch(/title="Its engine ran in a container of the image 0123456789ab"/)
    expect(said(draw({ build: made }))).not.toContain('in a container')
    const cells = draw({ build: { ...made, container: '0123456789ab' }, cells: true })
    expect(said(cells)).toContain('in a container')
  })

  test("names the item's toolkit for a build the toolkit asked for", () => {
    expect(said(draw({ build: build(2, { cause: { by: 'toolkit', note: 'new files' } }) }))).toContain('Kit: new files')
  })

  test('says that its folder is gone', () => {
    expect(said(draw({ build: build(1, { kept: false }) }))).toContain('#1 ok: made 1 (not kept)')
  })

  test('says of a build made with errors what its last build line says', () => {
    expect(said(draw({ build: build(2, { counts: { error: 3, warning: 1, info: 0 } }) }))).toContain('#2 made, 3 errors, 1 warning: made 2')
  })

  test('has a tick to pick it by where the list picks builds, and none elsewhere', () => {
    expect(draw({ build: made })).not.toContain('<input')
    const html = draw({ build: made, pick: { picked: true, onPick: () => {} } })
    expect(html).toMatch(/<input[^>]*aria-label="Build #14 of box"[^>]*checked=""/)
  })

  test('offers Compare with the build it is given, and Go back for a good build alone', () => {
    const html = draw({ build: made, compare: { with: 13, onCompare: () => {} }, onGoBack: () => {} })
    expect(buttons(html)).toEqual(['Compare', 'Go back to #14'])
    expect(html).toContain('aria-label="Compare #14 with #13"')
    expect(buttons(draw({ build: build(3, { status: 'failed' }), onGoBack: () => {} }))).toEqual([])
    expect(buttons(draw({ build: made }))).toEqual([])
  })

  test('hands over the two builds the older first, and asks to go back to its own number', () => {
    const asked: unknown[] = []
    const row = BuildRow({ item: 'box', toolkit: 'Kit', build: made, compare: { with: 13, onCompare: (from, to) => asked.push([from, to]) }, onGoBack: (to) => asked.push(to) })
    for (const button of elements(row).filter((one) => one.type === 'button')) button.props.onClick?.({ currentTarget: null })
    expect(asked).toEqual([[13, 14], 14])
  })
})

describe("a build in a row of the strip's table", () => {
  const made = build(14, {
    cause: { by: 'agent', turn: { prompt: 'u7' } },
    prompt: 12,
    changed: ['part.py'],
    toolkitVersion: '1.1.0',
    endedAt: new Date(2026, 2, 8, 14, 32).toISOString()
  })
  const cells = (over: Partial<BuildRowProps> & { build: BuildSummary }): string[] => [...draw({ cells: true, ...over }).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => said(m[1]!))

  test('is a cell each for its number, outcome, why, what changed, time, version and what can be done', () => {
    expect(cells({ build: made, compare: { with: 13, onCompare: () => {} }, onGoBack: () => {} })).toEqual(['#14', '✓ok: made 14', 'Claude, prompt 12', 'part.py', '14:32', '1.1.0', 'Compare Go back to #14'])
  })

  test('leaves the day to the table, and says the whole time on its time', () => {
    expect(draw({ cells: true, build: made })).toMatch(/<time[^>]*title="8 Mar, 14:32"[^>]*>14:32<\/time>/)
  })

  test('keeps its cells where the record says little', () => {
    expect(cells({ build: build(1, { kept: false }) })).toEqual(['#1', '✓ok: made 1 (not kept)', '', '', '', '', ''])
    expect(cells({ build: build(2, { changed: [] }) })[3]).toBe('No file changed')
  })

  test('tells how it came out by a shape as well as the words', () => {
    expect(draw({ cells: true, build: build(1) })).toContain('build-mark-ok')
    expect(draw({ cells: true, build: build(2, { status: 'failed' }) })).toContain('build-mark-failed')
    expect(draw({ cells: true, build: build(3, { counts: { error: 1, warning: 0, info: 0 } }) })).toContain('build-mark-errors')
  })

  test("draws who made it beside the why, and nothing where there is no why", () => {
    expect(draw({ cells: true, build: made })).toContain('build-by-agent')
    expect(draw({ cells: true, build: build(2, { cause: { by: 'person' } }) })).toContain('build-by-person')
    expect(draw({ cells: true, build: build(2, { cause: { by: 'outside' } }) })).toContain('build-by-other')
    expect(draw({ cells: true, build: build(2, { backTo: 1, cause: { by: 'outside' } }) })).toContain('build-by-person')
    expect(draw({ cells: true, build: build(2) })).not.toContain('build-by-')
  })

  test('names the keys of its Compare and Go back', () => {
    const html = draw({ cells: true, build: made, compare: { with: 13, onCompare: () => {} }, onGoBack: () => {} })
    expect(html).toMatch(/title="Compare #14 with #13 \(C\)"/)
    expect(html).toMatch(/aria-keyshortcuts="G"/)
  })
})

describe('what a row says of what a toolkit made', () => {
  // The host reads nothing of what a toolkit keeps of a build: a parameter reaches the person in the note the toolkit
  // gave or the verdict its kind answered, and in nothing else.
  const record = (reads: string[]): BuildRecord => {
    const kept = {
      item: 'box',
      number: 2,
      status: 'ok' as const,
      verdict: '3 parts, walls of 2',
      startedAt: '2026-03-10T10:00:00.000Z',
      endedAt: '2026-03-10T10:00:01.000Z',
      problems: [],
      sources: { 'part.txt': 'aa' },
      kept: true,
      counts: { error: 0, warning: 0, info: 0 },
      cause: { by: 'person' as const, note: 'corner_r set to 4' },
      data: { params: { secret_param: 41 } },
      scene: { glb: 'secret_scene.glb' }
    }
    // Says which of the two was so much as looked at.
    for (const key of ['data', 'scene'] as const) {
      const value = kept[key]
      Object.defineProperty(kept, key, { enumerable: true, get: () => (reads.push(key), value) })
    }
    return kept as unknown as BuildRecord
  }

  test("is the note and the verdict, with the toolkit's data neither read, sent nor drawn", () => {
    const reads: string[] = []
    const [listed] = buildSummaries([record(reads)], [])
    expect(reads).toEqual([])
    expect(JSON.stringify(listed)).not.toContain('secret')
    const text = said(draw({ build: listed! }))
    expect(text).toContain('3 parts, walls of 2')
    expect(text).toContain('you · corner_r set to 4')
    expect(text).not.toContain('secret')
  })
})

describe('what a row is compared with', () => {
  const builds = [build(5), build(4, { status: 'failed' }), build(3), build(2, { kept: false }), build(1, { kept: false })]

  test('is the good build before it whose folder is there', () => {
    expect(comparedWith(builds, builds[0]!)).toBe(3)
  })

  test('is nothing for a failed build, one whose folder is gone, and one with no such build before it', () => {
    expect(comparedWith(builds, builds[1]!)).toBeUndefined()
    expect(comparedWith(builds, builds[3]!)).toBeUndefined()
    expect(comparedWith(builds, builds[2]!)).toBeUndefined()
  })
})

type AnElement = ReactElement<{ children?: ReactNode; onClick?: (e: { currentTarget: null }) => void }>

/** Every element of a drawn tree. */
function elements(node: ReactNode): AnElement[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (typeof node !== 'object' || node === null || !('props' in node)) return []
  const element = node as AnElement
  return [element, ...elements(element.props.children)]
}
