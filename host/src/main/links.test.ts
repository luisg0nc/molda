import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BriefEntry, EntryScope } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Who } from '../shared/brief'
import type { ItemState } from '../shared/items'
import type { ProjectInfo } from '../shared/project'
import { BriefStore } from './brief/store'
import { Links } from './links'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'

let root: string
let project: ProjectInfo
let book: ProjectBook
let links: Links
/** The items whose folder is gone. */
let noFolder: Set<string>
let entries: BriefEntry[]
/** The scopes the brief was asked to remove, and what `molda.json` listed of links at that moment. */
let removed: Array<{ scope: EntryScope; only?: BriefEntry['by']; linksThen: string[] }>
let removeFails: Error | null

const stored = (id: string) => ({ id, toolkit: 'kit', kind: 'note', folder: id })
const path = (): string => join(project.dir, 'molda.json')
const onDisk = (): string => readFileSync(path(), 'utf8')
const linksOnDisk = (): unknown[] => JSON.parse(onDisk()).links

const same = (a: EntryScope, b: EntryScope): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Opens the project on a file of these items and links. */
async function openWith(items: string[], held: unknown[] = []): Promise<void> {
  writeFileSync(path(), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['kit'], items: items.map(stored), links: held }))
  book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['kit'] })
}

/** Puts `count` entries on a link, by one author. */
function put(link: string, by: BriefEntry['by'], count: number): void {
  for (let i = 0; i < count; i++) {
    entries.push({ id: `E${entries.length + 1}`, kind: 'decision', scope: { on: 'link', link }, text: 'x', by, madeAt: '2026-01-01T00:00:00.000Z' })
  }
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-links-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0', dir, name: 'lamp' }
  noFolder = new Set()
  entries = []
  removed = []
  removeFails = null
  await openWith(['box', 'buttons', 'arm'])
  links = new Links({
    book: (id) => (id === project.id ? book : undefined),
    items: async () =>
      book.get().items.map(
        ({ id, toolkit, kind, frame }): ItemState => ({
          id, toolkit, kind, kindName: 'Note', frame, placedWith: null, state: noFolder.has(id) ? 'folder-missing' : 'ready', views: []
        })
      ),
    brief: {
      keptNaming: () => 0,
      state: () => ({ kept: 0, refusal: null }),
      list:(id, filter) => (id === project.id ? entries.filter((one) => !filter?.scope || same(one.scope, filter.scope)) : []),
      removeScope: async (_id, scope, only) => {
        removed.push({ scope, ...(only ? { only } : {}), linksThen: book.get().links.map((one) => one.id) })
        if (removeFails) throw removeFails
        const before = entries.length
        entries = entries.filter((one) => !same(one.scope, scope) || (only !== undefined && one.by !== only))
        return before - entries.length
      }
    }
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const spec = { a: 'buttons', b: 'box', says: 'sits in' }
const person: Who = { by: 'person' }
const agent: Who = { by: 'agent', turn: { prompt: 'p1' } }

describe('add', () => {
  test('names a link a-b, then a-b-2 and on, writes it, and answers with how it stands', async () => {
    expect(await links.add(project, spec, person)).toEqual({
      id: 'buttons-box', a: 'buttons', b: 'box', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked'
    })
    expect((await links.add(project, spec, person)).id).toBe('buttons-box-2')
    expect((await links.add(project, spec, person)).id).toBe('buttons-box-3')
    expect(linksOnDisk()[0]).toEqual({ id: 'buttons-box', ...spec, by: 'person' })
  })

  test.each([person, agent])('a new link is its maker’s ($by), whatever it is asked with', async (who) => {
    const other = who.by === 'person' ? 'agent' : 'person'
    await links.add(project, { ...spec, by: other } as typeof spec, who)
    expect(linksOnDisk()).toEqual([{ id: 'buttons-box', ...spec, by: who.by }])
  })

  test('passes over an id an item has', async () => {
    await openWith(['box', 'buttons', 'buttons-box'])
    expect((await links.add(project, spec, person)).id).toBe('buttons-box-2')
  })

  test('cuts the id it makes of two long ones to what an id may be', async () => {
    const [a, b] = ['a'.repeat(40), 'b'.repeat(40)]
    await openWith([a, b, 'c'.repeat(38), 'd'])
    // Cut to 40, `a-b` is the id of `a` itself, so it is numbered, and cut to leave room for the number.
    expect((await links.add(project, { a, b, says: 'holds' }, person)).id).toBe(`${'a'.repeat(38)}-2`)
    expect((await links.add(project, { a, b, says: 'holds' }, person)).id).toBe(`${'a'.repeat(38)}-3`)
    expect((await links.add(project, { a: 'c'.repeat(38), b: 'd', says: 'holds' }, person)).id).toBe(`${'c'.repeat(38)}-d`)
  })

  test('of two adds at once, each has an id of its own', async () => {
    const both = await Promise.all([links.add(project, spec, person), links.add(project, spec, person)])
    expect(both.map((one) => one.id)).toEqual(['buttons-box', 'buttons-box-2'])
  })

  test('takes an id that is given, and trims what it says', async () => {
    expect(await links.add(project, { ...spec, says: '  sits in ', id: 'buttons-in-box' }, person)).toMatchObject({ id: 'buttons-in-box', says: 'sits in' })
  })

  test.each<[string, string]>([
    ['box', '"box" is the id of an item.'],
    ['map', '"map" is a name MOLDA keeps, so no item or link can have it.'],
    ['builds', '"builds" is a name MOLDA keeps, so no item or link can have it.'],
    ['scene', '"scene" is a name MOLDA keeps, so no item or link can have it.'],
    ['Box', "A link's id is 1 to 40 small letters, digits and hyphens, a letter first."],
    ['', "A link's id is 1 to 40 small letters, digits and hyphens, a letter first."]
  ])('refuses the id %j', async (id, words) => {
    const before = onDisk()
    await expect(links.add(project, { ...spec, id }, person)).rejects.toThrow(words)
    expect(onDisk()).toBe(before)
  })

  test('refuses an id a link has', async () => {
    await links.add(project, { ...spec, id: 'x' }, person)
    await expect(links.add(project, { ...spec, id: 'x' }, person)).rejects.toThrow('The id "x" is taken.')
  })

  test.each([
    [{ ...spec, a: 'gone' }, 'gone is not in this project.'],
    [{ ...spec, b: 'gone' }, 'gone is not in this project.'],
    [{ ...spec, b: 'buttons' }, 'A link is between two items, and both are "buttons".'],
    [{ ...spec, says: 'a'.repeat(41) }, 'A link says what one item does to the other in 1 to 40 characters on one line.'],
    [{ ...spec, says: ' ' }, 'A link says what one item does to the other in 1 to 40 characters on one line.']
  ])('refuses %j', async (bad, words) => {
    const before = onDisk()
    await expect(links.add(project, bad, person)).rejects.toThrow(words)
    expect(onDisk()).toBe(before)
  })

  test('refuses an item that is listed and has no folder', async () => {
    noFolder.add('box')
    await expect(links.add(project, spec, person)).rejects.toThrow('box is not in this project.')
  })

  test('refuses the 101st link', async () => {
    await openWith(['box', 'buttons'], Array.from({ length: 100 }, (_, i) => ({ id: `l${i}`, ...spec })))
    const before = onDisk()
    await expect(links.add(project, spec, person)).rejects.toThrow('A project holds at most 100 links.')
    expect(onDisk()).toBe(before)
  })

  test('refuses a project that is not open', async () => {
    await expect(links.add({ ...project, id: 'p1' }, spec, person)).rejects.toThrow('The project lamp is not open.')
  })
})

describe('list', () => {
  test('a link to an item that is gone, or whose folder is, says which', async () => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, b: 'gone' }, { id: 'two', ...spec }])
    noFolder.add('box')
    expect((await links.list(project)).map(({ id, state, problem }) => [id, state, problem])).toEqual([
      ['one', 'item-missing', 'gone is not in this project'],
      ['two', 'item-missing', 'box is not in this project']
    ])
  })

  test('a change to another field writes a link to a gone item back as it was', async () => {
    const held = { id: 'one', a: 'buttons', b: 'gone', says: 'sits in', later: [1] }
    await openWith(['box', 'buttons'], [held])
    expect(book.writable).toBe(true)
    await book.change((file) => ({ ...file, name: 'other' }))
    expect(linksOnDisk()).toEqual([held])
  })

  test('a link that is left out is never written over', async () => {
    await openWith(['box', 'buttons'], [{ id: 'box', ...spec }])
    const before = onDisk()
    expect(book.writable).toBe(false)
    await expect(links.add(project, spec, person)).rejects.toThrow('molda.json in lamp has problems MOLDA will not write over: links[0] is left out')
    expect(onDisk()).toBe(before)
  })

  test('a link with a maker it does not know is not listed, and the file is never written over', async () => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, by: 'someone' }, { id: 'two', ...spec }])
    const before = onDisk()
    expect((await links.list(project)).map((link) => link.id)).toEqual(['two'])
    const refused = 'links[0] is left out: its by must be "person" or "agent".'
    await expect(links.edit(project, 'two', 'rests on', person)).rejects.toThrow(refused)
    await expect(links.remove(project, 'two', agent)).rejects.toThrow(refused)
    expect(onDisk()).toBe(before)
  })
})

