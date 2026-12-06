import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Verdict } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { briefEntryOf, type Entry, MAX_BRIEF_BYTES, MAX_ENTRY_TEXT, MOST_ENTRIES, scopeWords } from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import { appendItems } from '../sessions/chatlog'
import { answerElsewhere, BriefStore, type NewEntry } from './store'

const AT = '2026-01-01T10:00:00.000Z'
const CHANGED_OUTSIDE = 'brief.json was changed outside MOLDA, so MOLDA did not write over it. It now shows the file as it is: make the change again.'

let root: string
let project: ProjectInfo
let scopes: { items: Set<string>; links: Set<string> }
let notices: Array<[string, string]>
/** The stores of the test. */
let made: BriefStore[]

beforeEach(async () => {
  // The name reads as entry ids do: what a notice says is held apart from the path it begins with.
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-brief-E6-E42-')))
  project = { id: 'p1', dir: join(root, 'lamp'), name: 'lamp' }
  await mkdir(project.dir)
  scopes = { items: new Set(['a', 'b']), links: new Set(['a-b']) }
  notices = []
  made = []
})
afterEach(async () => {
  // `takeNews` writes behind: the folder is not taken from under a write.
  await Promise.all(made.map((one) => one.writing()))
  await chmod(join(project.dir, '.molda'), 0o755).catch(() => {})
  await rm(root, { recursive: true, force: true })
})

const folder = (): string => join(project.dir, '.molda')
const file = (): string => join(folder(), 'brief.json')
const stateFile = (): string => join(folder(), 'brief-state.json')
const notify = { notify: (id: string, text: string) => void notices.push([id, text]) }

async function store(): Promise<BriefStore> {
  const one = new BriefStore({ project: (id) => (id === project.id ? project : undefined), scopes: () => scopes, notices: notify })
  made.push(one)
  await one.open(project)
  return one
}

const onProject = { on: 'project' } as const
const onA = { on: 'item', item: 'a' } as const
const onB = { on: 'item', item: 'b' } as const
const onLink = { on: 'link', link: 'a-b' } as const

const me = { by: 'person' } as const
const claude = { by: 'agent', turn: { prompt: 'u1', conversation: 'c1' } } as const

const decision = (text = 'Keep it small', over: Partial<NewEntry> = {}): NewEntry => ({ kind: 'decision', scope: onProject, text, ...over })
const ask = (text = 'Screws or a snap fit?', over: Partial<NewEntry> = {}): NewEntry => ({ kind: 'question', scope: onProject, text, options: ['Screws', 'Snap fit'], ...over })
const requirement = (over: Partial<NewEntry> = {}): NewEntry => ({
  kind: 'requirement',
  scope: onLink,
  text: 'The slot meets the tab',
  check: { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0.3 },
  ...over
})

const onFile = async (): Promise<{ format: number; next: number; seq: number; entries: Entry[] }> => JSON.parse(await readFile(file(), 'utf8'))
const stateOnFile = async (): Promise<{ verdicts: Record<string, Verdict>; told: Record<string, string>; untold: string[] }> => JSON.parse(await readFile(stateFile(), 'utf8'))
const put = async (name: string, text: string | Uint8Array): Promise<void> => {
  await mkdir(folder(), { recursive: true })
  await writeFile(join(folder(), name), text)
}
const held = (count: number): string =>
  JSON.stringify({ format: 1, next: count + 1, seq: count, entries: Array.from({ length: count }, (_, i) => ({ id: `E${i + 1}`, kind: 'decision', scope: onProject, text: 't', by: 'agent', at: AT, seq: i + 1 })) })
const passing: Verdict = { state: 'passing', words: 'Passing, 0.12 mm', value: 0.12, checkedAt: AT }
const wrote = (one: BriefStore): Promise<void> => one.writing() ?? Promise.resolve()
/** A prompt of the project, said at `at`. */
const prompted = (at: number): Promise<void> => appendItems(project.dir, 'c1', [{ kind: 'user', id: `u${at}`, text: 'go', at, state: 'sent', images: [] } as never])

