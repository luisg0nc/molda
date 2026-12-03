// Saved exports: set up once, run with nothing to choose, and kept up to date.
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { exportsHarness, type Harness } from '../../test/exportsHarness'

let h: Harness
beforeEach(async () => {
  h = await exportsHarness()
})
afterEach(() => h.end())

const sheets = (pieces: 'all' | string[] = 'all') => h.saved.save(h.project, { item: 'todo', export: 'sheets', pieces })
const words = (options: Record<string, unknown> = {}, item = 'todo') => h.saved.save(h.project, { item, export: 'words', options, pieces: 'all' })
/** "Export" on an item. */
async function press(item: string | null = 'todo') {
  const reports = await h.saved.run(h.project, item)
  await h.settle()
  return reports
}
const view = async (id = 'S1') => (await h.saved.views(h.project, 'todo')).find((one) => one.id === id)!

test('set up once, the note changed twice, "Export" pressed once: the newest good build, under the same names', async () => {
  h.build('todo', 'one', { sections: ['a', 'b'] })
  await words()
  await sheets()
  await press()
  expect(h.files('exports')).toEqual(['todo/a.txt', 'todo/b.txt', 'todo/note.txt'])
  h.build('todo', 'two', { sections: ['a', 'b'] })
  h.build('todo', 'three', { sections: ['a', 'b'] })
  await h.settle()
  // Neither is kept up to date, so nothing ran.
  expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
  h.made.length = 0
  const reports = await press()
  expect(h.made).toEqual(['words todo #3 ', 'sheets todo #3 a+b'])
  expect(reports.map((one) => [one.saved, one.ok])).toEqual([['S1', true], ['S2', true]])
  expect(reports[0]!.words).toBe('Made 1. Written to exports/todo/: note.txt.')
  expect(h.files('exports')).toEqual(['todo/a.txt', 'todo/b.txt', 'todo/note.txt'])
  expect(h.text('exports', 'todo', 'note.txt')).toBe('three')
  expect(h.text('exports', 'todo', 'b.txt')).toBe('b: three')
  expect((await view()).from).toBe('from #3')
})

test('pressed again with nothing new, the files are written from the set there is', async () => {
  h.build('todo', 'one')
  await words()
  await press()
  rmSync(h.path('exports'), { recursive: true })
  await press()
  expect(h.made).toHaveLength(1)
  expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
})

test('"Export all" runs every item\'s, and reports each', async () => {
  h.build('todo', 'one')
  h.build('lid', 'two')
  await words()
  await words({}, 'lid')
  const reports = await press(null)
  expect(reports.map((one) => [one.item, one.saved, one.ok]).sort()).toEqual([['lid', 'S2', true], ['todo', 'S1', true]])
  expect(h.files('exports')).toEqual(['lid/note.txt', 'todo/note.txt'])
})

test('a saved export of an item that has left the project is kept, and neither counted nor run', async () => {
  h.build('todo', 'one')
  h.build('lid', 'two')
  await words()
  await words({}, 'lid')
  h.items.splice(1, 1)
  expect(h.saved.runnable(h.project).map((one) => one.item)).toEqual(['todo'])
  expect((await press(null)).map((one) => one.item)).toEqual(['todo'])
  expect(h.saved.list(h.project.id).map((one) => one.item)).toEqual(['todo', 'lid'])
})

test('saving the same export twice is refused, and so is a piece the build lacks', async () => {
  h.build('todo', 'one', { sections: ['a'] })
  await words({ letters: 'upper' })
  await expect(words({ letters: 'upper' })).rejects.toThrow('That export is saved already, as S1.')
  await expect(sheets(['z'])).rejects.toThrow('#1 of todo has no piece "z".')
  await expect(sheets([])).rejects.toThrow('Choose at least one piece.')
  await expect(h.saved.save(h.project, { item: 'todo', export: 'words', pieces: ['a'] })).rejects.toThrow('Words has no pieces to choose.')
})