describe('edit', () => {
  test('changes what a link says, and nothing else of it', async () => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, later: 1 }])
    expect(await links.edit(project, 'one', ' rests on ', person)).toMatchObject({ id: 'one', says: 'rests on' })
    expect(linksOnDisk()).toEqual([{ id: 'one', a: 'buttons', b: 'box', says: 'rests on', by: 'person', later: 1 }])
  })

  test('edits a link whose item is gone', async () => {
    await openWith(['box'], [{ id: 'one', ...spec }])
    expect(await links.edit(project, 'one', 'rests on', person)).toMatchObject({ says: 'rests on', state: 'item-missing' })
  })

  test('refuses words that are none, and a link that is not there', async () => {
    await links.add(project, spec, person)
    await expect(links.edit(project, 'buttons-box', 'a\nb', person)).rejects.toThrow('1 to 40 characters on one line')
    await expect(links.edit(project, 'nope', 'rests on', person)).rejects.toThrow('There is no link "nope".')
  })

  test.each<[string, Who, string | undefined, string]>([
    ['nobody’s, to the person who edits it', person, undefined, 'person'],
    ['nobody’s, to Claude who edits it', agent, undefined, 'agent'],
    ['Claude’s, to the person who edits it', person, 'agent', 'person'],
    ['Claude’s, which stays Claude’s', agent, 'agent', 'agent'],
    ['the person’s, which stays theirs', person, 'person', 'person']
  ])('gives a link %s', async (_what, who, was, is) => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, ...(was ? { by: was } : {}) }])
    await links.edit(project, 'one', 'rests on', who)
    expect(linksOnDisk()).toEqual([{ id: 'one', ...spec, says: 'rests on', by: is }])
  })

  test.each<[string, Who, string | undefined]>([
    ['nobody’s, for the person', person, undefined],
    ['nobody’s, for Claude', agent, undefined],
    ['Claude’s, for the person', person, 'agent']
  ])('the words a link has are no edit: it stays %s', async (_what, who, was) => {
    const held = { id: 'one', ...spec, ...(was ? { by: was } : {}) }
    await openWith(['box', 'buttons'], [held])
    expect(await links.edit(project, 'one', ' sits in ', who)).toMatchObject({ says: 'sits in' })
    expect(linksOnDisk()).toEqual([held])
  })

  test.each(['rests on', 'sits in'])('refuses Claude a link that is the person’s, saying %j', async (says) => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, by: 'person' }])
    const before = onDisk()
    await expect(links.edit(project, 'one', says, agent)).rejects.toThrow(
      "The link one is the person's: you cannot change its words, so ask them to."
    )
    expect(onDisk()).toBe(before)
  })

  test('refuses Claude a link the person made theirs by editing it', async () => {
    await links.add(project, spec, agent)
    await links.edit(project, 'buttons-box', 'rests on', person)
    await expect(links.edit(project, 'buttons-box', 'sits in', agent)).rejects.toThrow("is the person's")
    await expect(links.remove(project, 'buttons-box', agent)).rejects.toThrow("is the person's")
    expect(linksOnDisk()).toEqual([{ id: 'buttons-box', ...spec, says: 'rests on', by: 'person' }])
  })
})

