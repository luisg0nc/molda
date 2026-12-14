import { describe, expect, test } from 'vitest'
import {
  COPY_FILE,
  innerFolder,
  keptLine,
  MAX_SHELF_LINE_KEPT,
  MAX_SHELF_ENTRY_BYTES,
  MOST_SHELF_ENTRIES,
  olderWords,
  readCopyFile,
  readShelfFile,
  SHELF_ENTRY_ID,
  SHELF_FILE,
  type ShelfFile,
  writeCopyFile,
  writeShelfFile
} from './shelf'

const file: ShelfFile = { format: 1, id: 'm3_insert', toolkit: 'example', kind: 'snippet', name: 'M3 insert', version: 2, madeAt: '2026-01-02T03:04:05.000Z', from: { project: 'lamp', item: 'box' } }

describe("the shelf's names and limits", () => {
  test('are those of the plan', () => {
    expect([SHELF_FILE, COPY_FILE, MOST_SHELF_ENTRIES, MAX_SHELF_ENTRY_BYTES]).toEqual(['shelf.json', '.shelf.json', 500, 64 * 1024 * 1024])
  })

  test.each(['ab', 'm3_insert', `a${'b'.repeat(47)}`])('%s is an entry id', (id) => {
    expect(SHELF_ENTRY_ID.test(id)).toBe(true)
  })

  test.each(['a', 'M3', '3m', '_ab', 'a-b', 'a.b', 'a/b', '..', `a${'b'.repeat(48)}`])('%s is none', (id) => {
    expect(SHELF_ENTRY_ID.test(id)).toBe(false)
  })
})

describe('shelf.json', () => {
  test('is written as JSON of two spaces and read back', () => {
    const text = writeShelfFile(file)
    expect(text.endsWith('}\n')).toBe(true)
    expect(readShelfFile(text)).toEqual(file)
  })

  test.each([
    ['no JSON', '{'],
    ['another format', JSON.stringify({ ...file, format: 2 })],
    ['a bad id', JSON.stringify({ ...file, id: '../x' })],
    ['a version of 0', JSON.stringify({ ...file, version: 0 })],
    ['no kind', JSON.stringify({ ...file, kind: undefined })],
    ['no from', JSON.stringify({ ...file, from: undefined })]
  ])('is nothing with %s', (_why, text) => {
    expect(readShelfFile(text)).toBeNull()
  })
})

describe("a copy's .shelf.json", () => {
  test('is written and read back', () => {
    const copy = { entry: 'm3_insert', version: 3, copiedAt: '2026-01-02T03:04:05.000Z' }
    expect(readCopyFile(writeCopyFile(copy))).toEqual(copy)
  })

  test('is nothing when it names no entry', () => {
    expect(readCopyFile('{"version":1,"copiedAt":""}')).toBeNull()
    expect(readCopyFile('nonsense')).toBeNull()
  })
})

describe('a folder inside an item', () => {
  test.each(['shelf', 'shelf/m3_insert', 'a/b/c'])('%s is one', (path) => {
    expect(innerFolder(path)).toEqual(path.split('/'))
  })

  test.each(['', '.', '..', 'a/..', '../a', '/a', 'a/', 'a//b', 'a\\b', 'a\0b', '.git/hooks', 'a/.molda', '.GIT'])('%j is none', (path) => {
    expect(innerFolder(path)).toBeNull()
  })

  test('what is no text is none', () => {
    expect(innerFolder(undefined)).toBeNull()
  })
})

test('an older copy is said beside the version on the shelf', () => {
  expect(olderWords(2, 'a', 1)).toBe('v2 on the shelf, a has v1')
})

describe('a kept line', () => {
  test('keeps its paragraphs and its "- " lists, and nothing else of its whitespace', () => {
    expect(keptLine('  One\r\ntwo  three\n\n\n\nFour')).toBe('One two three\n\nFour')
    expect(keptLine('Sets:\n- a\n-  b\n  - c\n-d')).toBe('Sets:\n- a\n- b\n- c -d')
    expect(keptLine('\t\n\n')).toBe('')
    expect(keptLine(`${'word '.repeat(500)}`).length).toBeLessThanOrEqual(MAX_SHELF_LINE_KEPT)
  })

  test('folds every kind of space but a line break, and reads a blank line made of them', () => {
    expect(keptLine('a\n \nb  c')).toBe('a\n\nb c')
    expect(keptLine('a\u00a0\u00a0b\n\u00a0\nc')).toBe('a b\n\nc')
    expect(keptLine('a\u2028\u2028b')).toBe('a\n\nb')
  })

  test('is not cut to a last line that is only a dash', () => {
    const text = keptLine(`Sets:\n${Array.from({ length: 400 }, (_, at) => `- item${at}`).join('\n')}`)
    expect(text.length).toBeLessThanOrEqual(MAX_SHELF_LINE_KEPT)
    expect(text.endsWith('…')).toBe(true)
    expect(text).not.toMatch(/\n-…$/)
    expect(text.split('\n').at(-1)).toMatch(/^- item/)
  })
})