describe('pieces', () => {
  test('a piece removed from the build is reported and its file stays, and comes back over it', async () => {
    h.build('todo', 'one', { sections: ['a', 'b'] })
    await sheets()
    await press()
    h.build('todo', 'two', { sections: ['a'] })
    expect((await view()).notes).toEqual([{ says: '"b" was in #1 and is not in #2.' }])
    const [report] = await press()
    expect(report).toMatchObject({ ok: true })
    expect(report!.words).toContain('b.txt is from #1: #2 did not make it')
    expect(h.text('exports', 'todo', 'b.txt')).toBe('b: one')
    expect((await view()).offers).toMatchObject([{ name: 'b.txt', file: 'exports/todo/b.txt', why: 'left', says: 'b.txt is from #1: #2 did not make it' }])
    // Said at every look after, not only once.
    h.build('todo', 'three', { sections: ['a'] })
    await press()
    expect((await view()).offers[0]!.says).toBe('b.txt is from #1: #3 did not make it')
    h.build('todo', 'four', { sections: ['a', 'b'] })
    await press()
    expect(h.text('exports', 'todo', 'b.txt')).toBe('b: four')
    expect((await view()).offers).toEqual([])
  })

  test('"all" takes in a piece that appears later; a chosen list keeps to itself, and the page says both ways', async () => {
    h.build('todo', 'one', { sections: ['a', 'b'] })
    await sheets()
    await sheets(['b'])
    rmSync(h.path('exports'), { recursive: true, force: true })
    h.build('todo', 'two', { sections: ['a', 'c'] })
    expect((await view('S1')).notes).toEqual([])
    // What it leaves out is one note with a count, however many.
    expect((await view('S2')).notes).toEqual([{ says: '"b" is not in #2.' }, { says: '2 pieces of #2 are not in it', of: ['Section a', 'Section c'] }])
    const reports = await press()
    expect(h.files('exports', 'todo')).toEqual(['a.txt', 'c.txt'])
    expect(reports[1]).toMatchObject({ ok: false, words: 'None of its pieces is in #2: "b".' })
    // One alone is a sentence.
    h.build('todo', 'three', { sections: ['b', 'c'] })
    expect((await view('S2')).notes).toEqual([{ says: 'It does not include "Section c".' }])
  })

  test('a chosen piece that is missing is said in the report', async () => {
    h.build('todo', 'one', { sections: ['a', 'b'] })
    await sheets(['a', 'b'])
    h.build('todo', 'two', { sections: ['a'] })
    const [report] = await press()
    expect(report!.words).toContain('"b" is not in #2, so no file was made for it.')
    expect(h.made).toEqual(['sheets todo #2 a'])
  })

  test('Remove it takes away the file of a piece that left, and no other', async () => {
    h.build('todo', 'one', { sections: ['a', 'b'] })
    await sheets()
    await press()
    h.build('todo', 'two', { sections: ['a'] })
    await press()
    const [offer] = (await view()).offers
    await h.saved.removeFile(h.project, 'S1', offer!.name, offer!.seen)
    expect(h.files('exports', 'todo')).toEqual(['a.txt'])
    expect((await view()).offers).toEqual([])
    expect(h.store.read(h.project.id).saved[0]!.last!.files.map((file) => file.name)).toEqual(['a.txt'])
  })

  test('a file of a piece that left, removed by hand, is offered no more', async () => {
    h.build('todo', 'one', { sections: ['a', 'b'] })
    await sheets()
    await press()
    h.build('todo', 'two', { sections: ['a'] })
    await press()
    rmSync(h.path('exports', 'todo', 'b.txt'))
    expect((await view()).offers).toEqual([])
  })
})

