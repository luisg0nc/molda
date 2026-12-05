// Numbered sets: made as a job of the item, recorded, and pruned.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setId } from '../../shared/exports'
import { exportsHarness, type Harness } from '../../test/exportsHarness'

let h: Harness
beforeEach(async () => {
  h = await exportsHarness()
})
afterEach(() => h.end())

/** A one-off, made and seen to its end. */
async function oneOff(over: { export?: string; options?: Record<string, unknown>; pieces?: string[]; build?: number } = {}) {
  const started = await h.exporter.start(h.project, { item: 'todo', export: 'words', ...over })
  if ('done' in started) await started.done
  await h.settle()
  return started
}
const sets = () => h.store.read(h.project.id).sets

test('a set is made from the newest good build into a folder the host made empty, and recorded', async () => {
  h.build('todo', 'one')
  h.build('todo', 'two')
  h.build('todo', '', { failed: true })
  await oneOff()
  const [set] = sets()
  expect(set).toMatchObject({ item: 'todo', toolkit: 'example', export: 'words', build: 2, options: { letters: 'as-written', count: false }, pieces: [], files: ['note.txt'], verdict: 'Made 1.', kept: false })
  expect(h.text('.molda', ...setId(set!).split('/'), 'note.txt')).toBe('two')
  // A one-off writes nothing in the project's exports folder.
  expect(h.files('exports')).toEqual([])
})

test('the same options again answer the set there is, and run no job; other options or pieces make another', async () => {
  h.build('todo', 'one', { sections: ['a', 'b'] })
  await oneOff()
  const again = await h.exporter.start(h.project, { item: 'todo', export: 'words', options: { letters: 'as-written' } })
  expect(again).toMatchObject({ earlier: { build: 1 }, words: 'Made earlier from #1: nothing was made again.' })
  expect(h.made).toEqual(['words todo #1 '])
  await oneOff({ options: { letters: 'upper' } })
  expect(h.setFolders()).toHaveLength(2)
  await oneOff({ export: 'sheets' })
  await oneOff({ export: 'sheets', pieces: ['a'] })
  expect(h.made.slice(2)).toEqual(['sheets todo #1 a+b', 'sheets todo #1 a'])
  expect(h.setFolders()).toHaveLength(4)
})

test('a set whose files are gone is made again', async () => {
  h.build('todo', 'one')
  await oneOff()
  rmSync(h.path('.molda', ...setId(sets()[0]!).split('/'), 'note.txt'))
  await oneOff()
  expect(h.made).toHaveLength(2)
  expect(sets()).toHaveLength(1)
})

