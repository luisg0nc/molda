import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildRecord } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { holdOut, makeOut, NEWEST_FOLDERS_KEPT } from './outs'
import { BuildRecords, MOST_RECORDS, recordOf } from './records'

let temp: string
let dir: string
let logged: string[]
/** The records of the test. */
let made: BuildRecords[]

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda-records-')))
  dir = join(temp, 'lamp')
  mkdirSync(dir)
  logged = []
  made = []
})
afterEach(async () => {
  // `add` writes behind: the folder is not taken from under a write.
  await Promise.all(made.map((one) => one.writing()))
  rmSync(temp, { recursive: true, force: true })
})

const open = (): BuildRecords => {
  const one = new BuildRecords(dir, (line) => logged.push(line))
  made.push(one)
  return one
}
const file = (item = 'todo'): string => join(dir, '.molda', 'builds', `${item}.jsonl`)
const numbersOnDisk = (): number[] => readFileSync(file(), 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as BuildRecord).number)
const record = (number: number, status: BuildRecord['status'] = 'ok', item = 'todo'): BuildRecord => ({
  item, number, status, startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:00:03.000Z', verdict: `made ${number}`, problems: [], sources: { 'note.md': 'ab' },
  kept: false, counts: { error: 0, warning: 0, info: 0 }
})