describe('the brief of a project', () => {
  test('is empty at first, and nothing is written for looking', async () => {
    const brief = await store()
    expect(brief.list('p1')).toEqual([])
    expect(brief.state('p1')).toEqual({ kept: 0, refusal: null })
    await expect(readdir(project.dir)).resolves.toEqual([])
  })

  test('reads an entry written with at as madeAt, and writes madeAt', async () => {
    const old = { id: 'E1', kind: 'decision', scope: onProject, text: 'old', by: 'person', at: AT, seq: 1 }
    await put('brief.json', JSON.stringify({ format: 1, next: 2, seq: 1, entries: [old] }))
    const brief = await store()
    expect(brief.list('p1')[0]).toMatchObject({ madeAt: AT })
    expect(brief.list('p1')[0]).not.toHaveProperty('at')
    await brief.add('p1', decision('new'), me)
    const [first, second] = (await onFile()).entries
    expect(first).toMatchObject({ id: 'E1', madeAt: AT })
    expect(first).not.toHaveProperty('at')
    expect(second.madeAt).toEqual(expect.any(String))
  })

  test('an entry with both madeAt and at is read by madeAt, and one with neither is kept and not shown', async () => {
    const entry = { kind: 'decision', scope: onProject, text: 't', by: 'person', seq: 1 }
    await put('brief.json', JSON.stringify({ format: 1, next: 3, seq: 1, entries: [{ ...entry, id: 'E1', madeAt: AT, at: 'older' }, { ...entry, id: 'E2' }] }))
    const brief = await store()
    expect(brief.list('p1').map((e) => [e.id, e.madeAt])).toEqual([['E1', AT]])
    expect(brief.state('p1').kept).toBe(1)
  })

  test('numbers its entries E1, E2, and gives no number again', async () => {
    const brief = await store()
    const one = await brief.add('p1', decision('first'), me)
    const two = await brief.add('p1', decision('second'), claude)
    expect(one).toEqual({ id: 'E1', kind: 'decision', scope: onProject, text: 'first', by: 'person', madeAt: expect.any(String) })
    expect(two).toEqual({ id: 'E2', kind: 'decision', scope: onProject, text: 'second', by: 'agent', madeAt: expect.any(String), turn: claude.turn })
    await brief.remove('p1', 'E2', me)
    expect((await brief.add('p1', decision('third'), me)).id).toBe('E3')
    await brief.remove('p1', 'E3', me)
    expect((await (await store()).add('p1', decision('fourth'), me)).id).toBe('E4')
    expect((await onFile()).entries.map((e) => e.id)).toEqual(['E1', 'E4'])
  })

  test('two added at once have two ids, and both are on file', async () => {
    const brief = await store()
    const both = await Promise.all([brief.add('p1', decision('x'), me), brief.add('p1', decision('y'), me)])
    expect(both.map((e) => e.id)).toEqual(['E1', 'E2'])
    expect((await onFile()).entries.map((e) => e.text)).toEqual(['x', 'y'])
  })

  test('is listed by scope, kind and what is open, as copies', async () => {
    const brief = await store()
    await brief.add('p1', decision('x', { scope: onA }), me)
    await brief.add('p1', ask(), claude)
    await brief.add('p1', ask('Again?', { scope: onA }), claude)
    await brief.drop('p1', 'E3', claude)
    const ids = (filter?: Parameters<BriefStore['list']>[1]): string[] => brief.list('p1', filter).map((e) => e.id)
    expect(ids({ scope: onA })).toEqual(['E1', 'E3'])
    expect(ids({ scope: onProject })).toEqual(['E2'])
    expect(ids({ kind: 'question' })).toEqual(['E2', 'E3'])
    expect(ids({ open: true })).toEqual(['E2'])
    expect(ids({ open: false })).toEqual(['E1', 'E3'])
    expect(brief.list('other')).toEqual([])
    brief.list('p1')[0].text = 'changed'
    expect(brief.list('p1')[0].text).toBe('x')
    expect(brief.list('p1')[0]).not.toHaveProperty('seq')
  })

  test(`holds at most ${MOST_ENTRIES} entries`, async () => {
    await put('brief.json', held(MOST_ENTRIES - 1))
    const brief = await store()
    await brief.add('p1', decision(), me)
    await expect(brief.add('p1', decision(), me)).rejects.toThrow("A project's brief holds at most 2000 entries, and this one has that many. Remove one to make room.")
    expect(brief.list('p1')).toHaveLength(MOST_ENTRIES)
  })

  test('is never written larger than it is read', async () => {
    const brief = await store()
    await brief.add('p1', requirement({ scope: onA, check: { test: 'toolkit', toolkit: 'some', check: 'fits', params: { long: 'x' } } }), me)
    const huge = { test: 'toolkit' as const, toolkit: 'some', check: 'fits', params: { long: 'x'.repeat(MAX_BRIEF_BYTES) } }
    await expect(brief.edit('p1', 'E1', { check: huge }, me)).rejects.toThrow('would be over 16 MB')
    expect(brief.list('p1')[0].check).toMatchObject({ params: { long: 'x' } })
  })

  test('refuses in words what cannot be an entry', async () => {
    const brief = await store()
    const refused = (entry: Partial<Record<keyof NewEntry, unknown>>, who: typeof me | typeof claude = claude): Promise<string> =>
      brief.add('p1', { ...decision(), ...entry } as NewEntry, who).then(
        () => 'added',
        (e: Error) => e.message
      )
    expect(await refused({ kind: 'sketch' })).toBe('"sketch" is not a kind of entry.')
    expect(await refused({ kind: 'words' })).toBe('Claude does not write "Your words": those are the person\'s.')
    expect(await refused({ kind: 'question', options: ['a', 'b'] }, me)).toBe('A question is Claude\'s to ask: the person writes none.')
    expect(await refused({ text: '  ' })).toBe('An entry has a text.')
    expect(await refused({ text: 'x'.repeat(MAX_ENTRY_TEXT + 1) })).toBe("An entry's text is at most 2000 characters, and this one has 2001.")
    expect(await refused({ scope: { on: 'item', item: 'gone' } })).toBe('There is no item "gone" in this project.')
    expect(await refused({ scope: { on: 'link', link: 'gone' } })).toBe('There is no link "gone" in this project.')
    expect(await refused({ scope: { on: 'shelf' } })).toBe('An entry is on the project, on an item or on a link.')
    const OPTIONS = 'A question needs 2 to 6 options, each 1 to 80 characters.'
    for (const options of [undefined, ['one'], ['1', '2', '3', '4', '5', '6', '7'], ['a', ''], ['a', 'x'.repeat(81)], ['a', 7]]) {
      expect(await refused({ kind: 'question', options })).toBe(OPTIONS)
    }
    expect(await refused({ options: ['a', 'b'] })).toBe('Only a question has options.')
    expect(await refused({ kind: 'question', options: ['a', 'x'.repeat(80)], multi: true })).toBe('added')
    const check = { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0 }
    expect(await refused({ scope: onLink, check })).toBe('Only a requirement has a check.')
    expect(await refused({ kind: 'requirement', scope: onA, check })).toBe("A check between two refs goes on a link's requirement.")
    const own = { test: 'toolkit', toolkit: 'some', check: 'fits', params: {} }
    expect(await refused({ kind: 'requirement', scope: onLink, check: own })).toBe("A toolkit's check goes on an item's requirement.")
    expect(await refused({ kind: 'requirement', scope: onProject, check: own })).toBe("A toolkit's check goes on an item's requirement.")
    const BAD = "A link's check names two refs, one of each of two items, and mm of 0 or more. A toolkit's check names the toolkit, the check and its params."
    for (const wrong of [
      { ...check, test: 'parallel' },
      { ...check, a: 'not a ref' },
      { ...check, b: 'a/other' },
      { ...check, mm: -1 },
      { ...check, mm: Number.NaN }
    ]) {
      expect(await refused({ kind: 'requirement', scope: onLink, check: wrong })).toBe(BAD)
    }
    expect(await refused({ kind: 'requirement', scope: onA, check: { ...own, params: [1] } })).toBe(BAD)
    expect(await refused({ kind: 'requirement', scope: onA, check: { ...own, params: { n: 1n } } })).toBe(BAD)
    expect(await refused({ kind: 'requirement', scope: onA, check: own })).toBe('added')
    const reference = { file: 'brief/files/0123456789abcdef-x.png', name: 'x.png', type: 'image', bytes: 4 }
    expect(await refused({ reference }, me)).toBe('Only a reference has a file.')
    expect(await refused({ kind: 'reference', reference })).toBe('A reference with a file is the person\'s: they drop it into the window.')
    expect(await refused({ kind: 'reference', reference: { ...reference, file: 'brief/files/../../x' } }, me)).toBe("A reference's file is one in .molda/brief/files/.")
    expect(await refused({ kind: 'reference', reference }, me)).toBe('added')
    expect(await refused({ kind: 'reference' })).toBe('added')
    expect(brief.list('p1')).toHaveLength(4)
  })

  test('takes nothing of an entry from what it was not asked for', async () => {
    const brief = await store()
    const sly = { ...decision(), id: 'E99', by: 'person', at: AT, turn: { prompt: 'no' }, verdict: passing } as unknown as NewEntry
    const made = await brief.add('p1', sly, claude)
    expect(made).toEqual({ id: 'E1', kind: 'decision', scope: onProject, text: 'Keep it small', by: 'agent', madeAt: expect.any(String), turn: claude.turn })
    expect(made.madeAt).not.toBe(AT)
  })

  test('of a project that is not open takes no change', async () => {
    const brief = await store()
    await expect(brief.add('p2', decision(), me)).rejects.toThrow('That project is not open.')
    brief.keepOnly(null)
    await expect(brief.add('p1', decision(), me)).rejects.toThrow('That project is not open.')
    expect(brief.list('p1')).toEqual([])
  })

  // Review Focus 1.
  test('keeps and lists the entries of an item that has gone', async () => {
    const brief = await store()
    await brief.add('p1', decision('on b', { scope: onB }), me)
    scopes.items.delete('b')
    const again = await store()
    expect(again.list('p1').map((e) => e.text)).toEqual(['on b'])
    expect(scopeWords(again.list('p1')[0].scope, [], scopes.items)).toBe('b (gone)')
    await again.edit('p1', 'E1', { text: 'still on b' }, me)
    expect((await onFile()).entries[0].scope).toEqual(onB)
  })
})