describe('pruning', () => {
  test('a new set prunes the 4th build, folder and record; a kept one stays, and is kept after a reopen', async () => {
    h.build('todo', 'one')
    await oneOff()
    await h.exporter.keep(h.project.id, setId(sets()[0]!), true)
    for (const text of ['two', 'three', 'four', 'five']) {
      h.build('todo', text)
      await oneOff()
    }
    expect(sets().map((set) => set.build)).toEqual([1, 3, 4, 5])
    expect(h.setFolders().map((folder) => folder.split('/')[1])).toEqual(['1', '3', '4', '5'])
    h.store.keepOnly(null)
    await h.store.open(h.project)
    expect(sets().map((set) => [set.build, set.kept])).toEqual([[1, true], [3, false], [4, false], [5, false]])
  })

  test('a set of an old build that is being made is not pruned by its own arrival', async () => {
    for (const text of ['one', 'two', 'three', 'four']) {
      h.build('todo', text)
      if (text !== 'one') await oneOff()
    }
    await oneOff({ build: 1 })
    expect(sets().map((set) => set.build).sort()).toEqual([1, 2, 3, 4])
    h.build('todo', 'five')
    await oneOff()
    expect(sets().map((set) => set.build).sort()).toEqual([3, 4, 5])
  })

  test('a set whose folder is gone by hand goes at the next prune, kept or not', async () => {
    h.build('todo', 'one')
    await oneOff()
    await h.exporter.keep(h.project.id, setId(sets()[0]!), true)
    rmSync(h.path('.molda', ...setId(sets()[0]!).split('/')), { recursive: true })
    expect(h.exporter.sets(h.project, 'todo').map((set) => set.gone)).toEqual([true])
    h.build('todo', 'two')
    await oneOff()
    expect(sets().map((set) => set.build)).toEqual([2])
  })

  test("nothing else in a toolkit's storage is touched, by ten makes and prunes", async () => {
    mkdirSync(h.path('.molda', 'example', 'old', 'a', '3'), { recursive: true })
    writeFileSync(h.path('.molda', 'example', 'old', 'a', '3', 'note.txt'), 'from before')
    for (let n = 1; n <= 10; n++) {
      h.build('todo', `text ${n}`)
      await oneOff()
    }
    expect(sets()).toHaveLength(3)
    expect(h.files('.molda', 'example', 'old')).toEqual(['a/3/note.txt'])
    expect(h.text('.molda', 'example', 'old', 'a', '3', 'note.txt')).toBe('from before')
  })

  test('a link in place of a set folder is not gone through', async () => {
    const outside = join(h.root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'mine.txt'), 'mine')
    h.build('todo', 'one')
    await oneOff()
    const folder = h.path('.molda', ...setId(sets()[0]!).split('/'))
    rmSync(folder, { recursive: true })
    symlinkSync(outside, folder)
    await h.exporter.remove(h.project, setId(sets()[0]!))
    expect(sets()).toEqual([])
    expect(h.files('..', 'outside')).toEqual(['mine.txt'])
  })

  test('Remove takes the folder and the record, and is refused while its job runs', async () => {
    h.build('todo', 'one')
    await oneOff()
    const id = setId(sets()[0]!)
    let open!: () => void
    h.control.gate = new Promise((resolve) => (open = resolve))
    // Its publish would run as the item's job, with the set held.
    const started = await h.exporter.start(h.project, { item: 'todo', export: 'words' }, async () => await h.control.gate!)
    await expect(h.exporter.remove(h.project, id)).rejects.toThrow('its job runs')
    open()
    if ('done' in started) await started.done
    await h.exporter.remove(h.project, id)
    expect(sets()).toEqual([])
    expect(h.setFolders()).toEqual([])
  })
})