describe('keep up to date', () => {
  test('is off at first; on, each good build is exported', async () => {
    h.build('todo', 'one')
    await words()
    expect((await view()).keepUpToDate).toBe(false)
    await press()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    h.build('todo', 'two')
    await h.settle()
    expect(h.text('exports', 'todo', 'note.txt')).toBe('two')
  })

  test('two quick builds make one export, of the second', async () => {
    h.build('todo', 'one')
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    // Another job has the item while both land.
    let open!: () => void
    const counting = await h.jobs.run('example', h.project.id, { item: 'todo', label: 'Counting' }, () => new Promise((resolve) => (open = () => resolve({ verdict: 'Counted' }))))
    h.build('todo', 'two')
    h.build('todo', 'three')
    await new Promise((done) => setTimeout(done, 20))
    expect(h.made).toEqual([])
    open()
    await counting.done
    await h.settle()
    expect(h.made).toEqual(['words todo #3 '])
    expect(h.text('exports', 'todo', 'note.txt')).toBe('three')
  })

  test('builds that land while one is exported make one export more, of the newest', async () => {
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    let open!: () => void
    h.control.gate = new Promise((resolve) => (open = resolve))
    h.build('todo', 'one')
    await expect.poll(() => h.made.length).toBe(1)
    h.build('todo', 'two')
    h.build('todo', 'three')
    h.control.gate = null
    open()
    await h.settle()
    expect(h.made).toEqual(['words todo #1 ', 'words todo #3 '])
    expect(h.text('exports', 'todo', 'note.txt')).toBe('three')
  })

  test('a failed build runs nothing: the files stay, and the page says so', async () => {
    h.build('todo', 'one')
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    await press()
    h.made.length = 0
    h.build('todo', '', { failed: true })
    await h.settle()
    expect(h.made).toEqual([])
    expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
    expect(await view()).toMatchObject({ from: 'from #1; #2 failed', lastBuild: 1, failed: 2 })
  })

  test('switched off, the files stay, and it says so', async () => {
    h.build('todo', 'one')
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    await press()
    expect(await h.saved.keepUpToDate(h.project, 'S1', false)).toBe('S1 is not kept up to date any more. Its files in exports/todo/ stay as they are.')
    h.build('todo', 'two')
    await h.settle()
    expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
  })

  test('a project that is closed drops what waits', async () => {
    h.build('todo', 'one')
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    let open!: () => void
    const counting = await h.jobs.run('example', h.project.id, { item: 'todo', label: 'Counting' }, () => new Promise((resolve) => (open = () => resolve({ verdict: 'Counted' }))))
    h.build('todo', 'two')
    h.saved.close(h.project.id)
    open()
    await counting.done
    await h.settle()
    expect(h.made).toEqual([])
  })

  test('what refused it is on the page', async () => {
    await words()
    await h.saved.keepUpToDate(h.project, 'S1', true)
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'note.txt'), 'mine')
    h.build('todo', 'one')
    await h.settle()
    expect((await view()).problem).toContain('exports/todo/note.txt was not written by MOLDA')
    expect(h.text('exports', 'todo', 'note.txt')).toBe('mine')
  })
})

describe('a job of the item', () => {
  test('one that is not an export refuses "Export", in the jobs\' words', async () => {
    h.build('todo', 'one')
    await words()
    let open!: () => void
    const counting = await h.jobs.run('example', h.project.id, { item: 'todo', label: 'Counting' }, () => new Promise((resolve) => (open = () => resolve({ verdict: 'Counted' }))))
    expect(await press()).toMatchObject([{ ok: false, words: 'todo is already running Counting.' }])
    open()
    await counting.done
  })

  test('each saved export runs as a job of its own, and Cancel ends the run', async () => {
    h.build('todo', 'one', { sections: ['a'] })
    await words()
    await sheets()
    h.control.instead = async (_item, _options, ctx) => {
      expect(h.jobs.state(h.project.id, 'todo')!.label).toBe('Export: Words')
      h.jobs.cancel(h.project.id, 'todo')
      ctx.signal.throwIfAborted()
      return { verdict: 'Made', files: [] }
    }
    const reports = await press()
    expect(reports.map((one) => one.words)).toEqual(['Cancelled.', 'Not run: the export before it was cancelled.'])
    expect(h.made).toHaveLength(1)
  })
})

