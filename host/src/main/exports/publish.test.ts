// What is written into `<project>/exports/`: only MOLDA's own files, through no link.
import { createHash } from 'node:crypto'
import { existsSync, linkSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { setId } from '../../shared/exports'
import { ONE_FILE_HERE, tellsCapitalsApart } from '../../test/disk'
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
  // Names that are not of a run's temporary files. The one in capitals is no other name's twin, so that it can be made
  // beside them on a disk that takes capitals and small letters for the same.
  const mine = ['.0123456789abcde.tmp', '.ABCDEF0123456789.tmp', '.0123456789abcdef.tmp.bak', '0123456789abcdef.tmp', '.notes.tmp']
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

// Some computers MOLDA runs on take two names that differ only in capitals for one file, so they are one name here too.
describe('names that differ only in capitals', () => {
  const sheets = (pieces: string[] | 'all') => h.saved.save(h.project, { item: 'todo', export: 'sheets', options: {}, pieces })
  const last = (at = 0) => h.store.read(h.project.id).saved[at]!.last!
  const names = () => last().files.map((file) => `${file.name}${file.left ? ' left' : ''}`)
  const wrote = (name: string, text: string) => ({ name, sha256: sha(text), build: 1 })
  /** One file under two names, as a computer that tells no capitals apart has it; a hard link stands for that here. */
  const alsoAs = (name: string, other: string): void => {
    if (!existsSync(h.path('exports', 'todo', other))) linkSync(h.path('exports', 'todo', name), h.path('exports', 'todo', other))
  }

  test.each([
    ['the micro sign and the Greek mu', '10µF', '10μF'],
    ['the long s and the s', 'laſt', 'last']
  ])('pieces named with %s are refused as capitals are, and nothing is written', async (_letters, one, other) => {
    h.build('todo', 'one', { sections: [one, other] })
    await sheets('all')
    expect((await press())[0]).toMatchObject({ ok: false, words: expect.stringContaining(`The pieces "${one}" and "${other}" differ only in capital letters.`) })
    expect(h.files('exports', 'todo')).toEqual([])
  })

  test('of two saved exports, the one that wrote such a file first has it', async () => {
    h.build('todo', 'one', { sections: ['a', 'A'] })
    await sheets(['a'])
    await sheets(['A'])
    const reports = await press()
    expect(reports[0]!.ok).toBe(true)
    expect(reports[1]).toMatchObject({
      ok: false,
      words: 'exports/todo/a.txt is written by the saved export S1 (Sheets), and A.txt differs from it only in capital letters, so nothing was exported.'
    })
    expect(h.files('exports', 'todo')).toEqual(['a.txt'])
  })

  test('a project that already has both of a saved export loses neither: the run refuses, and the record stays', async (ctx) => {
    if (!tellsCapitalsApart(h.root)) ctx.skip(ONE_FILE_HERE)
    await sheets('all')
    const was = { build: 1, pieces: ['a', 'A'], files: [wrote('a.txt', 'a: one'), wrote('A.txt', 'A: one')] }
    await h.store.change(h.project.id, (records) => void (records.saved[0]!.last = structuredClone(was)))
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'a: one')
    writeFileSync(h.path('exports', 'todo', 'A.txt'), 'A: one')
    h.build('todo', 'two', { sections: ['a', 'A'] })
    await h.settle()
    expect((await press())[0]).toMatchObject({ ok: false, words: expect.stringContaining('The pieces "a" and "A" differ only in capital letters.') })
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'A.txt')]).toEqual(['a: one', 'A: one'])
    expect(last()).toEqual(was)
  })

  test('two saved exports that each have one of them already both refuse, and both files stay', async (ctx) => {
    if (!tellsCapitalsApart(h.root)) ctx.skip(ONE_FILE_HERE)
    h.build('todo', 'one', { sections: ['a', 'A'] })
    await sheets(['a'])
    await sheets(['A'])
    await h.store.change(h.project.id, (records) => {
      records.saved[0]!.last = { build: 1, pieces: ['a'], files: [wrote('a.txt', 'a: old')] }
      records.saved[1]!.last = { build: 1, pieces: ['A'], files: [wrote('A.txt', 'A: old')] }
    })
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'a: old')
    writeFileSync(h.path('exports', 'todo', 'A.txt'), 'A: old')
    expect((await press()).map((report) => report.ok)).toEqual([false, false])
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'A.txt')]).toEqual(['a: old', 'A: old'])
  })

  test('a set made earlier with both is not written out', async () => {
    await sheets(['a', 'b'])
    h.control.instead = async (_item, _options, ctx) => {
      writeFileSync(join(ctx.out, 'x.txt'), 'x')
      writeFileSync(join(ctx.out, 'y.txt'), 'y')
      return { verdict: 'Made', files: ['x.txt', 'y.txt'] }
    }
    // As an older MOLDA recorded one.
    await h.exporter.start(h.project, { item: 'todo', export: 'sheets', pieces: ['a', 'b'] }).then(async (started) => 'done' in started && (await started.done))
    await h.store.change(h.project.id, (records) => {
      const set = records.sets[0]!
      renameSync(h.path('.molda', setId(set), 'y.txt'), h.path('.molda', setId(set), 'X.txt'))
      set.files = ['x.txt', 'X.txt']
    })
    expect((await press())[0]).toMatchObject({ ok: false, words: expect.stringContaining('x.txt and X.txt, which differ only in capital letters') })
    expect(h.files('exports', 'todo')).toEqual([])
  })

  test('where the disk tells them apart, a piece that changed its capitals leaves its old file listed', async () => {
    await sheets('all')
    h.build('todo', 'one', { sections: ['a'] })
    await h.settle()
    await press()
    h.build('todo', 'two', { sections: ['A'] })
    await h.settle()
    expect((await press())[0]!.ok).toBe(true)
    if (tellsCapitalsApart(h.root)) {
      expect(h.files('exports', 'todo')).toEqual(['A.txt', 'a.txt'])
      expect(names()).toEqual(['A.txt', 'a.txt left'])
    } else expect(names()).toEqual(['A.txt'])
  })

  test('where the disk takes them for one file, it is MOLDA\'s under the new name, and nothing is left of the old', async () => {
    await sheets('all')
    h.build('todo', 'one', { sections: ['a'] })
    await h.settle()
    await press()
    alsoAs('a.txt', 'A.txt')
    h.build('todo', 'two', { sections: ['A'] })
    await h.settle()
    expect((await press())[0]!.ok).toBe(true)
    expect(h.text('exports', 'todo', 'A.txt')).toBe('A: two')
    expect(names()).toEqual(['A.txt'])
  })

  test.each([
    ['takes them for one file', true, []],
    ['tells them apart', false, ['a.txt']]
  ])('what a removed saved export left, where the disk %s', async (_disk, one, left) => {
    h.build('todo', 'one', { sections: ['a', 'A'] })
    await sheets(['a'])
    await press()
    await h.saved.remove(h.project, 'S1')
    if (one) alsoAs('a.txt', 'A.txt')
    // A file of MOLDA's own bytes under the other name, as one that tells no capitals apart would show it.
    else writeFileSync(h.path('exports', 'todo', 'A.txt'), 'a: one')
    if (!one && !tellsCapitalsApart(h.root)) return
    await sheets(['A'])
    expect((await press())[0]!.ok).toBe(true)
    expect(h.store.read(h.project.id).orphans.map((orphan) => orphan.name)).toEqual(left)
  })

  test('a toolkit that changes only the capitals of an ending, for the same pieces, has kept its names', async () => {
    h.build('todo', 'one', { sections: ['a'] })
    await sheets('all')
    await press()
    h.control.suffix = '.TXT'
    h.build('todo', 'two', { sections: ['a'] })
    await h.settle()
    expect((await press())[0]!.ok).toBe(true)
  })

  test('a file MOLDA did not write, offered once though a record names it in other capitals', async () => {
    await sheets('all')
    await h.store.change(h.project.id, (records) => void (records.saved[0]!.last = { build: 1, pieces: ['a', 'z'], files: [{ ...wrote('a.txt', 'a: old'), left: true }] }))
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'mine')
    alsoAs('a.txt', 'A.txt')
    h.build('todo', 'two', { sections: ['A'] })
    await h.settle()
    expect((await press())[0]!.ok).toBe(false)
    expect((await h.saved.views(h.project, 'todo'))[0]!.offers.map((offer) => offer.name)).toEqual(['A.txt'])
  })

  // On the macOS runner, whose disk takes the two for one file. Where the disk tells them apart there is no such case.
  test('a file MOLDA did not write whose name differs only in capitals from one of its own is in the way', async (ctx) => {
    if (tellsCapitalsApart(h.root)) ctx.skip('this file system tells capital letters apart')
    h.build('todo', 'one', { sections: ['a'] })
    await sheets('all')
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'A.txt'), 'mine')
    expect((await press())[0]).toMatchObject({ ok: false, words: expect.stringContaining('was not written by MOLDA') })
    expect(h.text('exports', 'todo', 'A.txt')).toBe('mine')
    expect((await h.saved.views(h.project, 'todo'))[0]!.offers.map((offer) => offer.name)).toEqual(['a.txt'])
  })
})