describe('removal and remove', () => {
  beforeEach(async () => {
    await links.add(project, { ...spec, id: 'buttons-in-box' }, agent)
    await links.add(project, { ...spec, id: 'other' }, agent)
  })

  test('refuses Claude the removal of a link that is the person’s, and takes nothing', async () => {
    await links.add(project, { ...spec, id: 'theirs' }, person)
    put('theirs', 'agent', 1)
    const before = onDisk()
    await expect(links.remove(project, 'theirs', agent)).rejects.toThrow("The link theirs is the person's: you cannot remove it, so ask them to.")
    expect(onDisk()).toBe(before)
    expect(removed).toEqual([])
    expect(entries).toHaveLength(1)
    await links.remove(project, 'theirs', person)
    expect(entries).toEqual([])
  })

  test.each([undefined, 'agent'])('Claude removes a link made by %s', async (by) => {
    await openWith(['box', 'buttons'], [{ id: 'one', ...spec, ...(by ? { by } : {}) }])
    await links.remove(project, 'one', agent)
    expect(linksOnDisk()).toEqual([])
  })

  test('says what a removal would take with it', () => {
    put('buttons-in-box', 'person', 2)
    put('buttons-in-box', 'agent', 3)
    put('other', 'agent', 1)
    expect(links.removal(project, 'buttons-in-box')).toEqual({ entries: 5, claudes: 3 })
  })

  test('refuses the agent while entries of the person’s are on the link', async () => {
    put('buttons-in-box', 'person', 2)
    put('buttons-in-box', 'agent', 3)
    const before = onDisk()
    await expect(links.remove(project, 'buttons-in-box', { by: 'agent' })).rejects.toThrow(
      "The link buttons-in-box has 2 entries of the person's: ask them before it goes."
    )
    expect(onDisk()).toBe(before)
    expect(removed).toEqual([])
    expect(entries).toHaveLength(5)
  })

  test('says one entry of the person’s as one', async () => {
    put('buttons-in-box', 'person', 1)
    await expect(links.remove(project, 'buttons-in-box', { by: 'agent' })).rejects.toThrow(
      "The link buttons-in-box has 1 entry of the person's: ask them before it goes."
    )
  })

  test('the agent removes a link with none of the person’s, and its own entries on it go with it', async () => {
    put('buttons-in-box', 'agent', 2)
    put('other', 'agent', 1)
    await links.remove(project, 'buttons-in-box', { by: 'agent' })
    expect(linksOnDisk()).toMatchObject([{ id: 'other' }])
    // Asked for the agent's alone: one the person adds while molda.json is written is not taken in the agent's name.
    expect(removed).toEqual([{ scope: { on: 'link', link: 'buttons-in-box' }, only: 'agent', linksThen: ['other'] }])
    expect(entries.map((one) => one.scope)).toEqual([{ on: 'link', link: 'other' }])
  })

  test("the person's removes the link, and then its entries", async () => {
    put('buttons-in-box', 'person', 2)
    put('buttons-in-box', 'agent', 3)
    put('other', 'person', 1)
    await links.remove(project, 'buttons-in-box', { by: 'person' })
    expect(linksOnDisk()).toMatchObject([{ id: 'other' }])
    // The link was gone from the file when its entries went.
    expect(removed).toEqual([{ scope: { on: 'link', link: 'buttons-in-box' }, linksThen: ['other'] }])
    expect(entries.map((one) => one.scope)).toEqual([{ on: 'link', link: 'other' }])
  })

  test('asks nothing of the brief for a link with no entries', async () => {
    removeFails = new Error('the brief is not written')
    await links.remove(project, 'buttons-in-box', { by: 'person' })
    expect(linksOnDisk()).toMatchObject([{ id: 'other' }])
    expect(removed).toEqual([])
  })

  test('takes no entry when molda.json is not written', async () => {
    put('buttons-in-box', 'person', 2)
    writeFileSync(path(), onDisk().replace('"lamp"', '"theirs"'))
    await expect(links.remove(project, 'buttons-in-box', { by: 'person' })).rejects.toThrow('was changed outside MOLDA')
    expect(removed).toEqual([])
    expect(entries).toHaveLength(2)
  })

  test('says why when the entries cannot go', async () => {
    put('buttons-in-box', 'person', 1)
    removeFails = new Error('the brief is not written')
    await expect(links.remove(project, 'buttons-in-box', { by: 'person' })).rejects.toThrow('the brief is not written')
  })

  test('refuses a link that is not there', async () => {
    expect(() => links.removal(project, 'nope')).toThrow('There is no link "nope".')
    await expect(links.remove(project, 'nope', { by: 'person' })).rejects.toThrow('There is no link "nope".')
  })
})