describe('what MOLDA did not write', () => {
  const foreign = 'exports/todo/note.txt was not written by MOLDA, or was changed since, so nothing was exported. MOLDA leaves it alone unless you choose Replace it or Remove it on the Export page.'

  beforeEach(async () => {
    h.build('todo', 'one', { sections: ['a'] })
    await words()
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'note.txt'), 'mine')
  })

  test('is not touched, and the export is refused naming it, with what the page offers', async () => {
    expect(await press()).toMatchObject([{ ok: false, words: foreign }])
    expect(h.text('exports', 'todo', 'note.txt')).toBe('mine')
    expect(h.files('exports')).toEqual(['todo/note.txt'])
    expect(await view()).toMatchObject({
      problem: foreign,
      offers: [{ file: 'exports/todo/note.txt', name: 'note.txt', why: 'foreign', says: 'exports/todo/note.txt was not written by MOLDA, or was changed since.' }]
    })
  })

  test('a file edited by hand after MOLDA wrote it is the same', async () => {
    rmSync(h.path('exports'), { recursive: true })
    await press()
    writeFileSync(h.path('exports', 'todo', 'note.txt'), 'edited')
    h.build('todo', 'two')
    expect(await press()).toMatchObject([{ ok: false, words: foreign }])
    expect(h.text('exports', 'todo', 'note.txt')).toBe('edited')
  })

  test('nothing else of the run is written', async () => {
    await sheets()
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'also mine')
    rmSync(h.path('exports', 'todo', 'note.txt'))
    h.build('todo', 'two', { sections: ['a', 'b'] })
    const reports = await press()
    expect(reports[1]!.ok).toBe(false)
    expect(h.files('exports', 'todo')).toEqual(['a.txt', 'note.txt'])
    expect(h.text('exports', 'todo', 'a.txt')).toBe('also mine')
  })

  test('Replace it writes over that file alone, with what the saved export makes', async () => {
    await press()
    const [offer] = (await view()).offers
    expect(await h.saved.replace(h.project, 'S1', offer!.name, offer!.seen)).toMatchObject({ ok: true })
    await h.settle()
    expect(h.text('exports', 'todo', 'note.txt')).toBe('one')
    expect(await view()).toMatchObject({ problem: null, offers: [] })
  })

  test('of two, Replace it on one leaves the other, and the run is refused for it until it is chosen too', async () => {
    rmSync(h.path('exports'), { recursive: true })
    rmSync(h.path('.molda', 'exports.json'))
    h.store.keepOnly(null)
    await h.store.open(h.project)
    h.build('todo', 'two', { sections: ['a', 'b'] })
    await sheets()
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'my a')
    writeFileSync(h.path('exports', 'todo', 'b.txt'), 'my b')
    const [refused] = await press()
    expect(refused!.words).toMatch(/^exports\/todo\/a\.txt and exports\/todo\/b\.txt were not written by MOLDA/)
    const offers = (await view()).offers
    expect(await h.saved.replace(h.project, 'S1', 'a.txt', offers[0]!.seen)).toMatchObject({ ok: false })
    expect(h.text('exports', 'todo', 'a.txt')).toBe('my a')
    expect((await view()).offers.map((one) => one.name)).toEqual(['b.txt'])
    expect(await h.saved.replace(h.project, 'S1', 'b.txt', offers[1]!.seen)).toMatchObject({ ok: true })
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'b.txt')]).toEqual(['a: two', 'b: two'])
  })

  /** A saved export of two files, both of the person's where its own go, after a run that was refused for them. */
  async function twoInTheWay() {
    h.build('todo', 'two', { sections: ['a', 'b'] })
    await sheets()
    rmSync(h.path('exports'), { recursive: true })
    mkdirSync(h.path('exports', 'todo'), { recursive: true })
    writeFileSync(h.path('exports', 'todo', 'a.txt'), 'my a')
    writeFileSync(h.path('exports', 'todo', 'b.txt'), 'my b')
    const reports = await press()
    return { report: reports.find((one) => one.saved === 'S2')!, offers: (await view('S2')).offers.map(({ name, seen }) => ({ name, seen })) }
  }

  test('many in the way are named whole for the agent, and counted once for the window', async () => {
    const { report } = await twoInTheWay()
    expect(report.words).toMatch(/^exports\/todo\/a\.txt and exports\/todo\/b\.txt were not written/)
    expect(report.brief).toBe('2 files in exports/todo/ were not written by MOLDA, or were changed since, so nothing was exported. MOLDA leaves them alone unless you choose Replace it, Replace all or Remove it on the Export page.')
  })

  test('Replace all writes over every file named, with one run', async () => {
    const { offers } = await twoInTheWay()
    h.made.length = 0
    expect(await h.saved.replaceAll(h.project, 'S2', offers)).toMatchObject({ ok: true })
    await h.settle()
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'b.txt')]).toEqual(['a: two', 'b: two'])
    expect((await view('S2')).offers).toEqual([])
  })

  test('Replace all touches nothing when one of the files changed since it was listed, or was not offered', async () => {
    const { offers } = await twoInTheWay()
    writeFileSync(h.path('exports', 'todo', 'b.txt'), 'my b, later')
    await expect(h.saved.replaceAll(h.project, 'S2', offers)).rejects.toThrow('exports/todo/b.txt has changed since it was offered')
    await expect(h.saved.replaceAll(h.project, 'S2', [offers[0]!, { name: 'other.txt', seen: offers[0]!.seen }])).rejects.toThrow('is not offered')
    await expect(h.saved.replaceAll(h.project, 'S2', [])).rejects.toThrow('No file was named')
    // Nothing was allowed by the refused calls: the next run is refused for both.
    await press()
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'b.txt')]).toEqual(['my a', 'my b, later'])
    expect((await view('S2')).offers.map((one) => one.name)).toEqual(['a.txt', 'b.txt'])
  })

  test('Replace all of a list that leaves a file out writes nothing: that one is still in the way', async () => {
    const { offers } = await twoInTheWay()
    expect(await h.saved.replaceAll(h.project, 'S2', [offers[0]!])).toMatchObject({ ok: false })
    expect([h.text('exports', 'todo', 'a.txt'), h.text('exports', 'todo', 'b.txt')]).toEqual(['my a', 'my b'])
  })

  test('how each stands is told to the table: the files in the way that are still there', async () => {
    await twoInTheWay()
    expect((await h.saved.stands(h.project, 'todo')).map(({ id, inTheWay, lastBuild, written }) => ({ id, inTheWay, lastBuild, written }))).toEqual([
      { id: 'S1', inTheWay: 0, lastBuild: 2, written: true },
      { id: 'S2', inTheWay: 2, lastBuild: 0, written: false }
    ])
    rmSync(h.path('exports', 'todo', 'a.txt'))
    expect((await h.saved.stands(h.project, 'todo'))[1]).toMatchObject({ inTheWay: 1 })
  })

  test('Remove it deletes that file alone, and the next export writes there', async () => {
    writeFileSync(h.path('exports', 'todo', 'other.txt'), 'other')
    await press()
    const [offer] = (await view()).offers
    await h.saved.removeFile(h.project, 'S1', offer!.name, offer!.seen)
    expect(h.files('exports', 'todo')).toEqual(['other.txt'])
    expect(await view()).toMatchObject({ problem: null, offers: [] })
    await press()
    expect(h.files('exports', 'todo')).toEqual(['note.txt', 'other.txt'])
  })

  test('neither acts on a file that has changed since it was offered, nor on one that was not offered', async () => {
    await press()
    const [offer] = (await view()).offers
    writeFileSync(h.path('exports', 'todo', 'note.txt'), 'mine, later')
    await expect(h.saved.removeFile(h.project, 'S1', offer!.name, offer!.seen)).rejects.toThrow('exports/todo/note.txt has changed since it was offered')
    await expect(h.saved.replace(h.project, 'S1', offer!.name, offer!.seen)).rejects.toThrow('has changed since')
    expect(h.text('exports', 'todo', 'note.txt')).toBe('mine, later')
    writeFileSync(h.path('exports', 'todo', 'other.txt'), 'other')
    const seen = createHash('sha256').update('other').digest('hex')
    await expect(h.saved.removeFile(h.project, 'S1', 'other.txt', seen)).rejects.toThrow('is not offered')
    await expect(h.saved.removeFile(h.project, 'S1', '../../molda.json', seen)).rejects.toThrow('is not offered')
    expect(h.files('exports', 'todo')).toEqual(['note.txt', 'other.txt'])
  })
})