describe('changing an entry', () => {
  test('is for whoever may', async () => {
    const brief = await store()
    await brief.add('p1', decision('mine'), me)
    await brief.add('p1', decision('its'), claude)
    const THEIRS = "E1 is the person's: Claude never changes the person's entries. Add one of your own, or ask them."
    await expect(brief.edit('p1', 'E1', { text: 'x' }, claude)).rejects.toThrow(THEIRS)
    await expect(brief.remove('p1', 'E1', claude)).rejects.toThrow(THEIRS)
    await expect(brief.edit('p1', 'E2', { text: 'x' }, me)).rejects.toThrow("E2 is Claude's: make it yours first.")
    await expect(brief.adopt('p1', 'E1')).rejects.toThrow('E1 is yours already.')
    await expect(brief.edit('p1', 'E9', { text: 'x' }, me)).rejects.toThrow('There is no entry "E9".')
    await expect(brief.edit('p1', 'E1', { text: '' }, me)).rejects.toThrow('An entry has a text.')
    expect(brief.list('p1').map((e) => e.text)).toEqual(['mine', 'its'])
    await brief.remove('p1', 'E2', me)
    expect(brief.list('p1').map((e) => e.id)).toEqual(['E1'])
  })

  test("by Claude keeps its last 6 words and the prompt it was changed in", async () => {
    const brief = await store()
    await brief.add('p1', decision('v0'), claude)
    for (let i = 1; i <= 8; i++) await brief.edit('p1', 'E1', { text: `v${i}` }, { by: 'agent', turn: { prompt: `u${i + 1}` } })
    const [one] = brief.list('p1')
    expect(one.text).toBe('v8')
    expect(one.turn).toEqual({ prompt: 'u9' })
    expect(one.changedAt).toEqual(expect.any(String))
    expect(one.was!.map((w) => w.text)).toEqual(['v2', 'v3', 'v4', 'v5', 'v6', 'v7'])
    expect(one.was!.map((w) => w.turn)).toEqual([3, 4, 5, 6, 7, 8].map((n) => ({ prompt: `u${n}` })))
    expect((await onFile()).entries[0].was).toHaveLength(6)
  })

  test("by the person keeps no words before, and one that changes nothing writes nothing", async () => {
    const brief = await store()
    await brief.add('p1', decision('v0'), me)
    await brief.edit('p1', 'E1', { text: 'v1' }, me)
    expect(brief.list('p1')[0]).not.toHaveProperty('was')
    const before = (await stat(file())).mtimeMs
    await brief.edit('p1', 'E1', { text: 'v1' }, me)
    expect((await stat(file())).mtimeMs).toBe(before)
    expect((await onFile()).seq).toBe(2)
  })

  test('sets a check and takes it off, with its verdict', async () => {
    const brief = await store()
    await brief.add('p1', requirement(), claude)
    await brief.setVerdict('p1', 'E1', passing)
    await brief.edit('p1', 'E1', { text: 'The slot meets the tab well' }, claude)
    expect(brief.list('p1')[0].verdict).toEqual(passing)
    await brief.edit('p1', 'E1', { check: { test: 'clearance', a: 'a/slot', b: 'b/tab', mm: 2 } }, claude)
    expect(brief.list('p1')[0].verdict).toMatchObject({ state: 'unchecked', words: 'Not checked yet' })
    await brief.edit('p1', 'E1', { check: null }, claude)
    expect(brief.list('p1')[0]).not.toHaveProperty('check')
    expect(brief.list('p1')[0]).not.toHaveProperty('verdict')
    await expect(brief.edit('p1', 'E1', { check: { test: 'toolkit', toolkit: 'some', check: 'c', params: {} } }, claude)).rejects.toThrow("A toolkit's check goes on an item's requirement.")
  })

  test('"Make it yours" is refused for a question, which is written back as it was', async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    await wrote(brief)
    const before = await onFile()
    await expect(brief.adopt('p1', 'E1')).rejects.toThrow("E1 is a question, which stays Claude's: answer it, move it or remove it.")
    await wrote(brief)
    expect(await onFile()).toEqual(before)
    expect(brief.list('p1')[0]).toMatchObject({ by: 'agent' })
    expect(brief.list('p1')[0]).not.toHaveProperty('from')
  })

  test('"Make it yours" keeps who wrote it first', async () => {
    const brief = await store()
    const its = await brief.add('p1', decision('its'), claude)
    const taken = await brief.adopt('p1', 'E1')
    expect(taken).toMatchObject({ by: 'person', madeAt: its.madeAt, from: { by: 'agent', at: its.madeAt, turn: claude.turn } })
    expect(taken).not.toHaveProperty('turn')
    await expect(brief.edit('p1', 'E1', { text: 'x' }, claude)).rejects.toThrow('E1 was yours and the person made it theirs.')
    await brief.edit('p1', 'E1', { text: 'mine now' }, me)
    expect((await onFile()).entries[0]).toMatchObject({ by: 'person', text: 'mine now', from: { by: 'agent' } })
  })

  test("the person moves a question of Claude's, which stays Claude's with its words", async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    await brief.add('p1', decision('its'), claude)
    const moved = await brief.move('p1', 'E1', onA, me)
    expect(moved).toMatchObject({ scope: onA, by: 'agent', text: 'Screws or a snap fit?', turn: claude.turn })
    await expect(brief.move('p1', 'E2', onA, me)).rejects.toThrow('Only a question is moved to something else: E2 is not one.')
    await expect(brief.move('p1', 'E1', { on: 'item', item: 'gone' }, me)).rejects.toThrow('There is no item "gone" in this project.')
    expect((await onFile()).entries.map((e) => e.scope)).toEqual([onA, onProject])
  })

  test('takes the entries of a scope with a link that is removed', async () => {
    const brief = await store()
    await brief.add('p1', requirement(), me)
    await brief.add('p1', decision('x', { scope: onLink }), claude)
    await brief.add('p1', decision('y', { scope: onA }), claude)
    await brief.setVerdict('p1', 'E1', passing)
    expect(await brief.removeScope('p1', onLink)).toBe(2)
    expect(await brief.removeScope('p1', onLink)).toBe(0)
    expect(brief.list('p1').map((e) => e.id)).toEqual(['E3'])
    await wrote(brief)
    expect((await stateOnFile()).verdicts).toEqual({})
  })

  test("takes one author's entries of a scope alone, when asked for those", async () => {
    const brief = await store()
    await brief.add('p1', decision('mine', { scope: onLink }), me)
    await brief.add('p1', decision('its', { scope: onLink }), claude)
    await brief.add('p1', decision('taken', { scope: onLink }), claude)
    await brief.adopt('p1', 'E3')
    expect(await brief.removeScope('p1', onLink, 'agent')).toBe(1)
    expect(brief.list('p1').map((e) => e.text)).toEqual(['mine', 'taken'])
  })

  test('deletes a reference file with the last entry that names it', async () => {
    const brief = await store()
    const reference = { file: 'brief/files/0123456789abcdef-x.png', name: 'x.png', type: 'image' as const, bytes: 3 }
    await mkdir(join(folder(), 'brief', 'files'), { recursive: true })
    await writeFile(join(folder(), reference.file), 'png')
    await brief.add('p1', { kind: 'reference', scope: onProject, text: 'x', reference }, me)
    await brief.add('p1', { kind: 'reference', scope: onA, text: 'x again', reference }, me)
    await brief.remove('p1', 'E1', me)
    await expect(readFile(join(folder(), reference.file), 'utf8')).resolves.toBe('png')
    await brief.removeScope('p1', onA)
    await expect(readdir(join(folder(), 'brief', 'files'))).resolves.toEqual([])
  })

  // A pair as a project that came from a computer that tells capitals apart may hold. Its names stay as written.
  const pair = ['brief/files/0123456789abcdef-X.png', 'brief/files/0123456789abcdef-x.png'] as const
  const pairOnFile = async (second: object = {}): Promise<void> => {
    const entry = (n: number) => ({ id: `E${n}`, kind: 'reference', scope: onProject, text: 'x', by: 'person', at: AT, reference: { file: pair[n - 1], name: 'x.png', type: 'image', bytes: 3 }, seq: n })
    await put('brief.json', JSON.stringify({ format: 1, next: 3, seq: 2, entries: [entry(1), { ...entry(2), ...second }] }))
    await mkdir(join(folder(), 'brief', 'files'), { recursive: true })
    await writeFile(join(folder(), pair[0]), 'png')
  }

  test.each([
    ['an entry', {}],
    ['an entry it cannot read', { kind: 'sketch' }]
  ])('keeps a reference file that %s names in other capitals', async (_what, second) => {
    await pairOnFile(second)
    const brief = await store()
    await brief.remove('p1', 'E1', me)
    await expect(readFile(join(folder(), pair[0]), 'utf8')).resolves.toBe('png')
    await expect(readFile(join(folder(), 'brief.json'), 'utf8')).resolves.toContain(pair[1])
  })

  // On the macOS runner, whose disk takes the two names for one file. Where the disk tells them apart there is no such case.
  test('on a disk that takes the two names for one file, the file is there under the name that stays', async (ctx) => {
    await pairOnFile()
    if ((await stat(join(folder(), pair[1])).catch(() => null)) === null) ctx.skip('this file system tells capital letters apart')
    const brief = await store()
    await brief.remove('p1', 'E1', me)
    await expect(readFile(join(folder(), pair[1]), 'utf8')).resolves.toBe('png')
  })

  test('keeps a reference file that an entry it cannot read names', async () => {
    const name = 'brief/files/0123456789abcdef-x.png'
    const reference = { file: name, name: 'x.png', type: 'image', bytes: 3 }
    const mine = { id: 'E1', kind: 'reference', scope: onProject, text: 'x', by: 'person', at: AT, reference, seq: 1 }
    await put('brief.json', JSON.stringify({ format: 1, next: 3, seq: 2, entries: [mine, { id: 'E2', kind: 'sketch', reference }] }))
    await mkdir(join(folder(), 'brief', 'files'), { recursive: true })
    await writeFile(join(folder(), name), 'png')
    const brief = await store()
    await brief.remove('p1', 'E1', me)
    await expect(readFile(join(folder(), name), 'utf8')).resolves.toBe('png')
  })
})