describe('with the brief’s own store', () => {
  let brief: BriefStore
  let wired: Links
  const on = { on: 'link', link: 'buttons-in-box' } as const
  const decision = { kind: 'decision', scope: on, text: 'x' } as const

  beforeEach(async () => {
    brief = new BriefStore({
      project: (id) => (id === project.id ? project : undefined),
      scopes: () => ({ items: new Set(book.get().items.map((one) => one.id)), links: new Set(book.get().links.map((one) => one.id)) }),
      notices: new Notices(() => {})
    })
    await brief.open(project)
    wired = new Links({
      book: () => book,
      items: async () =>
        book.get().items.map(({ id, toolkit, kind, frame }): ItemState => ({ id, toolkit, kind, kindName: 'Note', frame, placedWith: null, state: 'ready', views: [] })),
      brief
    })
    await wired.add(project, { ...spec, id: on.link }, agent)
  })
  afterEach(() => brief.writing() ?? undefined)

  test('counts the checks of a link’s requirements, and what a removal would take', async () => {
    await brief.add(project.id, { kind: 'requirement', scope: on, text: 'x', check: { test: 'lines-up', a: 'buttons/a', b: 'box/b', mm: 0.3 } }, { by: 'person' })
    await brief.add(project.id, decision, { by: 'agent' })
    await brief.setVerdict(project.id, 'E1', { state: 'failing', words: 'Failing, they touch', checkedAt: '2026-01-01T00:00:00.000Z' })
    expect((await wired.list(project))[0]).toMatchObject({ checks: { passing: 0, failing: 1, unchecked: 0 }, cable: 'failing' })
    expect(wired.removal(project, on.link)).toEqual({ entries: 2, claudes: 1 })
    await expect(wired.remove(project, on.link, { by: 'agent' })).rejects.toThrow("has 1 entry of the person's")
    await wired.remove(project, on.link, { by: 'person' })
    expect(brief.list(project.id)).toEqual([])
  })

  /** Opens the brief on a file of one entry of Claude's on the link, and these, which it cannot read. */
  const withKept = async (...kept: unknown[]): Promise<void> => {
    await brief.add(project.id, decision, { by: 'agent' })
    const path = join(project.dir, '.molda', 'brief.json')
    const file = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(path, JSON.stringify({ ...file, entries: [...file.entries, ...kept] }))
    await brief.open(project)
  }

  test.each<[string, unknown[], string]>([
    ['of a newer kind on it', [{ id: 'E7', kind: 'sketch', scope: on, by: 'agent' }], '1 entry'],
    ['of a newer scope that names it', [{ id: 'E7', kind: 'decision', scope: { on: 'links', links: ['other', on.link] } }], '1 entry'],
    ['and another, both broken', [{ id: 'E7', scope: on }, { id: 'E8', kind: 'decision', scope: on }], '2 entries']
  ])('refuses Claude while there is an entry it cannot read, %s', async (_name, kept, many) => {
    await withKept(...kept)
    const before = onDisk()
    await expect(wired.remove(project, on.link, { by: 'agent' })).rejects.toThrow(
      `The link buttons-in-box is named by ${many} of the brief that MOLDA cannot read, which may be the person's: ask them before it goes.`
    )
    expect(onDisk()).toBe(before)
    expect(brief.list(project.id).map((one) => one.id)).toEqual(['E1'])
    // The person's own removal goes ahead, and what cannot be read stays in the file.
    await wired.remove(project, on.link, { by: 'person' })
    expect(brief.list(project.id)).toEqual([])
    expect(brief.state(project.id).kept).toBe(kept.length)
  })

  test('lets Claude remove a link that no entry it cannot read names', async () => {
    await withKept({ id: 'E7', kind: 'sketch', scope: { on: 'link', link: 'buttons-in-box-2' }, text: 'of buttons-in-box' })
    await wired.remove(project, on.link, { by: 'agent' })
    expect(brief.list(project.id)).toEqual([])
  })

  test('takes Claude’s entries with a link Claude removes', async () => {
    await brief.add(project.id, decision, { by: 'agent' })
    await brief.add(project.id, { ...decision, scope: { on: 'project' } }, { by: 'agent' })
    await wired.remove(project, on.link, { by: 'agent' })
    expect(brief.list(project.id).map((one) => one.id)).toEqual(['E2'])
  })

  test('keeps an entry the person adds while Claude’s removal of the link is written', async () => {
    await brief.add(project.id, decision, { by: 'agent' })
    let theirs: Promise<unknown> | undefined
    const change = book.change.bind(book)
    book.change = async (next) => {
      await change((file) => {
        const made = next(file)
        // Said after the link was looked at, and before the file without it is the one held.
        theirs ??= brief.add(project.id, decision, { by: 'person' })
        return made
      })
    }
    await wired.remove(project, on.link, { by: 'agent' })
    await theirs
    expect(brief.list(project.id).map((one) => [one.id, one.by])).toEqual([['E2', 'person']])
  })

  test.each<[string, string, number, string]>([
    ['is of a newer format', '{"format":2,"entries":[]}', 0o700, 'brief.json was written by a newer MOLDA'],
    ['cannot be read, nor moved aside', '{', 0o500, 'MOLDA will not write over']
  ])('refuses Claude every link while brief.json %s', async (_name, text, mode, why) => {
    await wired.add(project, { ...spec, id: 'other' }, agent)
    const folder = join(project.dir, '.molda')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'brief.json'), text)
    chmodSync(folder, mode)
    await brief.open(project)
    chmodSync(folder, 0o700)
    const before = onDisk()
    for (const id of [on.link, 'other']) {
      const refused = wired.remove(project, id, { by: 'agent' })
      await expect(refused).rejects.toThrow(`The link ${id} may have entries of the person's, since MOLDA cannot read the brief whole: ask them before it goes.`)
      await expect(refused).rejects.toThrow(why)
    }
    expect(onDisk()).toBe(before)
    // The person's own removal goes ahead, and the brief is left as it is.
    await wired.remove(project, on.link, { by: 'person' })
    expect(linksOnDisk()).toMatchObject([{ id: 'other' }])
    expect(readFileSync(join(folder, 'brief.json'), 'utf8')).toBe(text)
  })
})