describe('BuildRecords', () => {
  test('a skipped entry says shared after a read, and one of a line from before it did is a source', async () => {
    const records = open()
    const skipped = [{ path: 'common/a.py', why: 'too large' }, { path: 'common/a.py', why: 'too large', shared: true as const }]
    records.add({ ...record(1), skipped })
    await records.writing()
    expect(open().newest('todo')!.skipped).toStrictEqual(skipped)
    writeFileSync(file(), `${JSON.stringify({ ...record(1), skipped: [{ path: 'common/a.py', why: 'too large' }] })}\n`)
    expect(open().newest('todo')!.skipped![0]).not.toHaveProperty('shared')
  })

  test("alternates are read back, and dropped from a line whose list breaks their rules", async () => {
    const records = open()
    const alternates = [{ name: 'flat', label: 'Flat', content: { glb: '/out/flat.glb', version: '1' } }]
    records.add({ ...record(1), alternates })
    await records.writing()
    expect(open().newest('todo')!.alternates).toStrictEqual(alternates)

    for (const wrong of ['flat', [{ name: 'Flat' }], [alternates[0], alternates[0]], []]) {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), alternates: wrong })}\n`)
      expect(open().newest('todo')).not.toHaveProperty('alternates')
    }
  })

  test('starts empty, counts from 1, and writes a line for each build', async () => {
    const records = open()
    expect([records.next('todo'), records.newest('todo'), records.newestOk('todo'), records.latest('todo', 5)]).toEqual([1, undefined, undefined, []])
    expect(existsSync(join(dir, '.molda'))).toBe(false)
    records.add(record(1))
    records.add(record(2, 'failed'))
    // Known at once, before anything is on disk: whoever starts the next build is told its number.
    expect(records.next('todo')).toBe(3)
    expect(records.writing()).not.toBeNull()
    await records.writing()
    expect(records.writing()).toBeNull()
    expect(numbersOnDisk()).toEqual([1, 2])
    expect(readFileSync(file(), 'utf8').endsWith('\n')).toBe(true)
    expect(readdirSync(join(dir, '.molda', 'builds'))).toEqual(['todo.jsonl'])
  })

  test('what changed is read back, and dropped from a line that does not say it as a record does', async () => {
    const records = open()
    records.add({ ...record(1), changed: ['note.md', 'sub/other.md'], changedMore: 3 })
    await records.writing()
    expect(open().newest('todo')).toMatchObject({ changed: ['note.md', 'sub/other.md'], changedMore: 3 })

    const bad = [
      { changed: 'note.md', changedMore: 1 },
      { changed: [1] },
      { changed: Array.from({ length: 51 }, (_, i) => `${i}.md`) },
      { changedMore: 4 }
    ]
    for (const wrong of bad) {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), ...wrong })}\n`)
      const read = open().newest('todo')!
      expect(read).not.toHaveProperty('changed')
      expect(read).not.toHaveProperty('changedMore')
    }
  })

  test('the shared files and what changed of them are read back, and dropped from a line that does not say them as a record does', async () => {
    const records = open()
    const hash = 'a'.repeat(64)
    records.add({ ...record(1), shared: { 'common/p1s.py': hash }, changed: [], changedShared: ['common/p1s.py'], changedMore: 2 })
    await records.writing()
    expect(open().newest('todo')).toMatchObject({ shared: { 'common/p1s.py': hash }, changed: [], changedShared: ['common/p1s.py'], changedMore: 2 })

    for (const wrong of [{ shared: 'x' }, { shared: [hash] }, { shared: { 'common/p1s.py': 4 } }, { shared: {}, changedShared: [1] }, { changedShared: Array.from({ length: 51 }, (_, i) => `${i}.py`) }]) {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), ...wrong })}\n`)
      const read = open().newest('todo')!
      expect(read).not.toHaveProperty('shared')
      expect(read).not.toHaveProperty('changedShared')
    }
  })

  test("the toolkit's version is on a record's line, read back with it, and no field of the record", async () => {
    const records = open()
    records.add(record(1), undefined, '1.2.0-rc.1+b7')
    records.add(record(2))
    expect(records.versionOf('todo', 1)).toBe('1.2.0-rc.1+b7')
    await records.writing()
    expect(JSON.parse(readFileSync(file(), 'utf8').split('\n')[0]!)).toMatchObject({ number: 1, version: '1.2.0-rc.1+b7' })

    const again = open()
    expect([again.versionOf('todo', 1), again.versionOf('todo', 2), again.versionOf('todo', 3)]).toEqual(['1.2.0-rc.1+b7', undefined, undefined])
    for (const one of again.latest('todo', 2)) expect(one).not.toHaveProperty('version')
    expect(again.newestOk('todo')).not.toHaveProperty('version')
    // A line is not lost by being written again.
    again.add(record(3), undefined, '2.0.0')
    await again.writing()
    expect(open().versionOf('todo', 1)).toBe('1.2.0-rc.1+b7')

    // The file is the project's, and the window shows what this says.
    for (const wrong of [3, '', null, 'two words', 'a\nb', '1'.repeat(65)]) {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), version: wrong })}\n`)
      expect(open().versionOf('todo', 1)).toBeUndefined()
      expect(open().newest('todo')).not.toHaveProperty('version')
    }
  })

  test("where the build's engine ran is on its line too, read back with it, and no field of the record", async () => {
    const records = open()
    records.add(record(1), undefined, '1.0.0', 'container:0123456789ab')
    records.add(record(2), undefined, '1.0.0', 'native')
    records.add(record(3))
    expect(records.whereOf('todo', 1)).toBe('container:0123456789ab')
    await records.writing()
    expect(JSON.parse(readFileSync(file(), 'utf8').split('\n')[0]!)).toMatchObject({ number: 1, version: '1.0.0', where: 'container:0123456789ab' })
    const again = open()
    expect([1, 2, 3].map((n) => again.whereOf('todo', n))).toEqual(['container:0123456789ab', 'native', undefined])
    for (const one of again.latest('todo', 3)) expect(one).not.toHaveProperty('where')

    for (const wrong of [3, '', 'elsewhere', 'container:', 'container:0123456789AB', 'container:0123456789abc']) {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), where: wrong })}\n`)
      expect(open().whereOf('todo', 1)).toBeUndefined()
      expect(open().newest('todo')).not.toHaveProperty('where')
    }
  })

  test('a cause is read back, one of a `by` this host does not know too, and held to its shape', async () => {
    const records = open()
    records.add({ ...record(1), cause: { by: 'person', turn: { prompt: 'a1b2c3-u4' }, note: 'wall set to 2' } })
    await records.writing()
    expect(open().newest('todo')!.cause).toEqual({ by: 'person', turn: { prompt: 'a1b2c3-u4' }, note: 'wall set to 2' })

    const read = (cause: unknown): BuildRecord => {
      writeFileSync(file(), `${JSON.stringify({ ...record(1), cause })}\n`)
      return open().newest('todo')!
    }
    expect(read({ by: 'later', more: 1 }).cause).toEqual({ by: 'later' })
    // What is not a prompt's id or a note as the host writes them is left out, and the rest stays.
    expect(read({ by: 'agent', turn: { prompt: 7 }, note: 'two\nlines' }).cause).toEqual({ by: 'agent', note: 'two lines' })
    expect(read({ by: 'agent', turn: { prompt: 'u1', text: 'words' }, note: 'x'.repeat(300) }).cause).toEqual({ by: 'agent', turn: { prompt: 'u1' }, note: 'x'.repeat(200) })
    for (const wrong of ['person', null, { by: '' }, { by: 3 }, { note: 'x' }, { by: 'x'.repeat(41) }]) expect(read(wrong)).not.toHaveProperty('cause')
  })

  test('latest is newest first, at most as many as asked, one by default, and copies', () => {
    const records = open()
    for (let n = 1; n <= 3; n++) records.add(record(n))
    expect(records.latest('todo').map((r) => r.number)).toEqual([3])
    expect(records.latest('todo', 2).map((r) => r.number)).toEqual([3, 2])
    expect(records.latest('todo', 0)).toEqual([])
    records.latest('todo')[0].sources['x'] = 'changed'
    records.newest('todo')!.number = 99
    expect(records.latest('todo')[0]).toEqual(record(3))
  })

  test('each item has its own file and numbers', async () => {
    const records = open()
    records.add(record(1, 'ok', 'todo'))
    records.add(record(1, 'ok', 'other'))
    await records.writing()
    expect(readdirSync(join(dir, '.molda', 'builds')).sort()).toEqual(['other.jsonl', 'todo.jsonl'])
    expect(records.next('third')).toBe(1)
  })

  test('a line written before records had counts and a folder is read with its problems counted, and no folder', () => {
    const { kept: _kept, counts: _counts, ...old } = record(1, 'failed')
    const problems = [{ message: 'a' }, { message: 'b', severity: 'warning' }, { message: 'c', severity: 'info' }, { message: 'd', severity: 'dire' }, null]
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    writeFileSync(file(), `${JSON.stringify({ ...old, problems })}\n`)
    expect(open().newest('todo')).toMatchObject({ number: 1, kept: false, counts: { error: 3, warning: 1, info: 1 } })
  })

  test.each<[unknown, Record<string, number> | undefined]>([
    [{ a: 3, b: 1 }, { a: 3, b: 1 }],
    [undefined, undefined],
    [{}, undefined],
    [{ a: 0 }, undefined],
    [{ a: '3' }, undefined],
    [[3], undefined],
    ['a', undefined]
  ])('what a line says its build read, %j, is read as %j', (written, read) => {
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    writeFileSync(file(), `${JSON.stringify({ ...record(1), reads: written })}\n`)
    expect(open().newest('todo')!.reads).toEqual(read)
  })

  test('a folder a running build was handed is not pruned until it is let go, however old', async () => {
    const records = open()
    const outs = new Map<number, string>()
    const add = (number: number): void => {
      outs.set(number, makeOut(dir, 'kit', 'todo', number))
      records.add(record(number), 'kit')
    }
    add(1)
    const once = holdOut(outs.get(1)!)
    const twice = holdOut(outs.get(1)!)
    for (let n = 2; n <= 8; n++) add(n)
    records.prune('todo')
    await records.writing()
    expect([...outs].filter(([, out]) => existsSync(out)).map(([n]) => n)).toEqual([1, 4, 5, 6, 7, 8])
    once()
    // Let go twice by the same holder is once.
    once()
    records.prune('todo')
    expect(existsSync(outs.get(1)!)).toBe(true)
    twice()
    records.prune('todo')
    await records.writing()
    expect(existsSync(outs.get(1)!)).toBe(false)
  })

  test('a held folder of a record that has left the list goes once it is let go', async () => {
    const records = open()
    const out = makeOut(dir, 'kit', 'todo', 1)
    records.add(record(1), 'kit')
    const letGo = holdOut(out)
    for (let n = 2; n <= MOST_RECORDS + 1; n++) records.add(record(n))
    records.prune('todo')
    expect(existsSync(out)).toBe(true)
    letGo()
    records.prune('todo')
    await records.writing()
    expect(existsSync(out)).toBe(false)
  })

  test('another reader of the folder goes on from the file', async () => {
    const first = open()
    first.add({ ...record(1), scene: { glb: 'a.glb', refs: 'a.json', version: '1' } })
    await first.writing()
    const second = open()
    expect(second.next('todo')).toBe(2)
    expect(second.newestOk('todo')).toEqual({ ...record(1), scene: { glb: 'a.glb', refs: 'a.json', version: '1' } })
  })

  test('lines that are no record of the item are passed over', () => {
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    const lines = [JSON.stringify(record(4)), 'not json', '{"number": 9}', JSON.stringify(record(7, 'ok', 'other')), JSON.stringify({ ...record(8), status: 'cancelled' }), '']
    writeFileSync(file(), lines.join('\n'))
    expect(open().latest('todo', 10).map((r) => r.number)).toEqual([4])
  })

  test(`keeps the newest ${MOST_RECORDS}`, async () => {
    expect(MOST_RECORDS).toBe(500)
    const records = open()
    for (let n = 1; n <= 503; n++) records.add(record(n))
    await records.writing()
    const kept = numbersOnDisk()
    expect([kept.length, kept[0], kept.at(-1)]).toEqual([500, 4, 503])
    expect(records.latest('todo', 1000)).toHaveLength(500)
  })

  test('the newest ok record is kept beside them when it is older, until a newer one is ok', async () => {
    const records = open()
    records.add(record(1))
    records.add(record(2))
    for (let n = 3; n <= 600; n++) records.add(record(n, 'failed'))
    await records.writing()
    expect(numbersOnDisk()).toHaveLength(501)
    expect(numbersOnDisk().slice(0, 2)).toEqual([2, 101])
    expect(open().newestOk('todo')!.number).toBe(2)
    records.add(record(601))
    await records.writing()
    expect([numbersOnDisk().length, numbersOnDisk()[0]]).toEqual([500, 102])
  })

  test('a link in place of the folder of builds is neither read nor written through', async () => {
    const elsewhere = join(temp, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'todo.jsonl'), `${JSON.stringify(record(8))}\n`)
    mkdirSync(join(dir, '.molda'))
    symlinkSync(elsewhere, join(dir, '.molda', 'builds'))
    const records = open()
    expect(records.latest('todo')).toEqual([])
    records.add(record(1))
    await records.writing()
    expect(readFileSync(join(elsewhere, 'todo.jsonl'), 'utf8')).toBe(`${JSON.stringify(record(8))}\n`)
    expect(logged.join('\n')).toContain('todo')
    // The run goes on, with what it knows.
    expect(records.next('todo')).toBe(2)
  })

  test('a file that cannot be read is left as it is', async () => {
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    writeFileSync(join(temp, 'real.jsonl'), 'kept')
    symlinkSync(join(temp, 'real.jsonl'), file())
    const records = open()
    records.add(record(1))
    await records.writing()
    expect(readFileSync(file(), 'utf8')).toBe('kept')
    expect(logged).toHaveLength(1)
  })

  test('a project folder that is gone stays gone', async () => {
    const records = open()
    rmSync(dir, { recursive: true })
    records.add(record(1))
    await records.writing()
    expect(existsSync(dir)).toBe(false)
    expect(logged.join('\n')).toContain('todo')
  })

  test('an id that is no item id has no records and no file', () => {
    expect(() => open().latest('../x')).toThrow('"../x" is not an item id')
  })
})

describe("a build's folder", () => {
  const folderOf = (number: number, item = 'todo'): string => join(dir, '.molda', 'kit', 'builds', item, String(number))
  const folders = (item = 'todo'): number[] => readdirSync(join(dir, '.molda', 'kit', 'builds', item)).map(Number).sort((a, b) => a - b)

  /** As a build does: its folder is made, then it is recorded with it, and with nothing to carry the older ones go. */
  function built(records: BuildRecords, number: number, status: BuildRecord['status'] = 'ok'): void {
    writeFileSync(join(makeOut(dir, 'kit', 'todo', number), 'made'), String(number))
    records.add(record(number, status), 'kit')
    records.prune('todo')
  }

  test('is <project>/.molda/<toolkit>/builds/<item>/<number>, made empty whatever was left there', () => {
    mkdirSync(folderOf(1), { recursive: true })
    writeFileSync(join(folderOf(1), 'left'), 'by a build that was never recorded')
    expect(makeOut(dir, 'kit', 'todo', 1)).toBe(folderOf(1))
    expect(readdirSync(folderOf(1))).toEqual([])
  })

  test('is never made through a link, nor in a project folder that is gone', () => {
    const elsewhere = join(temp, 'elsewhere')
    mkdirSync(elsewhere)
    mkdirSync(join(dir, '.molda'))
    symlinkSync(elsewhere, join(dir, '.molda', 'kit'))
    expect(() => makeOut(dir, 'kit', 'todo', 1)).toThrow('is a link')
    expect(readdirSync(elsewhere)).toEqual([])
    rmSync(dir, { recursive: true })
    expect(() => makeOut(dir, 'kit', 'todo', 1)).toThrow()
    expect(existsSync(dir)).toBe(false)
  })

  test('a link in the place of the folder is taken away, never emptied through', () => {
    const elsewhere = join(temp, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'precious'), 'x')
    mkdirSync(join(dir, '.molda', 'kit', 'builds', 'todo'), { recursive: true })
    symlinkSync(elsewhere, folderOf(1))
    makeOut(dir, 'kit', 'todo', 1)
    expect(readdirSync(folderOf(1))).toEqual([])
    expect(readdirSync(elsewhere)).toEqual(['precious'])
  })

  test('a record says whether its folder is there, asked when it is read', () => {
    const records = open()
    built(records, 1)
    expect([records.newest('todo')!.kept, records.newestOk('todo')!.kept, records.latest('todo')[0].kept]).toEqual([true, true, true])
    expect(records.out('todo', 1)).toBe(folderOf(1))
    rmSync(folderOf(1), { recursive: true })
    expect([records.newest('todo')!.kept, records.newestOk('todo')!.kept, records.latest('todo')[0].kept]).toEqual([false, false, false])
    expect(records.out('todo', 1)).toBeNull()
    expect(records.out('todo', 9)).toBeNull()
  })

  test('a link or a file in the place of the folder is not the folder, nor is one behind a link', () => {
    const records = open()
    built(records, 1)
    built(records, 2)
    const elsewhere = join(temp, 'elsewhere')
    mkdirSync(elsewhere)
    rmSync(folderOf(1), { recursive: true })
    symlinkSync(elsewhere, folderOf(1))
    expect(records.latest('todo', 5).map((one) => one.kept)).toEqual([true, false])
    renameSync(join(dir, '.molda', 'kit'), join(temp, 'kit'))
    symlinkSync(join(temp, 'kit'), join(dir, '.molda', 'kit'))
    expect(records.latest('todo', 5).map((one) => one.kept)).toEqual([false, false])
  })

  test('a record added with no folder has none, whatever stands at its number', () => {
    const records = open()
    makeOut(dir, 'kit', 'todo', 1)
    records.add({ ...record(1), kept: true })
    expect([records.newest('todo')!.kept, records.out('todo', 1)]).toEqual([false, null])
  })

  test('is found again by another reader of the file, and the record says no more than the contract names', async () => {
    const first = open()
    built(first, 1)
    await first.writing()
    expect(open().newest('todo')).toEqual({ ...record(1), kept: true })
    expect(open().out('todo', 1)).toBe(folderOf(1))
  })

  test('a file that names a toolkit that is no folder name is given no folder, and nothing is deleted for it', async () => {
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    mkdirSync(join(temp, 'victim', 'builds', 'todo', '1'), { recursive: true })
    writeFileSync(file(), `${JSON.stringify({ ...record(1, 'failed'), folder: '../../victim' })}\n`)
    const records = open()
    expect(records.newest('todo')!.kept).toBe(false)
    for (let n = 2; n <= 8; n++) built(records, n, 'failed')
    await records.writing()
    expect(existsSync(join(temp, 'victim', 'builds', 'todo', '1'))).toBe(true)
  })

  test(`those past the newest ${NEWEST_FOLDERS_KEPT} records go after each record`, async () => {
    expect(NEWEST_FOLDERS_KEPT).toBe(5)
    const records = open()
    for (let n = 1; n <= 5; n++) built(records, n)
    expect(folders()).toEqual([1, 2, 3, 4, 5])
    built(records, 6)
    // Gone from its name at once; what was in it is deleted after, and `writing` waits for that.
    expect(records.latest('todo', 10).map((one) => one.kept)).toEqual([true, true, true, true, true, false])
    await records.writing()
    expect(folders()).toEqual([2, 3, 4, 5, 6])
    built(records, 7, 'failed')
    await records.writing()
    expect(folders()).toEqual([3, 4, 5, 6, 7])
  })

  test("the newest good build's is kept past many failures, and goes when a newer one is good", async () => {
    const records = open()
    built(records, 1)
    built(records, 2)
    for (let n = 3; n <= 20; n++) built(records, n, 'failed')
    await records.writing()
    expect(folders()).toEqual([2, 16, 17, 18, 19, 20])
    built(records, 21)
    await records.writing()
    expect(folders()).toEqual([17, 18, 19, 20, 21])
  })

  test(`of ${MOST_RECORDS} records ${NEWEST_FOLDERS_KEPT} folders are kept, and the good one beside them`, async () => {
    // A file that is full already, as earlier runs left it: made at once, since each record added is a write of it all
    // that waits for the disk. Build 1 was good and is the only one; as many as the file holds have failed since.
    const last = MOST_RECORDS + 6
    const full = [1, ...Array.from({ length: MOST_RECORDS }, (_, i) => last - MOST_RECORDS + 1 + i)]
    mkdirSync(join(dir, '.molda', 'builds'), { recursive: true })
    writeFileSync(file(), full.map((n) => `${JSON.stringify({ ...record(n, n === 1 ? 'ok' : 'failed'), folder: 'kit' })}\n`).join(''))
    for (const n of [1, ...full.slice(-NEWEST_FOLDERS_KEPT)]) makeOut(dir, 'kit', 'todo', n)
    const records = open()
    for (let n = last + 1; n <= last + 4; n++) built(records, n, 'failed')
    await records.writing()
    expect(records.latest('todo', 1000)).toHaveLength(MOST_RECORDS + 1)
    expect(folders()).toEqual([1, 506, 507, 508, 509, 510])
    // The good one leaves the records with the next good one, and its folder with it.
    built(records, last + 5)
    await records.writing()
    expect(records.latest('todo', 1000)).toHaveLength(MOST_RECORDS)
    expect(records.out('todo', 1)).toBeNull()
    expect(folders()).toEqual([507, 508, 509, 510, 511])
  })

  test('a folder that is not of a record is left, and so is what stands beside them', async () => {
    const records = open()
    for (let n = 1; n <= 6; n++) built(records, n)
    // The folder of a build that runs: no record tells of it yet.
    makeOut(dir, 'kit', 'todo', 7)
    mkdirSync(folderOf(99))
    built(records, 8)
    await records.writing()
    expect(folders()).toEqual([3, 4, 5, 6, 7, 8, 99])
  })

  test('one is discarded: gone from its name at once, and from the disk by the time the writes are done', async () => {
    const records = open()
    writeFileSync(join(makeOut(dir, 'kit', 'todo', 1), 'half'), 'x')
    records.discard('kit', 'todo', 1)
    expect(existsSync(folderOf(1))).toBe(false)
    await records.writing()
    expect(folders()).toEqual([])
    expect(records.writing()).toBeNull()
  })

  test('what a run that was killed left half deleted goes when the next folder is made', async () => {
    mkdirSync(join(dir, '.molda', 'kit', 'builds', 'todo', '.gone-abc', 'in'), { recursive: true })
    makeOut(dir, 'kit', 'todo', 1)
    await expect.poll(() => readdirSync(join(dir, '.molda', 'kit', 'builds', 'todo'))).toEqual(['1'])
  })
})

describe("a line's card", () => {
  const line = (card: unknown): string =>
    JSON.stringify({ item: 'a', number: 1, status: 'ok', startedAt: 't', endedAt: 't', verdict: 'v', problems: [], sources: {}, card })

  test('is kept when it is a path of a PNG or an SVG inside the folder', () => {
    expect(recordOf(line('pics/card.svg'), 'a')).toMatchObject({ card: 'pics/card.svg' })
    expect(recordOf(line('card.png'), 'a')).toMatchObject({ card: 'card.png' })
  })

  test.each([['/abs/card.svg'], ['../card.svg'], ['a//card.svg'], ['card.gif'], ['a\\card.svg'], [3], ['']])('is left off when it is %j', (card) => {
    expect(recordOf(line(card), 'a')).not.toHaveProperty('card')
  })
})