describe('a question', () => {
  test('has the first of two answers, taken before anything is waited for', async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    const first = brief.answer('p1', 'E1', 'Snap fit', 'chat', true)
    const second = brief.answer('p1', 'E1', 'Screws', 'list', false)
    expect(second).toEqual({ refusal: 'Already answered in the chat: "Snap fit".' })
    if (!('entry' in first)) throw new Error(first.refusal)
    expect(first.entry.question).toEqual({ options: ['Screws', 'Snap fit'], multi: false, state: 'answered', answer: 'Snap fit', where: 'chat', answeredAt: expect.any(String) })
    await first.written
    expect((await onFile()).entries[0].question).toMatchObject({ state: 'answered', answer: 'Snap fit', where: 'chat' })
  })

  test("keeps its words once it is answered, from the moment the answer is taken", async () => {
    const brief = await store()
    await brief.add('p1', ask('Screws or a snap fit?'), claude)
    const got = brief.answer('p1', 'E1', 'Screws', 'list', false)
    if (!('entry' in got)) throw new Error(got.refusal)
    // Asked before the answer is on the disk.
    await expect(brief.edit('p1', 'E1', { text: 'Glue?' }, claude)).rejects.toThrow("E1 has the person's answer, so its words stay as they were asked. Ask a new question.")
    await got.written
    expect((await onFile()).entries[0].text).toBe('Screws or a snap fit?')
  })

  test('refuses in words what is no answer to it', async () => {
    const brief = await store()
    await brief.add('p1', decision(), claude)
    await brief.add('p1', ask(), claude)
    expect(brief.answer('p1', 'E1', 'x', 'list', false)).toEqual({ refusal: 'E1 is not a question: only a question is answered or dropped.' })
    expect(brief.answer('p1', 'E9', 'x', 'list', false)).toEqual({ refusal: 'There is no entry "E9".' })
    expect(brief.answer('p2', 'E2', 'x', 'list', false)).toEqual({ refusal: 'That project is not open.' })
    expect(brief.answer('p1', 'E2', ' ', 'list', false)).toEqual({ refusal: 'An answer says something.' })
    expect(brief.answer('p1', 'E2', 'x'.repeat(2001), 'list', false)).toEqual({ refusal: 'An answer is at most 2000 characters, and this one has 2001.' })
    await brief.drop('p1', 'E2', claude)
    expect(brief.answer('p1', 'E2', 'x', 'list', false)).toEqual({ refusal: 'E2 was dropped, so it takes no answer.' })
  })

  test('is put with its id at once, before it is on file', async () => {
    const brief = await store()
    const got = brief.put('p1', ask(), claude)
    expect(got.entry).toMatchObject({ id: 'E1', question: { state: 'open' } })
    expect(brief.list('p1').map((e) => e.id)).toEqual(['E1'])
    await got.written
    expect((await onFile()).entries.map((e) => e.id)).toEqual(['E1'])
    expect(() => brief.put('p1', ask('?', { options: ['one'] }), claude)).toThrow('A question needs')
  })

  test('that is dropped keeps why, which stays on file and is not handed to a toolkit', async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    const dropped = await brief.drop('p1', 'E1', me, 'Declined in the chat')
    expect(dropped.question).toMatchObject({ state: 'dropped', why: 'Declined in the chat' })
    expect((await onFile()).entries[0].question).toMatchObject({ why: 'Declined in the chat' })
    expect((await store()).list('p1')[0].question).toMatchObject({ why: 'Declined in the chat' })
    expect(briefEntryOf(dropped).question).not.toHaveProperty('why')
  })

  test('an answer that was carried since is not told again, in this run or the next', async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    await brief.add('p1', ask('Again?'), claude)
    for (const id of ['E1', 'E2']) brief.answer('p1', id, 'Screws', 'list', false)
    brief.markTold('p1', ['E1'])
    brief.markTold('other', ['E2'])
    await wrote(brief)
    expect((await stateOnFile()).untold).toEqual(['E2'])
    expect((await store()).takeNews('p1').answered.map((e) => e.id)).toEqual(['E2'])
  })

  test('whose answer cannot be written is open again, and is not told', async () => {
    const brief = await store()
    await brief.add('p1', ask(), claude)
    await wrote(brief)
    await chmod(folder(), 0o500)
    const got = brief.answer('p1', 'E1', 'Screws', 'list', false)
    if (!('entry' in got)) throw new Error(got.refusal)
    await expect(got.written).rejects.toThrow(/EACCES/)
    expect(brief.list('p1')[0].question?.state).toBe('open')
    await chmod(folder(), 0o755)
    expect(brief.takeNews('p1').answered).toEqual([])
  })

  test('answered where no prompt has it yet is told once', async () => {
    const brief = await store()
    await brief.add('p1', ask('one'), claude)
    await brief.add('p1', ask('two'), claude)
    const one = brief.answer('p1', 'E2', 'Screws', 'list', false)
    const two = brief.answer('p1', 'E1', 'Snap fit', 'chat', true)
    if (!('entry' in one) || !('entry' in two)) throw new Error('refused')
    await one.written
    await two.written
    expect((await stateOnFile()).untold).toEqual(['E2'])
    const again = await store()
    expect(again.takeNews('p1').answered.map((e) => [e.id, e.question?.answer])).toEqual([['E2', 'Screws']])
    expect(again.takeNews('p1').answered).toEqual([])
    await wrote(again)
    expect((await store()).takeNews('p1').answered).toEqual([])
  })
})

