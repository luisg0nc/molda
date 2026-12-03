import { createHash } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { apartIn, type ExportSet, EXPORTS_FILE, failedSince, fileKey, sameFile, fromWords, inTheWayWords, MOST_EXPORT_RECORDS, NEWEST_SETS_KEPT, optionsKey, safeName, type SavedStand, savedState, setFolder, setId, setKey, sha256Hex, stateCounts, toPrune } from './exports'

const set = (build: number, over: Partial<ExportSet> = {}): ExportSet => ({
  item: 'todo',
  toolkit: 'example',
  export: 'words',
  build,
  options: {},
  pieces: [],
  files: ['note.txt'],
  verdict: 'Made',
  madeAt: '2026-03-01T10:00:00.000Z',
  kept: false,
  ...over
})

test('the numbers the rules name', () => {
  expect(EXPORTS_FILE).toBe('exports.json')
  expect(NEWEST_SETS_KEPT).toBe(3)
  expect(MOST_EXPORT_RECORDS).toBe(500)
})

test.each(['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'b'.repeat(1000), 'ção € 𝄞'])('sha256Hex is SHA-256 (%#)', (text) => {
  expect(sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'))
})

describe('optionsKey', () => {
  test('is the first 8 hex of the SHA-256 of the options as sorted JSON', () => {
    const sorted = '{"a":{"c":1,"d":[2,1]},"b":true}'
    expect(optionsKey({ b: true, a: { d: [2, 1], c: 1 } })).toBe(createHash('sha256').update(sorted).digest('hex').slice(0, 8))
  })

  test("takes no notice of the keys' order, and does of a list's", () => {
    expect(optionsKey({ a: 1, b: 2 })).toBe(optionsKey({ b: 2, a: 1 }))
    expect(optionsKey({ a: [1, 2] })).not.toBe(optionsKey({ a: [2, 1] }))
  })

  test('a set is keyed by its options and its pieces, in whatever order the pieces come', () => {
    expect(setKey({ a: 1 }, ['y', 'x'])).toBe(optionsKey({ options: { a: 1 }, pieces: ['x', 'y'] }))
    expect(setKey({ a: 1 }, ['x'])).not.toBe(setKey({ a: 1 }, ['x', 'y']))
  })
})

test("a set's folder, from .molda, and its id", () => {
  expect(setFolder('example', 'todo', 12, 'words', '0a1b2c3d')).toEqual(['example', 'exports', 'todo', '12', 'words-0a1b2c3d'])
  expect(setId(set(12))).toBe(`example/exports/todo/12/words-${setKey({}, [])}`)
})

describe('toPrune', () => {
  const none = new Set<string>()

  test("keeps the newest 3 builds' sets, a kept one and a running one", () => {
    const sets = [set(1, { kept: true }), set(2), set(3), set(4), set(5)]
    expect(toPrune(sets, new Set([setId(sets[1]!)]))).toEqual([])
    expect(toPrune(sets, none)).toEqual([sets[1]])
    expect(toPrune([set(1), set(2), set(3), set(4), set(5)], none).map((one) => one.build)).toEqual([1, 2])
  })

  test('counts build numbers, not sets: both sets of one build stay', () => {
    const sets = [set(1), set(2), set(3), set(3, { options: { a: 1 } }), set(4)]
    expect(toPrune(sets, none).map((one) => one.build)).toEqual([1])
  })

  test('each item and export is counted by itself', () => {
    const sets = [set(1), set(2), set(3), set(4), set(1, { item: 'lid' }), set(1, { export: 'sections' })]
    expect(toPrune(sets, none)).toEqual([sets[0]])
  })
})

describe('safeName', () => {
  test.each(['note.txt', 'a/b.txt', 'a b.stl', '..a', '.hidden'])('takes %s', (name) => {
    expect(safeName(name)).toBe(true)
  })

  test.each(['', '.', '..', '../x', 'a/../b', '/etc/x', 'a//b', 'a/', 'a\\b', 'a\0b', 'a\nb', 'x'.repeat(256), 12, null])('refuses %j', (name) => {
    expect(safeName(name)).toBe(false)
  })
})

describe('how a saved export stands', () => {
  const stand = (over: Partial<SavedStand> = {}): SavedStand => ({ id: 'S1', running: false, lastBuild: 12, failed: null, problem: null, inTheWay: 0, written: true, ...over })

  test('is up to date at the newest good build, and behind an earlier one', () => {
    expect(savedState(stand(), 12)).toBe('ok')
    expect(savedState(stand({ lastBuild: 10 }), 12)).toBe('behind')
    // With no good build to hold it to, nothing is said to be newer.
    expect(savedState(stand(), null)).toBe('ok')
  })

  test('says a failed newer build before being behind, and not exported yet before both', () => {
    expect(savedState(stand({ lastBuild: 10, failed: 13 }), 12)).toBe('failed')
    expect(savedState(stand({ lastBuild: 0, failed: 13 }), 12)).toBe('new')
  })

  test('what wants the person comes first: a run, then a file in the way, then a run that failed', () => {
    expect(savedState(stand({ running: true, inTheWay: 2, problem: 'x' }), 12)).toBe('run')
    expect(savedState(stand({ lastBuild: 0, inTheWay: 2, problem: 'x' }), 12)).toBe('file')
    expect(savedState(stand({ problem: 'None of its pieces is in #12.' }), 12)).toBe('refused')
  })

  test('are counted by state, the worst first, in words', () => {
    const states = [stand(), stand({ inTheWay: 24, problem: 'x' }), stand({ lastBuild: 10 }), stand({ lastBuild: 9 })]
    expect(stateCounts(states, 12)).toEqual([
      { state: 'file', words: '1 with a file in the way' },
      { state: 'behind', words: '2 behind' },
      { state: 'ok', words: '1 up to date' }
    ])
    expect(stateCounts([], 12)).toEqual([])
  })
})

test('a failed build counts only when it is newer than what was exported', () => {
  expect(failedSince(12, { number: 13, status: 'failed' })).toBe(13)
  expect(failedSince(12, { number: 11, status: 'failed' })).toBeNull()
  expect(failedSince(12, { number: 13, status: 'ok' })).toBeNull()
  expect(failedSince(0, undefined)).toBeNull()
})

test('files in the way are said once, with their count', () => {
  expect(inTheWayWords('todo', 24)).toBe('24 files in exports/todo/ were not written by MOLDA, or were changed since, so nothing was exported. MOLDA leaves them alone unless you choose Replace it, Replace all or Remove it.')
})

describe('fromWords', () => {
  test('says the build the files are from', () => {
    expect(fromWords(12, { number: 12, status: 'ok' })).toBe('from #12')
  })

  test('and the failed build after it', () => {
    expect(fromWords(12, { number: 13, status: 'failed' })).toBe('from #12; #13 failed')
  })

  test('a failed build before it says nothing, and with no files there is nothing to say', () => {
    expect(fromWords(12, { number: 11, status: 'failed' })).toBe('from #12')
    expect(fromWords(0, { number: 11, status: 'failed' })).toBe('Not exported yet')
    expect(fromWords(0, undefined)).toBe('Not exported yet')
  })
})

describe('two names that are one file', () => {
  test.each([
    ['the same name', 'case-lid.stl', 'case-lid.stl'],
    ['capitals alone', 'case-Lid.stl', 'case-lid.stl'],
    ['an accented letter stored two ways', 'caf\u00e9.stl', 'cafe\u0301.stl'],
    ['both', 'Caf\u00c9.stl', 'cafe\u0301.stl'],
    ['a folder on the way', 'Parts/a.stl', 'parts/a.stl']
  ])('%s', (_what, one, other) => {
    expect(sameFile(one, other)).toBe(true)
    expect(fileKey(one)).toBe(fileKey(other))
  })

  test('names that differ in more are two files', () => {
    expect(sameFile('lid.stl', 'lid-2.stl')).toBe(false)
    expect(sameFile('cafe.stl', 'caf\u00e9.stl')).toBe(false)
  })

  test("the fold takes no locale: a Turkish computer's I is the same I", () => {
    const spy = vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(() => 'changed')
    expect(fileKey('LID')).toBe('lid')
    spy.mockRestore()
  })

  test('what sets two names apart is said', () => {
    expect(apartIn('Lid', 'lid')).toBe('in capital letters')
    expect(apartIn('caf\u00e9', 'cafe\u0301')).toBe('in how an accented letter is stored')
  })
})
