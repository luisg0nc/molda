import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { ShelfRow } from '../../shared/shelf'
import { PLAN_PUTS_NOTHING, PLAN_USES_NOTHING } from '../sessions/itemNew'
import { HOST, ToolRegistry } from './registry'
import type { Reply } from './reply'
import { type ShelfToolDeps, shelfTools } from './shelfTools'

const project = { id: 'p000000000000', dir: '/projects/lamp', name: 'lamp' }
const row = (over: Partial<ShelfRow> = {}): ShelfRow => ({
  id: 'm3_insert', name: 'M3 insert', toolkit: 'example', toolkitName: 'Example', kind: 'snippet', kindName: 'Snippet', version: 3, line: 'Four holes', problems: [],
  items: [{ item: 'a', has: 3 }, { item: 'b', has: 2 }, { item: 'c', has: null }],
  madeAt: '2026-01-01T00:00:00.000Z',
  ...over
})

function made(over: Partial<ShelfToolDeps['shelf']> = {}, mode?: string) {
  const shelf: ShelfToolDeps['shelf'] = {
    list: vi.fn(async () => ({ dir: '/somewhere/shelf', entries: [row()] })),
    put: vi.fn(async () => ({ id: 'm3_insert', version: 1, kindName: 'Snippet', problems: [], updated: false, marked: false })),
    use: vi.fn(async () => ({ entry: 'm3_insert', item: 'b', folder: 'b/shelf/m3_insert', version: 3, replaced: null })),
    ...over
  }
  const on = new Set(['example'])
  const tools = shelfTools({ shelf, sessionToolkits: () => on, sessionMode: () => mode })
  const call = async (name: string, input: unknown = {}): Promise<{ text: string; refused: boolean }> => {
    const tool = tools.find((one) => one.name === name)!
    const reply: Reply = await tool.run(z.strictObject(tool.input).parse(input), project)
    return { text: reply.content.map((one) => ('text' in one ? one.text : '')).join(''), refused: reply.isError === true }
  }
  return { shelf, tools, call, on }
}

test("the shelf's tools are the host's, and can be listed to the agent", () => {
  const registry = new ToolRegistry()
  for (const tool of made().tools) registry.add(tool)
  expect(registry.list().map((tool) => [tool.owner, tool.name])).toEqual([[HOST, 'shelf'], [HOST, 'shelf_put'], [HOST, 'shelf_use']])
})

// One question for one write: the card of the tool is the person's yes.
test('those that write say that the card asks the person, and that the agent does not ask first', () => {
  const described = made().tools.filter((tool) => tool.name !== 'shelf').map((tool) => tool.description)
  for (const words of described) {
    expect(words).toContain("MOLDA's card asks the person where the chat's mode asks before edits")
    expect(words).toContain('in every mode')
    expect(words).toMatch(/[Dd]o not ask (them )?first/)
    expect(words).not.toMatch(/AskUserQuestion|ask the person/)
  }
  const [put, use] = described
  expect(put).toContain('and over an entry that is there in every mode')
  expect(use).toContain('and with `replace: true` in every mode')
})

test('the descriptions are short: how it is done is the skill’s', () => {
  for (const tool of made().tools) expect(tool.description.length).toBeLessThanOrEqual(520)
})