describe('what the next prompt tells', () => {
  test("is the person's entries changed since, once, and no entry of Claude's", async () => {
    const brief = await store()
    await brief.add('p1', decision('mine'), me)
    await brief.add('p1', decision('its'), claude)
    const first = brief.takeNews('p1')
    expect(first.changed.map((e) => e.id)).toEqual(['E1'])
    expect(first.answered).toEqual([])
    expect(brief.takeNews('p1')).toEqual({ changed: [], answered: [] })
    await brief.edit('p1', 'E1', { text: 'mine, changed' }, me)
    await brief.edit('p1', 'E2', { text: 'its, changed' }, claude)
    await brief.adopt('p1', 'E2')
    await wrote(brief)
    const again = await store()
    expect(again.takeNews('p1').changed.map((e) => e.text)).toEqual(['mine, changed', 'its, changed'])
    await wrote(again)
    expect((await store()).takeNews('p1').changed).toEqual([])
  })

  test('is a change made before a restart that no prompt took', async () => {
    const brief = await store()
    await brief.add('p1', decision('mine'), me)
    await wrote(brief)
    expect((await store()).takeNews('p1').changed.map((e) => e.id)).toEqual(['E1'])
  })

  test("is the person's entry from another clone that a merge brings, whatever its seq, and nothing told before", async () => {
    const brief = await store()
    for (const text of ['one', 'two', 'three']) await brief.add('p1', decision(text), me)
    await brief.edit('p1', 'E1', { text: 'one, again' }, me)
    expect(brief.takeNews('p1').changed).toHaveLength(3)
    await wrote(brief)
    // The other clone's seq is behind this one's: its new entry and its change have one that was reached here long ago.
    const merged = await onFile()
    merged.entries[1] = { ...merged.entries[1], text: 'two, changed there', changedAt: AT }
    merged.entries.push({ id: 'E9', kind: 'decision', scope: onProject, text: 'theirs', by: 'person', at: AT, seq: 2 } as unknown as Entry)
    await writeFile(file(), JSON.stringify({ ...merged, next: 10 }))
    const again = await store()
    expect(again.takeNews('p1').changed.map((e) => e.text).sort()).toEqual(['theirs', 'two, changed there'])
    await wrote(again)
    expect((await store()).takeNews('p1').changed).toEqual([])
  })

  test('is an entry that has the id and the seq of one told before, and is another', async () => {
    const brief = await store()
    await brief.add('p1', decision('mine'), me)
    brief.takeNews('p1')
    await wrote(brief)
    const merged = await onFile()
    merged.entries[0] = { ...merged.entries[0], text: 'theirs', madeAt: AT }
    await writeFile(file(), JSON.stringify(merged))
    expect((await store()).takeNews('p1').changed.map((e) => e.text)).toEqual(['theirs'])
  })

  test('is not an entry told before that comes back, nor one whose keys were put in another order', async () => {
    const brief = await store()
    await brief.add('p1', decision('mine', { scope: onA }), me)
    brief.takeNews('p1')
    await wrote(brief)
    const whole = await readFile(file(), 'utf8')
    await writeFile(file(), JSON.stringify({ format: 1, next: 2, seq: 1, entries: [] }))
    const without = await store()
    await without.add('p1', decision('another'), claude)
    await wrote(without)
    const back = JSON.parse(whole)
    back.entries[0].scope = { item: 'a', on: 'item' }
    await writeFile(file(), JSON.stringify(back))
    expect((await store()).takeNews('p1').changed).toEqual([])
  })

  test("says an answered question once, as an answer, though it is the person's", async () => {
    // A question is not taken over now. A brief written before may hold one that was, and it reads as it did.
    const asked = await store()
    await asked.add('p1', ask(), claude)
    await wrote(asked)
    const older = await onFile()
    older.entries[0] = { ...older.entries[0]!, by: 'person', from: { by: 'agent', at: AT } }
    await writeFile(file(), JSON.stringify(older))
    const brief = await store()
    brief.takeNews('p1')
    const got = brief.answer('p1', 'E1', 'Screws', 'list', false)
    if (!('entry' in got)) throw new Error(got.refusal)
    const news = brief.takeNews('p1')
    expect([news.changed.length, news.answered.length]).toEqual([0, 1])
    await got.written
  })

  test("hides no change behind one that was taken back", async () => {
    const brief = await store()
    await brief.add('p1', decision('kept'), me)
    brief.takeNews('p1')
    await wrote(brief)
    await chmod(folder(), 0o500)
    const failed = brief.add('p1', decision('lost'), me)
    await expect(failed).rejects.toThrow(/EACCES/)
    await chmod(folder(), 0o755)
    brief.takeNews('p1')
    await brief.add('p1', decision('next'), me)
    expect(brief.takeNews('p1').changed.map((e) => e.text)).toEqual(['next'])
  })
})

