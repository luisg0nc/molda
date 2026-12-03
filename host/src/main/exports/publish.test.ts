// What is written into `<project>/exports/`: only MOLDA's own files, through no link.
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { exportsHarness, type Harness } from '../../test/exportsHarness'

let h: Harness
beforeEach(async () => {
  h = await exportsHarness()
  h.build('todo', 'one', { sections: ['a', 'b'] })
})
afterEach(() => h.end())

const save = (id: 'words' | 'sheets', options: Record<string, unknown> = {}) => h.saved.save(h.project, { item: 'todo', export: id, options, pieces: 'all' })
async function press() {
  const reports = await h.saved.run(h.project, 'todo')
  await h.settle()
  return reports
}
const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

describe('a link is not followed', () => {
  const outside = (): string => {
    const dir = join(h.root, 'outside')
    mkdirSync(join(dir, 'todo'), { recursive: true })
    return dir
  }

  test.each([
    ['at exports/', () => symlinkSync(outside(), h.path('exports')), /exports is a link/],
    ['at exports/<item>/', () => (mkdirSync(h.path('exports')), symlinkSync(join(outside(), 'todo'), h.path('exports', 'todo'))), /exports\/todo is a link/],
    ['in the place of a file', () => (writeFileSync(join(outside(), 'mine.txt'), 'mine'), mkdirSync(h.path('exports', 'todo'), { recursive: true }), symlinkSync(join(h.root, 'outside', 'mine.txt'), h.path('exports', 'todo', 'note.txt'))), /exports\/todo\/note\.txt is not a plain file/]
  ])('%s', async (_where, plant, why) => {
    plant()
    await save('words')
    const [report] = await press()
    expect(report!.ok).toBe(false)
    expect(report!.words).toMatch(why)
    expect(h.files('..', 'outside').filter((name) => name !== 'mine.txt')).toEqual([])
    // Nothing to choose: MOLDA offers to replace or remove a file, never a link.
    expect((await h.saved.views(h.project, 'todo'))[0]!.offers).toEqual([])
  })

  test('a file where exports/ should be a folder', async () => {
    writeFileSync(h.path('exports'), 'a file')
    await save('words')
    expect((await press())[0]!.words).toMatch(/exports is a file, not a folder/)
    expect(h.text('exports')).toBe('a file')
  })
})

test('a file is written beside its place and renamed: no temporary file stays, and the new file is another one', async () => {
  await save('words')
  await press()
  const before = lstatSync(h.path('exports', 'todo', 'note.txt')).ino
  h.build('todo', 'two')
  await press()
  expect(lstatSync(h.path('exports', 'todo', 'note.txt')).ino).not.toBe(before)
  expect(readdirSync(h.path('exports', 'todo'))).toEqual(['note.txt'])
})

test('exports.json holds what MOLDA wrote, by name and SHA-256, so a restart still knows its files', async () => {
  await save('words')
  await press()
  h.store.keepOnly(null)
  await h.store.open(h.project)
  expect(h.store.read(h.project.id).saved[0]!.last).toEqual({ build: 1, pieces: [], files: [{ name: 'note.txt', sha256: sha('one'), build: 1 }] })
  h.build('todo', 'two')
  expect((await press())[0]!.ok).toBe(true)
  expect(h.text('exports', 'todo', 'note.txt')).toBe('two')
})

test.each(['the old bytes', 'the new bytes'])('after a run that stopped between the record and the end, %s are still its own', async (which) => {
  await save('words')
  await press()
  await h.store.change(h.project.id, (records) => {
    records.saved[0]!.last!.files = [{ name: 'note.txt', sha256: sha('one'), build: 1, next: { sha256: sha('half way'), build: 2 } }]
  })
  writeFileSync(h.path('exports', 'todo', 'note.txt'), which === 'the old bytes' ? 'one' : 'half way')
  h.build('todo', 'two')
  h.build('todo', 'three')
  expect((await press())[0]!.ok).toBe(true)
  expect(h.text('exports', 'todo', 'note.txt')).toBe('three')
})

test('two saved exports naming one file: the one that wrote it first owns it, and nothing of the other is written', async () => {
  await save('words')
  await save('words', { letters: 'upper' })
  const reports = await press()
  expect(reports[0]!.ok).toBe(true)
  expect(reports[1]).toMatchObject({ ok: false, words: 'exports/todo/note.txt is written by the saved export S1 (Words), so nothing was exported.' })
  expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
})

test('a saved export that is removed leaves its files, which one saved again may write over', async () => {
  await save('words')
  await press()
  await h.saved.remove(h.project, 'S1')
  expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
  await save('words', { letters: 'upper' })
  expect((await press())[0]!.ok).toBe(true)
  expect(h.text('exports', 'todo', 'note.txt')).toBe('ONE')
  expect(h.store.read(h.project.id).orphans).toEqual([])
})