test('no argument is described as a yes the agent gets for itself', () => {
  for (const tool of made().tools) {
    const said = JSON.stringify(z.toJSONSchema(z.strictObject(tool.input), { io: 'input' }))
    expect(said).not.toMatch(/person said yes|person's yes/)
  }
})

// Refused here too, for a call that was let through without the ask.
describe('in the mode Plan first', () => {
  test.each([
    ['shelf_put', { item: 'a', folder: 'mine', id: 'm3_insert', name: 'M3 insert' }, PLAN_PUTS_NOTHING],
    ['shelf_use', { entry: 'm3_insert', item: 'b' }, PLAN_USES_NOTHING]
  ])('%s writes nothing, and says so', async (name, input, words) => {
    const { call, shelf } = made({}, 'plan')
    expect(await call(name, input)).toEqual({ text: words, refused: true })
    expect(shelf.put).not.toHaveBeenCalled()
    expect(shelf.use).not.toHaveBeenCalled()
  })

  test('shelf, which only reads, still lists', async () => {
    expect((await made({}, 'plan').call('shelf')).refused).toBe(false)
  })
})

describe('shelf', () => {
  test('says each entry with its version, kind, line and the items that hold a copy of which version', async () => {
    const { call, shelf, on } = made()
    expect((await call('shelf')).text).toBe('- m3_insert v3, "M3 insert": Snippet of Example. Four holes. Copies: a has v3, b has v2.')
    expect(shelf.list).toHaveBeenCalledWith(project, on)
  })

  test("says an entry's problems, and one with no copy and no line", async () => {
    const { call } = made({ list: async () => ({ dir: '/s', entries: [row({ line: '', items: [], problems: ['It has no title.'] })] }) })
    expect((await call('shelf')).text).toBe('- m3_insert v3, "M3 insert": Snippet of Example. No item holds a copy. Problem: It has no title.')
  })

  test('says 120 characters of a longer line at most in a list, cut between two words', async () => {
    const { call } = made({ list: async () => ({ dir: '/s', entries: [row({ line: 'word '.repeat(200).trim(), items: [] })] }) })
    const said = /Snippet of Example\. (.*) No item/.exec((await call('shelf')).text)![1]!
    expect(said.length).toBeLessThanOrEqual(120)
    expect(said.length).toBeGreaterThan(100)
    expect(said).toMatch(/^(word )+word…$/)
  })

  /** Entries `e00`, `e01`, ..., each made a minute after the one before, none with a copy. */
  const many = (count: number): ShelfRow[] =>
    Array.from({ length: count }, (_, n) => row({ id: `e${String(n).padStart(2, '0')}`, name: `Entry ${n}`, line: '', items: [], madeAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString() }))
  const listing = (entries: ShelfRow[]) => made({ list: async () => ({ dir: '/s', entries }) })
  const ids = (text: string): string[] => [...text.matchAll(/^- (\S+) v/gm)].map((found) => found[1]!)

  test('lists the newest 50, and says how many more there are', async () => {
    const { text } = await listing(many(63)).call('shelf')
    expect(ids(text)).toHaveLength(50)
    expect(ids(text).slice(0, 2)).toEqual(['e62', 'e61'])
    expect(ids(text).at(-1)).toBe('e13')
    expect(text.endsWith('\n13 more, narrow the search.')).toBe(true)
    expect((await listing(many(50)).call('shelf')).text).not.toContain('more, narrow')
  })

  test('lists those with a copy in this project first, however old', async () => {
    const entries = many(60)
    entries[3] = { ...entries[3]!, items: [{ item: 'a', has: null }, { item: 'b', has: 1 }] }
    entries[59] = { ...entries[59]!, items: [{ item: 'a', has: null }] }
    expect(ids((await listing(entries).call('shelf')).text).slice(0, 3)).toEqual(['e03', 'e59', 'e58'])
  })

  test('with `query`, lists the entries that hold every word of it, the best match first', async () => {
    const at = (day: number): string => `2026-01-0${day}T00:00:00.000Z`
    const plain = { items: [], line: '' }
    const { call } = listing([
      row({ ...plain, id: 'bracket', name: 'Bracket', line: 'Holds a heat-set INSERT', madeAt: at(4) }),
      row({ ...plain, id: 'heat_set_insert', name: 'Heat-set insert', madeAt: at(1) }),
      row({ ...plain, id: 'insert_m4', name: 'M4', line: 'For heat setting', madeAt: at(2) }),
      row({ ...plain, id: 'switch', name: 'Switch', line: 'A toggle', madeAt: at(3) })
    ])
    expect(ids((await call('shelf', { query: ' Heat-set  insert ' })).text)).toEqual(['heat_set_insert', 'insert_m4', 'bracket'])
    expect(await call('shelf', { query: 'bearing' })).toEqual({ text: 'No entry matches "bearing".', refused: false })
    // The kind's and the toolkit's names are matched too, and equal matches go the newest first.
    expect(ids((await call('shelf', { query: 'snippet' })).text)).toEqual(['bracket', 'switch', 'insert_m4', 'heat_set_insert'])
    // A query of no word is none.
    expect(ids((await call('shelf', { query: ' - ' })).text)).toHaveLength(4)
  })

  test('with `query`, those with a copy in this project still come first, and the rest past 50 are counted', async () => {
    const entries = many(60)
    entries[1] = { ...entries[1]!, items: [{ item: 'a', has: 2 }] }
    const { text } = await listing(entries).call('shelf', { query: 'entry' })
    expect(ids(text)[0]).toBe('e01')
    expect(text.endsWith('\n10 more, narrow the search.')).toBe(true)
  })

  test('takes a query of 200 characters at most', () => {
    const tool = made().tools.find((one) => one.name === 'shelf')!
    expect(z.strictObject(tool.input).safeParse({ query: 'q'.repeat(200) }).success).toBe(true)
    expect(z.strictObject(tool.input).safeParse({ query: 'q'.repeat(201) }).success).toBe(false)
  })

  test('asked for one entry, says that one alone, with its whole line', async () => {
    const line = `${'word '.repeat(200)}end`
    const entries = [row({ line, items: [] }), row({ id: 'other', line: 'Another' })]
    const { call, shelf, on } = made({ list: vi.fn(async () => ({ dir: '/s', entries })) })
    expect(await call('shelf', { entry: 'm3_insert' })).toEqual({ text: `- m3_insert v3, "M3 insert": Snippet of Example. ${line}. No item holds a copy.`, refused: false })
    expect(shelf.list).toHaveBeenCalledWith(project, on)
  })

  test('lists a line of paragraphs and a list on one line, and says it with its breaks for one entry', async () => {
    const line = 'One\n\nTwo\n- a'
    const { call } = made({ list: async () => ({ dir: '/s', entries: [row({ line, items: [] })] }) })
    expect((await call('shelf')).text).toContain('Snippet of Example. One Two - a. No item')
    expect((await call('shelf', { entry: 'm3_insert' })).text).toBe('- m3_insert v3, "M3 insert": Snippet of Example.\n\nOne\n\nTwo\n- a\n\nNo item holds a copy.')
  })

  test('refuses an entry that is not on the shelf', async () => {
    expect(await made().call('shelf', { entry: 'nothing' })).toEqual({ text: 'There is no entry nothing on the shelf.', refused: true })
  })

  test('says how a line that is cut is read whole', () => {
    expect(made().tools.find((tool) => tool.name === 'shelf')!.description).toMatch(/…[^.]*`entry`/)
  })

  test('says that the shelf is empty', async () => {
    const { call } = made({ list: async () => ({ dir: '/s', entries: [] }) })
    expect((await call('shelf')).text).toBe('The shelf is empty.')
  })
})

describe('shelf_put', () => {
  const input = { item: 'a', folder: 'mine', id: 'm3_insert', name: 'M3 insert' }

  test('puts the folder and says which version it is now', async () => {
    const { call, shelf, on } = made()
    expect((await call('shelf_put', input)).text).toBe('a/mine is on the shelf as m3_insert v1, a Snippet.')
    expect(shelf.put).toHaveBeenCalledWith(project, input, on)
  })

  test('of a folder of the project, says it by its path from there', async () => {
    const { call, shelf, on } = made()
    const asked = { ...input, folder: 'shared/bolt', from: 'project' }
    expect((await call('shelf_put', asked)).text).toBe('shared/bolt is on the shelf as m3_insert v1, a Snippet.')
    expect(shelf.put).toHaveBeenCalledWith(project, asked, on)
  })

  test('says what the kind saw wrong with it', async () => {
    const { call } = made({ put: async () => ({ id: 'm3_insert', version: 2, kindName: 'Snippet', problems: ['It has no title.'], updated: false, marked: false }) })
    expect((await call('shelf_put', input)).text).toContain('Problem: It has no title.')
  })

  test('passes on `replaces`, and says in its description the one rule of updating from a copy', async () => {
    const { call, shelf, on, tools } = made()
    const asked = { ...input, replaces: 2 }
    await call('shelf_put', asked)
    expect(shelf.put).toHaveBeenCalledWith(project, asked, on)
    const words = tools.find((tool) => tool.name === 'shelf_put')!.description
    expect(words).toMatch(/replaces/)
    expect(words).toMatch(/\.shelf\.json/)
    expect(words).not.toMatch(/becomes its next version\. The person/)
  })

  test('refuses a `replaces` that is no whole version', async () => {
    const { tools } = made()
    const tool = tools.find((one) => one.name === 'shelf_put')!
    for (const replaces of [0, 1.5, '2']) expect(z.strictObject(tool.input).safeParse({ ...input, replaces }).success).toBe(false)
  })

  test('says that the folder it was put from is now that version, when it was marked', async () => {
    const { call } = made({ put: async () => ({ id: 'm3_insert', version: 3, kindName: 'Snippet', problems: [], updated: true, marked: true }) })
    expect((await call('shelf_put', { ...input, replaces: 2 })).text).toBe('a/mine is on the shelf as m3_insert v3, a Snippet. a/mine is now marked as a copy of v3.')
  })

  test('says that the folder could not be marked, when it was an update that could not', async () => {
    const { call } = made({ put: async () => ({ id: 'm3_insert', version: 3, kindName: 'Snippet', problems: [], updated: true, marked: false }) })
    expect((await call('shelf_put', { ...input, replaces: 2 })).text).toContain('could not be marked')
  })

  test('answers a refusal in its words', async () => {
    const { call } = made({ put: async () => Promise.reject(new Error('Example keeps nothing on the shelf.')) })
    expect(await call('shelf_put', input)).toEqual({ text: 'Example keeps nothing on the shelf.', refused: true })
  })
})

describe('shelf_use', () => {
  test('says where the copy is', async () => {
    const { call, shelf, on } = made()
    expect((await call('shelf_use', { entry: 'm3_insert', item: 'b' })).text).toBe('m3_insert v3 is in b/shelf/m3_insert.')
    expect(shelf.use).toHaveBeenCalledWith(project, { entry: 'm3_insert', item: 'b' }, on)
  })

  test('passes on `replace`, and says in its description that edits in a copy are not lost without it', async () => {
    const { call, shelf, on, tools } = made()
    await call('shelf_use', { entry: 'm3_insert', item: 'b', replace: true })
    expect(shelf.use).toHaveBeenCalledWith(project, { entry: 'm3_insert', item: 'b', replace: true }, on)
    const words = tools.find((tool) => tool.name === 'shelf_use')!.description
    expect(words).toMatch(/refused/)
    expect(words).toMatch(/replace: true/)
    expect(words).not.toMatch(/changes made in that copy are lost/)
  })

  test('says which version it took the place of', async () => {
    const { call } = made({ use: async () => ({ entry: 'm3_insert', item: 'b', folder: 'b/shelf/m3_insert', version: 3, replaced: 2 }) })
    expect((await call('shelf_use', { entry: 'm3_insert', item: 'b' })).text).toBe('m3_insert v3 is in b/shelf/m3_insert, in place of the copy of v2, whole.')
  })

  test('answers a refusal in its words', async () => {
    const { call } = made({ use: async () => Promise.reject(new Error('b/shelf/m3_insert is there and is not a copy of m3_insert')) })
    expect(await call('shelf_use', { entry: 'm3_insert', item: 'b' })).toEqual({ text: 'b/shelf/m3_insert is there and is not a copy of m3_insert', refused: true })
  })
})