describe('writing', () => {
  test('that fails takes the change back and tells the listeners twice', async () => {
    const brief = await store()
    await brief.add('p1', decision('kept'), me)
    await wrote(brief)
    const heard: string[][] = []
    brief.onChange((id, entries) => void heard.push([id, ...entries.map((e) => e.text)]))
    await chmod(folder(), 0o500)
    await expect(brief.add('p1', decision('lost'), me)).rejects.toThrow(/EACCES/)
    expect(heard).toEqual([['p1', 'kept', 'lost'], ['p1', 'kept']])
    expect(brief.list('p1').map((e) => e.text)).toEqual(['kept'])
    expect(brief.writing()).toBeNull()
  })

  test('that fails leaves the change made after it, and the file holds only that one', async () => {
    const brief = await store()
    await brief.add('p1', decision('one'), me)
    await brief.add('p1', decision('two'), me)
    // The first of these is too large to be written; the second is not.
    const own = (long: string): NewEntry => requirement({ scope: onA, check: { test: 'toolkit', toolkit: 'some', check: 'c', params: { long } } })
    const both = await Promise.allSettled([brief.add('p1', own('x'.repeat(MAX_BRIEF_BYTES)), me), brief.edit('p1', 'E2', { text: 'two, changed' }, me)])
    expect(both.map((r) => r.status)).toEqual(['rejected', 'fulfilled'])
    expect(brief.list('p1').map((e) => e.text)).toEqual(['one', 'two, changed'])
    expect((await onFile()).entries.map((e) => e.text)).toEqual(['one', 'two, changed'])
  })

  test('never goes over a file changed outside: it is taken as it is now', async () => {
    const brief = await store()
    await brief.add('p1', decision('mine'), me)
    const theirs = await onFile()
    theirs.entries[0].text = 'changed by hand'
    await writeFile(file(), JSON.stringify(theirs))
    const heard: string[][] = []
    brief.onChange((_id, entries) => void heard.push(entries.map((e) => e.text)))
    const both = await Promise.allSettled([brief.add('p1', decision('x'), me), brief.add('p1', decision('y'), me)])
    expect(both.map((r) => (r.status === 'rejected' ? (r.reason as Error).message : r.status))).toEqual([CHANGED_OUTSIDE, CHANGED_OUTSIDE])
    expect(brief.list('p1').map((e) => e.text)).toEqual(['changed by hand'])
    expect(heard.at(-1)).toEqual(['changed by hand'])
    expect(await readFile(file(), 'utf8')).toBe(JSON.stringify(theirs))
    expect(notices).toEqual([[expect.any(String), expect.stringContaining('was changed outside MOLDA')]])
    // Made again, it is written, and no id is given twice.
    expect((await brief.add('p1', decision('x'), me)).id).toBe('E4')
  })

  test('sees a change by its time alone, and a file that was deleted or appeared', async () => {
    const brief = await store()
    await brief.add('p1', decision('one'), me)
    await utimes(file(), new Date(0), new Date(0))
    await expect(brief.add('p1', decision('two'), me)).rejects.toThrow(CHANGED_OUTSIDE)
    await rm(file())
    await expect(brief.add('p1', decision('two'), me)).rejects.toThrow(CHANGED_OUTSIDE)
    expect(brief.list('p1')).toEqual([])
    expect((await brief.add('p1', decision('two'), me)).id).not.toBe('E1')
  })

  test('is over when writing() says, and keepOnly does not lose it', async () => {
    const brief = await store()
    const added = brief.add('p1', decision(), me)
    brief.keepOnly(null)
    const again = store()
    await added
    expect((await again).list('p1')).toHaveLength(1)
    await wrote(brief)
    expect(brief.writing()).toBeNull()
  })

  test('is not done through a link in place of .molda', async () => {
    const outside = join(root, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'brief.json'), held(1))
    await symlink(outside, folder())
    const brief = await store()
    expect(brief.list('p1')).toEqual([])
    await expect(brief.add('p1', decision(), me)).rejects.toThrow('is a link')
    await expect(readdir(outside)).resolves.toEqual(['brief.json'])
  })
})