describe('names that changed', () => {
  test('for the same pieces are refused, saying which, and nothing is written', async () => {
    await save('sheets')
    await press()
    h.control.suffix = '.md'
    h.build('todo', 'two', { sections: ['a', 'b'] })
    expect((await press())[0]).toMatchObject({
      ok: false,
      words: 'The files of S1 changed their names, though it makes the same pieces as for #1: a.md and b.md came, a.txt and b.txt went. Nothing was written. Remove the saved export and save it again to take the new names.'
    })
    expect(h.files('exports', 'todo')).toEqual(['a.txt', 'b.txt'])
  })

  test('may differ when the pieces do', async () => {
    await save('sheets')
    await press()
    h.build('todo', 'two', { sections: ['a', 'c'] })
    expect((await press())[0]!.ok).toBe(true)
    expect(h.files('exports', 'todo')).toEqual(['a.txt', 'b.txt', 'c.txt'])
  })
})

test("the temporary files a run that never ended left in the item's folder go with the next one, and nothing else, through no link", async () => {
  const outside = join(h.root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, '.00000000000000ff.tmp'), 'theirs')
  mkdirSync(h.path('exports', 'todo', 'sub'), { recursive: true })
  writeFileSync(h.path('exports', 'todo', '.0123456789abcdef.tmp'), 'left')
  writeFileSync(h.path('exports', 'todo', 'sub', '.fedcba9876543210.tmp'), 'left')
  // Names that are not of a run's temporary files.
  const mine = ['.0123456789abcde.tmp', '.0123456789ABCDEF.tmp', '.0123456789abcdef.tmp.bak', '0123456789abcdef.tmp', '.notes.tmp']
  for (const name of mine) writeFileSync(h.path('exports', 'todo', name), 'mine')
  symlinkSync(outside, h.path('exports', 'todo', 'away'))
  symlinkSync(join(outside, '.00000000000000ff.tmp'), h.path('exports', 'todo', '.aaaaaaaaaaaaaaaa.tmp'))
  await save('words')
  expect((await press())[0]!.ok).toBe(true)
  expect(readdirSync(h.path('exports', 'todo')).sort()).toEqual(['.aaaaaaaaaaaaaaaa.tmp', ...mine, 'away', 'note.txt', 'sub'].sort())
  expect(readdirSync(h.path('exports', 'todo', 'sub'))).toEqual([])
  expect(readdirSync(outside)).toEqual(['.00000000000000ff.tmp'])
})

test('a later file that changes while the new ones are staged refuses the whole, before any is renamed', async () => {
  await save('sheets')
  await press()
  h.build('todo', 'two', { sections: ['a', 'b'] })
  const change = h.store.change.bind(h.store)
  // The record of the new bytes is written once all are staged, just before the renames.
  let changed = false
  const spy = vi.spyOn(h.store, 'change').mockImplementation(async (...args) => {
    const done = await change(...args)
    if (!changed && h.files('exports', 'todo').some((name) => name.endsWith('.tmp'))) {
      changed = true
      writeFileSync(h.path('exports', 'todo', 'b.txt'), 'changed by hand')
    }
    return done
  })
  const [report] = await press()
  spy.mockRestore()
  expect(report).toMatchObject({ ok: false, words: 'exports/todo/b.txt changed while it was being exported: it is left as it is.' })
  expect(h.text('exports', 'todo', 'a.txt')).toBe('a: one')
  expect(h.text('exports', 'todo', 'b.txt')).toBe('changed by hand')
  expect(h.files('exports', 'todo')).toEqual(['a.txt', 'b.txt'])
})

// Pinned for macOS, where Finder writes these: only the names an export writes are looked at.
test('a ._x file in exports/ is not a file MOLDA did not write', async () => {
  await save('words')
  mkdirSync(h.path('exports', 'todo'), { recursive: true })
  writeFileSync(h.path('exports', 'todo', '._note.txt'), 'Finder')
  writeFileSync(h.path('exports', 'todo', '.DS_Store'), 'Finder')
  expect((await press())[0]!.ok).toBe(true)
  expect((await h.saved.views(h.project, 'todo'))[0]!.offers).toEqual([])
  expect(readdirSync(h.path('exports', 'todo')).sort()).toEqual(['.DS_Store', '._note.txt', 'note.txt'])
})

test('a file that is gone is written again', async () => {
  await save('words')
  await press()
  rmSync(h.path('exports', 'todo', 'note.txt'))
  expect((await press())[0]!.ok).toBe(true)
  expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
})