describe('what makes no set', () => {
  test.each([
    ['a name that leads out', ['../x'], /"\.\.\/x" is not the name of a file in the set's folder/],
    ['a folder', ['sub'], /sub is not a file/],
    ['a file that is not there', ['none.txt'], /none\.txt is not a file/],
    ['a link', ['way.txt'], /way\.txt is not a file/],
    ['a file through a linked folder', ['linked/mine.txt'], /linked\/mine\.txt is not a file/],
    ['nothing', [], /made no file/],
    ['one file twice', ['a.txt', 'a.txt'], /a\.txt twice/]
  ])('%s: the folder is deleted and the job ends with why', async (_what, files, why) => {
    h.build('todo', 'one')
    writeFileSync(join(h.root, 'mine.txt'), 'mine')
    h.control.instead = async (_item, _options, ctx) => {
      await writeFile(join(ctx.out, 'a.txt'), 'a')
      await writeFile(join(ctx.out, '..', 'x'), 'x')
      await mkdir(join(ctx.out, 'sub'))
      symlinkSync(join(h.root, 'mine.txt'), join(ctx.out, 'way.txt'))
      symlinkSync(h.root, join(ctx.out, 'linked'))
      return { verdict: 'Made', files }
    }
    await expect(oneOff()).rejects.toThrow(why)
    expect(sets()).toEqual([])
    expect(h.setFolders()).toEqual([])
    expect(h.jobs.last(h.project.id)[0]!.verdict).toMatch(why)
  })

  test('a throw', async () => {
    h.build('todo', 'one')
    h.control.instead = async () => {
      throw new Error('the tool is broken')
    }
    await expect(oneOff()).rejects.toThrow('the tool is broken')
    expect(h.setFolders()).toEqual([])
  })

  test('Cancel, even when make answers as if all were well', async () => {
    h.build('todo', 'one')
    h.control.instead = async (_item, _options, ctx) => {
      await writeFile(join(ctx.out, 'a.txt'), 'a')
      h.jobs.cancel(h.project.id, 'todo')
      return { verdict: 'Made', files: ['a.txt'] }
    }
    await expect(oneOff()).rejects.toThrow('Cancelled')
    expect(sets()).toEqual([])
    expect(h.setFolders()).toEqual([])
  })
})

test("a job that runs already refuses it, in the jobs' words, and no folder is touched", async () => {
  h.build('todo', 'one')
  let open!: () => void
  const counting = await h.jobs.run('example', h.project.id, { item: 'todo', label: 'Counting' }, () => new Promise((resolve) => (open = () => resolve({ verdict: 'Counted' }))))
  await expect(oneOff()).rejects.toThrow('todo is already running Counting.')
  expect(h.setFolders()).toEqual([])
  open()
  await counting.done
})

test.each([
  ['no good build', () => h.build('todo', '', { failed: true }), {}, 'todo has no good build to export from yet.'],
  ['a build that is not kept', () => h.build('todo', 'one'), { build: 7 }, 'Build #7 of todo is not kept any more.'],
  ['an export there is not', () => h.build('todo', 'one'), { export: 'none' }, 'todo has no export "none". Its exports are sheets, words.'],
  ['an option that is wrong', () => h.build('todo', 'one'), { options: { letters: 'small' } }, 'The options of Words are wrong'],
  ['a piece the build lacks', () => h.build('todo', 'one', { sections: ['a'] }), { export: 'sheets', pieces: ['z'] }, '#1 of todo has no piece "z".'],
  ['a toolkit switched off', () => (h.build('todo', 'one'), h.on.clear()), {}, 'Example is switched off in this project.']
])('%s is refused in words', async (_what, before, over, words) => {
  before()
  await expect(oneOff(over)).rejects.toThrow(words)
  expect(h.made).toEqual([])
})

test("git is told to pass over a toolkit's sets, and not over exports.json", async () => {
  h.build('todo', 'one')
  await oneOff()
  const lines = h.text('.molda', '.gitignore').split('\n')
  expect(lines).toContain('example/exports/')
  expect(lines).not.toContain('exports.json')
  expect(h.files('.molda')).toContain('exports.json')
})

// Some computers MOLDA runs on take two names that differ only in capitals, or in how an accented letter is stored, for
// one file. So they are one name on every computer.
describe('two names that are one file', () => {
  test.each([
    ['in capital letters', 'Lid', 'lid'],
    ['in how an accented letter is stored', 'caf\u00e9', 'cafe\u0301']
  ])('two pieces whose names differ only %s refuse the export before anything is made', async (how, one, other) => {
    h.build('todo', 'one', { sections: [one, other, 'base'] })
    await expect(oneOff({ export: 'sheets' })).rejects.toThrow(
      `The pieces "${one}" and "${other}" differ only ${how}. Some computers take two file names that differ only like that for one file, so one piece's file would replace the other's. Rename one of the two, then export again. Nothing was written.`
    )
    expect(h.made).toEqual([])
    expect(sets()).toEqual([])
    expect(h.setFolders()).toEqual([])
  })

  test('one of the two alone is exported', async () => {
    h.build('todo', 'one', { sections: ['Lid', 'lid'] })
    await oneOff({ export: 'sheets', pieces: ['lid'] })
    expect(sets()[0]!.files).toEqual(['lid.txt'])
  })

  test('two such files that a make names make no set', async () => {
    h.build('todo', 'one')
    h.control.instead = async (_item, _options, ctx) => {
      await writeFile(join(ctx.out, 'a.txt'), 'a')
      // On a computer that takes them for one, this is the same file again.
      await writeFile(join(ctx.out, 'A.txt'), 'A')
      return { verdict: 'Made', files: ['a.txt', 'A.txt'] }
    }
    await expect(oneOff()).rejects.toThrow(
      'It named a.txt and A.txt, which differ only in capital letters. Some computers take two such names for one file. Nothing was written.'
    )
    expect(sets()).toEqual([])
    expect(h.setFolders()).toEqual([])
  })
})