// Review Focus 2.
describe('a brief.json written by another MOLDA', () => {
  const NEWER = 'brief.json was written by a newer MOLDA (format 2). This one reads format 1, so it shows no entries and changes none.'

  test('keeps an entry of a newer kind in its place, and counts it', async () => {
    const sketch = { id: 'E2', kind: 'sketch', strokes: [1] }
    const mine = { id: 'E1', kind: 'decision', scope: onProject, text: 'x', by: 'person', at: AT, seq: 1 }
    await put('brief.json', JSON.stringify({ format: 1, next: 3, seq: 2, entries: [mine, sketch] }))
    const brief = await store()
    expect(brief.state('p1')).toEqual({ kept: 1, refusal: null, apart: { newer: 1, unreadable: 0, twice: [] } })
    expect(brief.list('p1').map((e) => e.id)).toEqual(['E1'])
    expect(notices).toEqual([[expect.any(String), `${file()}: E2 is of a newer MOLDA (its kind is "sketch"); it is kept as it is and not shown.`]])
    expect((await brief.add('p1', decision('y'), me)).id).toBe('E3')
    expect((await onFile()).entries.map((e) => e.id)).toEqual(['E1', 'E2', 'E3'])
    expect((await onFile()).entries[1]).toEqual(sketch)
  })

  test('that a git merge left with one id twice, and one entry broken by hand, says so in one notice', async () => {
    const mine = { id: 'E5', kind: 'decision', scope: onProject, text: 'mine', by: 'person', at: AT, seq: 1 }
    await put('brief.json', JSON.stringify({ format: 1, next: 7, seq: 1, entries: [mine, { ...mine, text: 'theirs' }, { ...mine, id: 'E6', by: 'someone' }] }))
    const brief = await store()
    expect(brief.state('p1')).toEqual({ kept: 2, refusal: null, apart: { newer: 0, unreadable: 1, twice: ['E5'] } })
    expect(notices).toEqual([
      [expect.any(String), expect.stringMatching(/: E5 appears twice in brief\.json; the second is kept as it is and not shown\. E6 cannot be read \(by: .+\); it is kept as it is and not shown\.$/)]
    ])
  })

  test('with many entries it cannot show names five in its notice and counts the rest', async () => {
    await put('brief.json', JSON.stringify({ format: 1, next: 9, seq: 0, entries: Array.from({ length: 8 }, (_, i) => ({ id: `E${i + 1}`, kind: 'sketch' })) }))
    await store()
    expect(notices).toHaveLength(1)
    const [path, said] = [notices[0][1].slice(0, file().length), notices[0][1].slice(file().length)]
    expect(path).toBe(file())
    expect(said).toContain('E5 is of a newer MOLDA')
    expect(said).not.toContain('E6')
    expect(said.endsWith('And 3 more.')).toBe(true)
  })

  test('of a newer format is shown as nothing, never changed and never moved', async () => {
    const text = '{"format":2,"entries":[{"id":"E1"}]}'
    await put('brief.json', text)
    await put('brief-state.json', '{"format":2}')
    const brief = await store()
    expect(brief.list('p1')).toEqual([])
    expect(brief.state('p1')).toEqual({ kept: 0, refusal: NEWER })
    expect(notices).toEqual([[expect.any(String), `${file()}: ${NEWER}`]])
    await expect(brief.add('p1', decision(), me)).rejects.toThrow(NEWER)
    await expect(brief.edit('p1', 'E1', { text: 'x' }, me)).rejects.toThrow(NEWER)
    await expect(brief.remove('p1', 'E1', me)).rejects.toThrow(NEWER)
    await expect(brief.adopt('p1', 'E1')).rejects.toThrow(NEWER)
    await expect(brief.drop('p1', 'E1', me)).rejects.toThrow(NEWER)
    await expect(brief.move('p1', 'E1', onA, me)).rejects.toThrow(NEWER)
    await expect(brief.removeScope('p1', onA)).rejects.toThrow(NEWER)
    expect(brief.answer('p1', 'E1', 'x', 'list', false)).toEqual({ refusal: NEWER })
    await brief.setVerdict('p1', 'E1', passing)
    expect(brief.takeNews('p1')).toEqual({ changed: [], answered: [] })
    await wrote(brief)
    expect(await readFile(file(), 'utf8')).toBe(text)
    expect(await readFile(stateFile(), 'utf8')).toBe('{"format":2}')
    await expect(readdir(folder())).resolves.toEqual(['brief-state.json', 'brief.json'])
  })

  test('that appears while the project is open is taken as it is', async () => {
    const brief = await store()
    await brief.add('p1', decision(), me)
    await writeFile(file(), '{"format":2}')
    await expect(brief.add('p1', decision(), me)).rejects.toThrow(CHANGED_OUTSIDE)
    expect(brief.state('p1').refusal).toBe(NEWER)
    await expect(brief.add('p1', decision(), me)).rejects.toThrow(NEWER)
  })

  const asideOf = async (): Promise<string[]> => (await readdir(folder())).filter((name) => name.startsWith('brief.json.bad-'))

  test.each<[string, string | Uint8Array, string]>([
    ['is cut short', '{', 'E1'],
    ['holds ids and is not JSON', '{"next": 3, "entries": [{"id": "E41"}, {"id": "E7"', 'E42'],
    ['is JSON of another shape', '{"format":1,"entries":"E9","was":{"id":"E12"}}', 'E13'],
    ['is not UTF-8', Uint8Array.from([0x22, 0x45, 0x35, 0x22, 0xff]), 'E6']
  ])('that %s is moved aside, and no id its text shows is given again', async (_name, text, next) => {
    await put('brief.json', text)
    const brief = await store()
    expect(brief.list('p1')).toEqual([])
    const [aside] = await asideOf()
    expect(await readFile(join(folder(), aside))).toEqual(Buffer.from(text))
    expect(notices).toEqual([[expect.any(String), expect.stringContaining(aside)]])
    // After a restart too.
    expect((await (await store()).add('p1', decision(), me)).id).toBe(next)
  })

  test(`over ${MAX_BRIEF_BYTES / 1024 / 1024} MB is moved aside, and its ids are still read`, async () => {
    await put('brief.json', `{"x":"${'x'.repeat(MAX_BRIEF_BYTES)}","y":"E88"}`)
    const brief = await store()
    expect(await asideOf()).toHaveLength(1)
    expect((await brief.add('p1', decision(), me)).id).toBe('E89')
  })

  test('that is a link is not followed', async () => {
    await mkdir(folder())
    const outside = join(root, 'elsewhere.json')
    await writeFile(outside, held(3))
    await symlink(outside, file())
    const brief = await store()
    expect(brief.list('p1')).toEqual([])
    expect(notices[0][1]).toContain('it is not a plain file')
    await brief.add('p1', decision(), me)
    expect(await readFile(outside, 'utf8')).toBe(held(3))
  })

  test('that cannot be moved aside is not written over', async () => {
    await put('brief.json', '{')
    await chmod(folder(), 0o500)
    const brief = await store()
    await chmod(folder(), 0o755)
    expect(brief.state('p1').refusal).toContain('will not write over')
    await expect(brief.add('p1', decision(), me)).rejects.toThrow('will not write over')
    expect(await readFile(file(), 'utf8')).toBe('{')
  })
})

describe('the verdicts', () => {
  test('are written beside the entries, and brief.json is left alone', async () => {
    const brief = await store()
    await brief.add('p1', requirement(), me)
    expect(brief.list('p1')[0].verdict).toEqual({ state: 'unchecked', words: 'Not checked yet', checkedAt: '' })
    const bytes = await readFile(file(), 'utf8')
    const { mtimeMs } = await stat(file())
    const heard: Array<string | undefined> = []
    brief.onChange((_id, entries) => void heard.push(entries[0].verdict?.words))
    await brief.setVerdict('p1', 'E1', passing)
    expect(heard).toEqual(['Passing, 0.12 mm'])
    expect(brief.list('p1')[0].verdict).toEqual(passing)
    expect(await readFile(file(), 'utf8')).toBe(bytes)
    expect((await stat(file())).mtimeMs).toBe(mtimeMs)
    expect((await stateOnFile()).verdicts).toEqual({ E1: passing })
    expect(await readFile(join(folder(), '.gitignore'), 'utf8')).toBe('brief-state.json\n')
    expect((await store()).list('p1')[0].verdict).toEqual(passing)

    await rm(stateFile())
    const again = await store()
    expect(again.list('p1')[0].verdict?.words).toBe('Not checked yet')
    expect(await readFile(file(), 'utf8')).toBe(bytes)
  })

  test('are only of an entry with a check', async () => {
    const brief = await store()
    await brief.add('p1', decision(), me)
    await brief.setVerdict('p1', 'E1', passing)
    await brief.setVerdict('p1', 'E9', passing)
    expect(brief.list('p1')[0]).not.toHaveProperty('verdict')
    expect((await stateOnFile()).verdicts).toEqual({})
  })

  test('of an entry whose removal fails are kept', async () => {
    const brief = await store()
    await brief.add('p1', requirement(), me)
    await brief.setVerdict('p1', 'E1', passing)
    await chmod(folder(), 0o500)
    await expect(brief.remove('p1', 'E1', me)).rejects.toThrow(/EACCES/)
    expect(brief.list('p1')[0].verdict).toEqual(passing)
  })

  test('of an entry whose check was changed outside do not come back with a change that was refused', async () => {
    const brief = await store()
    await brief.add('p1', requirement(), me)
    await brief.setVerdict('p1', 'E1', passing)
    const theirs = await onFile()
    theirs.entries[0].check = { test: 'clearance', a: 'a/slot', b: 'b/tab', mm: 2 }
    await writeFile(file(), JSON.stringify(theirs))
    await expect(brief.remove('p1', 'E1', me)).rejects.toThrow(CHANGED_OUTSIDE)
    expect(brief.list('p1')[0].verdict?.words).toBe('Not checked yet')
  })

  test.each(['not JSON', '{"format":1}'])('in a state file that is %j are none, written over with no notice', async (text) => {
    await put('brief.json', held(1))
    await put('brief-state.json', text)
    const brief = await store()
    expect(await stateOnFile()).toEqual({ format: 1, verdicts: {}, told: {}, untold: [] })
    expect(notices).toEqual([])
    expect(brief.takeNews('p1')).toEqual({ changed: [], answered: [] })
  })

  test('that are a link are written over, and what it leads to is left alone', async () => {
    await put('brief.json', held(1))
    const outside = join(root, 'state.json')
    await writeFile(outside, 'theirs')
    await symlink(outside, stateFile())
    await store()
    expect(await readFile(outside, 'utf8')).toBe('theirs')
    expect(await stateOnFile()).toMatchObject({ told: {} })
  })

  test("with no state, no entry of the person's that is in the file is told as new, and what comes after is", async () => {
    await put('brief.json', JSON.stringify({ format: 1, next: 2, seq: 1, entries: [{ id: 'E1', kind: 'decision', scope: onProject, text: 'old', by: 'person', at: AT, seq: 1 }] }))
    const brief = await store()
    expect(brief.takeNews('p1').changed).toEqual([])
    await brief.add('p1', decision('new'), me)
    await wrote(brief)
    expect((await store()).takeNews('p1').changed.map((e) => e.text)).toEqual(['new'])
  })

  test('with no state, the answers from a list since the newest prompt are still to be told', async () => {
    const answered = (id: string, answeredAt: string, where: string) => ({
      id,
      kind: 'question',
      scope: onProject,
      text: id,
      by: 'agent',
      at: AT,
      changedAt: answeredAt,
      question: { options: ['x', 'y'], multi: false, state: 'answered', answer: 'x', answeredAt, where },
      seq: 1
    })
    await put(
      'brief.json',
      JSON.stringify({
        format: 1,
        next: 5,
        seq: 1,
        entries: [answered('E1', '2026-01-01T09:00:00.000Z', 'list'), answered('E2', '2026-01-01T11:00:00.000Z', 'list'), answered('E3', '2026-01-01T11:00:00.000Z', 'chat'), answered('E4', '2026-01-01T12:00:00.000Z', 'list')]
      })
    )
    await prompted(Date.parse('2026-01-01T08:00:00.000Z'))
    await prompted(Date.parse('2026-01-01T10:00:00.000Z'))
    const brief = await store()
    expect(brief.takeNews('p1').answered.map((e) => e.id)).toEqual(['E2', 'E4'])
  })

  test('forget an entry that is not in the file any more', async () => {
    await put('brief-state.json', JSON.stringify({ format: 1, verdicts: { E1: passing }, told: {}, untold: ['E1'] }))
    const brief = await store()
    await brief.add('p1', requirement(), me)
    expect(brief.list('p1')[0].verdict?.words).toBe('Not checked yet')
    expect(brief.takeNews('p1').answered).toEqual([])
  })
})

describe('an answer for a project that is not open', () => {
  const askThere = async (): Promise<void> => {
    const brief = await store()
    await brief.add('p1', ask('one'), claude)
    await brief.add('p1', ask('two'), claude)
    await wrote(brief)
    brief.keepOnly(null)
  }

  test('is written, and goes with the next prompt', async () => {
    await askThere()
    const got = await answerElsewhere(project, 'E1', 'Screws', notify)
    expect(got).toMatchObject({ entry: { id: 'E1', question: { state: 'answered', answer: 'Screws', where: 'list' } } })
    expect((await onFile()).entries[0].question).toMatchObject({ state: 'answered' })
    expect((await stateOnFile()).untold).toEqual(['E1'])
    expect(await answerElsewhere(project, 'E1', 'Snap fit', notify)).toEqual({ refusal: 'Already answered in the list: "Screws".' })
    expect((await store()).takeNews('p1').answered.map((e) => e.id)).toEqual(['E1'])
  })

  test('two at once lose neither, and of two to one question the first wins', async () => {
    await askThere()
    const got = await Promise.all([answerElsewhere(project, 'E1', 'Screws', notify), answerElsewhere(project, 'E2', 'Snap fit', notify), answerElsewhere(project, 'E1', 'Snap fit', notify)])
    expect(got.map((one) => ('entry' in one ? one.entry.question?.answer : one.refusal))).toEqual(['Screws', 'Snap fit', 'Already answered in the list: "Screws".'])
    expect((await stateOnFile()).untold).toEqual(['E1', 'E2'])
    expect((await onFile()).entries.map((e) => e.question?.state)).toEqual(['answered', 'answered'])
  })

  test('that cannot be written is refused in words', async () => {
    await askThere()
    await chmod(folder(), 0o500)
    expect(await answerElsewhere(project, 'E1', 'Screws', notify)).toEqual({ refusal: expect.stringContaining('EACCES') })
  })
})
