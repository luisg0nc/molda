import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RequirementCheckDef, Verdict } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { z } from 'zod'
import { MAX_ENTRY_TEXT, type EntryTurn } from '../../shared/brief'
import type { ItemState } from '../../shared/items'
import type { ProjectInfo } from '../../shared/project'
import { toolsOver } from '../../test/mcp'
import { BriefStore } from '../brief/store'
import { Links } from '../links'
import { Notices } from '../notices'
import { ProjectBook } from '../projectFile'
import type { PromptRow } from '../sessions/prompts'
import { type BriefToolDeps, type OfferedCheck, registerBriefTools } from './briefTools'
import { ToolRegistry } from './registry'
import { TOOL_TEXT_LIMIT } from './reply'

let root: string
let project: ProjectInfo
let book: ProjectBook
let brief: BriefStore
let links: Links
let mcp: Awaited<ReturnType<typeof toolsOver>>
let turn: EntryTurn | undefined
let prompts: PromptRow[]
/** What the checker was asked to run, and what it answers. */
let ran: Array<{ entry?: string; ms?: number }>
let found: Array<{ id: string; verdict: Verdict }>
let offered: OfferedCheck[]

const stored = (id: string) => ({ id, toolkit: 'kit', kind: 'note', folder: id })
const itemIds = (): string[] => book.get().items.map((item) => item.id)
const verdict = (words: string): Verdict => ({ state: 'passing', words, checkedAt: '2026-03-01T10:00:00.000Z' })

const check: RequirementCheckDef = {
  id: 'says-words',
  kind: 'note',
  name: 'Says words',
  description: 'The note holds these words.',
  input: { words: z.string().min(1) },
  run: async () => ({ state: 'passing', words: 'Yes' })
}

const person = { by: 'person' as const }
const onItem = (item: string) => ({ on: 'item' as const, item })

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-brief-tools-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0123456789ab', dir, name: 'lamp' }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['kit'], items: ['a', 'b', 'c'].map(stored), links: [] }))
  const notices = new Notices(() => {})
  book = await ProjectBook.open(project, { notices, loadedToolkits: () => ['kit'] })
  const open = (id: string): ProjectInfo | undefined => (id === project.id ? project : undefined)
  brief = new BriefStore({
    project: open,
    scopes: () => ({ items: new Set(itemIds()), links: new Set(book.get().links.map((link) => link.id)) }),
    notices
  })
  await brief.open(project)
  const items = async (): Promise<ItemState[]> =>
    book.get().items.map(({ id, toolkit, kind, frame }): ItemState => ({ id, toolkit, kind, kindName: 'Note', frame, placedWith: null, state: 'ready', views: [] }))
  links = new Links({ book: (id) => (id === project.id ? book : undefined), items, brief })
  turn = { prompt: 'u2', conversation: 'c1' }
  prompts = [
    { number: 12, id: 'u1', conversation: 'c1', text: 'before', at: 1 },
    { number: 13, id: 'u2', conversation: 'c1', text: 'now', at: 2 }
  ]
  ran = []
  found = []
  offered = [{ toolkit: 'kit', def: check }]
  const registry = new ToolRegistry()
  const deps: BriefToolDeps = {
    brief,
    links,
    checker: {
      run: async (_project, opts = {}) => (ran.push(opts), found.filter((one) => opts.entry === undefined || one.id === opts.entry))
    },
    scopes: () => ({ items: new Set(itemIds()), links: new Set(book.get().links.map((link) => link.id)) }),
    linkList: () => book.get().links,
    itemKind: (_project, id) => book.get().items.find((item) => item.id === id),
    checks: () => offered,
    turnNow: () => turn,
    prompts: async () => prompts
  }
  registerBriefTools(registry, deps)
  mcp = await toolsOver({ project: open, registry, instructions: () => 'about' }, project.id)
})

afterEach(async () => {
  await mcp.close()
  await brief.writing()
  rmSync(root, { recursive: true, force: true })
})

const call = (name: string, args: Record<string, unknown> = {}): Promise<string> => mcp.call(name, args)
const refusal = async (name: string, args: Record<string, unknown>): Promise<string> => {
  const result = await mcp.result(name, args)
  expect(result.isError).toBe(true)
  return (result.content as Array<{ text: string }>)[0].text
}
const addLink = () => call('link_add', { a: 'a', b: 'b', says: 'sits in' })

test('they are the brief, its entries, the question, the links and the checks', async () => {
  expect((await mcp.list()).map((tool) => tool.name)).toEqual(['brief', 'brief_check', 'entry_add', 'entry_edit', 'entry_remove', 'link_add', 'link_edit', 'link_remove', 'question_close'])
})

describe('brief', () => {
  test('says when there are none', async () => {
    expect(await call('brief')).toBe('The brief has no entries.')
    expect(await call('brief', { scope: 'a' })).toBe('No entries match.')
  })

  test('is one line an entry, with who wrote it and in which prompt', async () => {
    await brief.add(project.id, { kind: 'words', scope: { on: 'project' }, text: 'A lamp\nfor the desk' }, person)
    await brief.add(project.id, { kind: 'decision', scope: onItem('a'), text: 'Matte' }, { by: 'agent', turn })
    await brief.add(project.id, { kind: 'decision', scope: onItem('a'), text: 'Black' }, { by: 'agent', turn: { prompt: 'gone', conversation: 'c1' } })
    expect((await call('brief')).split('\n')).toEqual([
      'E1 words on project, by the person: "A lamp\\nfor the desk"',
      'E2 decision on a, by you, prompt 13: "Matte"',
      'E3 decision on a, by you: "Black"'
    ])
  })

  test("says a check and its verdict, a question's options, state and answer, and a reference's file", async () => {
    await addLink()
    await brief.add(project.id, { kind: 'requirement', scope: { on: 'link', link: 'a-b' }, text: 'Meet', check: { test: 'lines-up', a: 'a/face', b: 'b/face', mm: 0.3 } }, person)
    await brief.setVerdict(project.id, 'E1', verdict('Passing, 0.12 mm'))
    await brief.add(project.id, { kind: 'requirement', scope: onItem('a'), text: 'Says milk', check: { test: 'toolkit', toolkit: 'kit', check: 'says-words', params: { words: 'milk' } } }, person)
    await brief.add(project.id, { kind: 'question', scope: onItem('a'), text: 'a: Which?', options: ['One', 'Two'], multi: true }, { by: 'agent' })
    const asked = await brief.add(project.id, { kind: 'question', scope: onItem('a'), text: 'a: Then?', options: ['One', 'Two'] }, { by: 'agent' })
    brief.answer(project.id, asked.id, 'Two', 'list', true)
    await brief.add(project.id, { kind: 'reference', scope: onItem('b'), text: 'photo.png', reference: { file: 'brief/files/abc-photo.png', name: 'photo.png', type: 'image', bytes: 3 } }, person)
    expect((await call('brief')).split('\n')).toEqual([
      'E1 requirement on a-b, by the person: "Meet" Check: lines-up a/face b/face within 0.3 mm. Passing, 0.12 mm',
      'E2 requirement on a, by the person: "Says milk" Check: kit_says-words {"words":"milk"}. Not checked yet',
      'E3 question on a, by you: "a: Which?" Options: "One", "Two" (any number of them). Open.',
      'E4 question on a, by you: "a: Then?" Options: "One", "Two". Answered: "Two".',
      'E5 reference on b, by the person: "photo.png" File: .molda/brief/files/abc-photo.png'
    ])
  })

  test('takes a scope, a kind, open and an id', async () => {
    await addLink()
    await brief.add(project.id, { kind: 'words', scope: { on: 'project' }, text: 'one' }, person)
    await brief.add(project.id, { kind: 'decision', scope: onItem('a'), text: 'two' }, person)
    await brief.add(project.id, { kind: 'decision', scope: { on: 'link', link: 'a-b' }, text: 'three' }, person)
    await brief.add(project.id, { kind: 'question', scope: onItem('a'), text: 'a: four?', options: ['x', 'y'] }, { by: 'agent' })
    const ids = async (args: Record<string, unknown>): Promise<string[]> => (await call('brief', args)).split('\n').map((line) => line.split(' ')[0])
    expect(await ids({ scope: 'project' })).toEqual(['E1'])
    expect(await ids({ scope: 'a' })).toEqual(['E2', 'E4'])
    expect(await ids({ scope: 'a-b' })).toEqual(['E3'])
    expect(await ids({ kind: 'decision' })).toEqual(['E2', 'E3'])
    expect(await ids({ open: true })).toEqual(['E4'])
    expect(await ids({ id: 'E2' })).toEqual(['E2'])
    expect(await refusal('brief', { id: 'E9' })).toBe('There is no entry "E9".')
    expect(await refusal('brief', { scope: 'nothing' })).toBe('There is no item or link "nothing": scope is `project`, an item\'s id or a link\'s id.')
  })

  test('the entries of something that has gone are still listed under its id', async () => {
    await brief.add(project.id, { kind: 'decision', scope: onItem('c'), text: 'two' }, person)
    await book.change((file) => ({ ...file, items: file.items.filter((item) => item.id !== 'c') }))
    expect(await call('brief', { scope: 'c' })).toBe('E1 decision on c (gone), by the person: "two"')
  })

  test('with 2000 entries it fits, gives the newest and says how many are left out', async () => {
    const writes: Array<Promise<unknown>> = []
    for (let n = 0; n < 2000; n++) writes.push(brief.put(project.id, { kind: 'decision', scope: onItem('a'), text: 'x'.repeat(100) }, person).written)
    await Promise.all(writes)
    const said = await call('brief')
    expect(said.length).toBeLessThanOrEqual(TOOL_TEXT_LIMIT)
    const lines = said.split('\n')
    const left = /^(\d+) older ones are left out: ask for one scope or kind\.$/.exec(lines[0])
    expect(left).not.toBeNull()
    expect(Number(left![1]) + lines.length - 1).toBe(2000)
    expect(lines.at(-1)).toMatch(/^E2000 /)
    expect(said).not.toContain('(cut:')
  }, 60_000)

  test('one entry as long as any may be does not push the others of a call past the limit', async () => {
    await brief.add(project.id, { kind: 'requirement', scope: onItem('a'), text: '"'.repeat(MAX_ENTRY_TEXT), check: { test: 'toolkit', toolkit: 'kit', check: 'says-words', params: { words: 'y'.repeat(9000) } } }, person)
    const said = await call('brief')
    expect(said.length).toBeLessThanOrEqual(TOOL_TEXT_LIMIT)
    expect(said).toContain('Not checked yet')
  })

  test('says how many entries of a newer MOLDA are kept', async () => {
    mkdirSync(join(project.dir, '.molda'), { recursive: true })
    writeFileSync(join(project.dir, '.molda', 'brief.json'), JSON.stringify({ format: 1, next: 3, seq: 0, entries: [{ id: 'E1', kind: 'sketch' }, { id: 'E2', kind: 'sketch' }] }))
    await brief.open(project)
    expect(await call('brief')).toBe('2 entries of a newer MOLDA are kept, not shown.')
  })

  test('says why each other entry is kept: an id twice and a broken field are no newer MOLDA', async () => {
    mkdirSync(join(project.dir, '.molda'), { recursive: true })
    const sketch = { id: 'E1', kind: 'sketch' }
    const broken = { id: 'E2', kind: 'decision', scope: { on: 'project' } }
    const one = { id: 'E3', kind: 'decision', scope: { on: 'project' }, text: 'x', by: 'person', at: '2026-01-01T10:00:00.000Z', seq: 1 }
    writeFileSync(join(project.dir, '.molda', 'brief.json'), JSON.stringify({ format: 1, next: 4, seq: 1, entries: [sketch, broken, one, one] }))
    await brief.open(project)
    const said = await call('brief')
    expect(said).toContain('E3 appears twice in brief.json; the second is kept as it is and not shown.')
    expect(said).toContain('1 entry of a newer MOLDA is kept, not shown.')
    expect(said).toContain('1 entry that MOLDA cannot read is kept as it is, not shown.')
  })

  test('a brief that is not read says why', async () => {
    mkdirSync(join(project.dir, '.molda'), { recursive: true })
    writeFileSync(join(project.dir, '.molda', 'brief.json'), JSON.stringify({ format: 2 }))
    await brief.open(project)
    expect(await refusal('brief', {})).toContain('brief.json was written by a newer MOLDA (format 2).')
  })
})

describe('entry_add', () => {
  test("writes Claude's entry, stamped with the prompt it is in", async () => {
    expect(await call('entry_add', { kind: 'decision', scope: 'a', text: 'Matte' })).toBe('E1 decision on a, by you, prompt 13: "Matte"')
    expect(brief.list(project.id)[0]).toMatchObject({ by: 'agent', turn, scope: onItem('a') })
    expect(ran).toEqual([])
  })

  test('on the project and on a link', async () => {
    await addLink()
    await call('entry_add', { kind: 'requirement', scope: 'project', text: 'Small' })
    await call('entry_add', { kind: 'reference', scope: 'a-b', text: 'The datasheet, page 4' })
    expect(brief.list(project.id).map((entry) => entry.scope)).toEqual([{ on: 'project' }, { on: 'link', link: 'a-b' }])
  })

  test("reads a question's scope from its text when none is given, and needs one for any other kind", async () => {
    await call('entry_add', { kind: 'question', text: 'b: Which way up?', options: ['Up', 'Down'], multi: true })
    await call('entry_add', { kind: 'question', text: 'Which colour?', options: ['Black', 'White'] })
    expect(brief.list(project.id).map((entry) => [entry.scope, entry.question?.multi])).toEqual([[onItem('b'), true], [{ on: 'project' }, false]])
    expect(await refusal('entry_add', { kind: 'decision', text: 'Matte' })).toBe("A decision needs a scope: `project`, an item's id or a link's id.")
  })

  test("is refused in the brief's words: no kind of the person's, a scope that is not there, a question with one option", async () => {
    await expect(refusal('entry_add', { kind: 'words', scope: 'a', text: 'x' })).resolves.toContain('kind')
    expect(await refusal('entry_add', { kind: 'decision', scope: 'nothing', text: 'x' })).toBe('There is no item or link "nothing": scope is `project`, an item\'s id or a link\'s id.')
    expect(await refusal('entry_add', { kind: 'question', scope: 'a', text: 'x?', options: ['one'] })).toBe('A question needs 2 to 6 options, each 1 to 80 characters.')
    expect(await refusal('entry_add', { kind: 'decision', scope: 'a', text: 'x', check: { check: 'kit_says-words', params: { words: 'x' } } })).toBe('Only a requirement has a check.')
    expect(brief.list(project.id)).toEqual([])
  })

  test('a link check takes its usual mm, runs for 20 s at most and says the verdict', async () => {
    await addLink()
    found = [{ id: 'E1', verdict: verdict('Passing, 0.12 mm') }]
    const said = await call('entry_add', { kind: 'requirement', scope: 'a-b', text: 'Meet', check: { test: 'lines-up', a: 'a/face', b: 'b/face' } })
    expect(said.split('\n')[1]).toBe('Checked: Passing, 0.12 mm')
    await call('entry_add', { kind: 'requirement', scope: 'a-b', text: 'Fit', check: { test: 'fits-inside', a: 'b/face', b: 'a' } })
    await call('entry_add', { kind: 'requirement', scope: 'a-b', text: 'Apart', check: { test: 'clearance', a: 'a', b: 'b', mm: 2 } })
    expect(brief.list(project.id).map((entry) => entry.check)).toEqual([
      { test: 'lines-up', a: 'a/face', b: 'b/face', mm: 0.3 },
      { test: 'fits-inside', a: 'b/face', b: 'a', mm: 0 },
      { test: 'clearance', a: 'a', b: 'b', mm: 2 }
    ])
    expect(ran).toEqual([{ entry: 'E1', ms: 20_000 }, { entry: 'E2', ms: 20_000 }, { entry: 'E3', ms: 20_000 }])
  })

  test("refuses a clearance with no mm, and refs that are not of the link's two items", async () => {
    await addLink()
    const apart = { kind: 'requirement', scope: 'a-b', text: 'Apart' }
    expect(await refusal('entry_add', { ...apart, check: { test: 'clearance', a: 'a', b: 'b' } })).toBe('A clearance needs mm: the least distance asked for.')
    expect(await refusal('entry_add', { ...apart, check: { test: 'clearance', a: 'a', b: 'c', mm: 1 } })).toBe('A check on the link a-b names a ref of a and a ref of b.')
    expect(brief.list(project.id)).toEqual([])
  })

  test("takes a toolkit's check by the name project lists it by", async () => {
    await call('entry_add', { kind: 'requirement', scope: 'a', text: 'Says milk', check: { check: 'kit_says-words', params: { words: 'milk' } } })
    expect(brief.list(project.id)[0].check).toEqual({ test: 'toolkit', toolkit: 'kit', check: 'says-words', params: { words: 'milk' } })
    expect(ran).toEqual([{ entry: 'E1', ms: 20_000 }])
  })

  test("refuses params that do not fit with zod's issue, a name no check has, and another kind's check", async () => {
    const add = { kind: 'requirement', scope: 'a', text: 'Says milk' }
    expect(await refusal('entry_add', { ...add, check: { check: 'kit_says-words', params: { words: 3 } } })).toMatch(/^The params of kit_says-words do not fit: words: .*expected string/)
    expect(await refusal('entry_add', { ...add, check: { check: 'kit_says-words', params: { words: 'x', more: 1 } } })).toMatch(/do not fit: .*more/)
    expect(await refusal('entry_add', { ...add, check: { check: 'kit_other', params: {} } })).toBe('There is no check "kit_other" for a. For it: kit_says-words.')
    offered = [{ toolkit: 'kit', def: { ...check, kind: 'sheet' } }]
    expect(await refusal('entry_add', { ...add, check: { check: 'kit_says-words', params: { words: 'x' } } })).toBe('There is no check "kit_says-words" for a. It has none.')
    expect(brief.list(project.id)).toEqual([])
  })

  test("refuses a toolkit's check on a link", async () => {
    await addLink()
    expect(await refusal('entry_add', { kind: 'requirement', scope: 'a-b', text: 'x', check: { check: 'kit_says-words', params: { words: 'x' } } })).toBe("A toolkit's check goes on an item's requirement.")
  })
})

describe('entry_edit and entry_remove', () => {
  test("change Claude's own, stamped with the prompt, and a changed check runs again", async () => {
    await addLink()
    await call('entry_add', { kind: 'requirement', scope: 'a-b', text: 'Meet' })
    turn = { prompt: 'u1', conversation: 'c1' }
    found = [{ id: 'E1', verdict: verdict('Passing, 0.00 mm') }]
    const said = await call('entry_edit', { id: 'E1', text: 'Meet well', check: { test: 'lines-up', a: 'a/face', b: 'b/face', mm: 1 } })
    expect(said.split('\n')).toEqual([expect.stringMatching(/^E1 requirement on a-b, by you, prompt 12: "Meet well" Check: lines-up a\/face b\/face within 1 mm\./), 'Checked: Passing, 0.00 mm'])
    expect(brief.list(project.id)[0].was?.map((one) => one.text)).toEqual(['Meet'])
    ran = []
    await call('entry_edit', { id: 'E1', text: 'Meet better' })
    expect(ran).toEqual([])
    expect(await call('entry_remove', { id: 'E1' })).toBe('Removed E1.')
    expect(brief.list(project.id)).toEqual([])
  })

  test("the person's entry is refused in words, and one they made theirs", async () => {
    await brief.add(project.id, { kind: 'decision', scope: onItem('a'), text: 'Matte' }, person)
    const words = "E1 is the person's: Claude never changes the person's entries. Add one of your own, or ask them."
    expect(await refusal('entry_edit', { id: 'E1', text: 'Gloss' })).toBe(words)
    expect(await refusal('entry_remove', { id: 'E1' })).toBe(words)
    await brief.add(project.id, { kind: 'decision', scope: onItem('a'), text: 'Thin' }, { by: 'agent' })
    await brief.adopt(project.id, 'E2')
    expect(await refusal('entry_edit', { id: 'E2', text: 'Thick' })).toBe('E2 was yours and the person made it theirs.')
    expect(brief.list(project.id).map((entry) => entry.text)).toEqual(['Matte', 'Thin'])
  })

  test('an entry that is not there, and an edit that says nothing, are refused', async () => {
    expect(await refusal('entry_edit', { id: 'E4', text: 'x' })).toBe('There is no entry "E4".')
    expect(await refusal('entry_edit', { id: 'E4' })).toBe('Give the text, the check or both.')
  })
})

describe('question_close', () => {
  const ask = () => call('entry_add', { kind: 'question', scope: 'a', text: 'a: Which?', options: ['One', 'Two'] })

  test('with an answer, records what the person said in their own words', async () => {
    await ask()
    expect(await call('question_close', { id: 'E1', answer: 'The second, painted' })).toBe('E1 is answered: "The second, painted".')
    expect(brief.list(project.id)[0].question).toMatchObject({ state: 'answered', answer: 'The second, painted', where: 'agent' })
    // The agent has it: no prompt tells it again.
    expect(brief.takeNews(project.id).answered).toEqual([])
    expect(await refusal('question_close', { id: 'E1', answer: 'One' })).toBe('Already answered in the chat: "The second, painted".')
  })

  test('without one, Claude drops its own question', async () => {
    await ask()
    expect(await call('question_close', { id: 'E1' })).toBe('E1 is dropped: it waits for no answer.')
    expect(brief.list(project.id)[0].question?.state).toBe('dropped')
  })

  test("a question of the person's is not Claude's to drop, and no other entry is closed", async () => {
    // One a folder brought over, which is the person's.
    await brief.put(project.id, { kind: 'question', scope: onItem('a'), text: 'a: Which?', options: ['One', 'Two'] }, person, 'example').written
    expect(await refusal('question_close', { id: 'E1' })).toBe("E1 is the person's: Claude never changes the person's entries. Add one of your own, or ask them.")
    await call('entry_add', { kind: 'decision', scope: 'a', text: 'x' })
    expect(await refusal('question_close', { id: 'E2' })).toBe('E2 is not a question: only a question is answered or dropped.')
  })
})

describe('the links', () => {
  test('are made, said anew and removed', async () => {
    expect(await addLink()).toBe('Linked a-b: a sits in b.')
    expect(await call('link_add', { a: 'a', b: 'c', says: 'holds', id: 'clamp' })).toBe('Linked clamp: a holds c.')
    expect(await call('link_edit', { id: 'a-b', says: 'slides in' })).toBe('The link a-b says: a slides in b.')
    expect(await call('link_remove', { id: 'a-b' })).toBe('Removed the link a-b.')
    expect(book.get().links.map((link) => link.id)).toEqual(['clamp'])
  })

  test("are Claude's when Claude makes them or says nobody's anew", async () => {
    await addLink()
    expect(book.get().links[0].by).toBe('agent')
    await book.change((file) => ({ ...file, links: file.links.map(({ by: _by, ...link }) => link) }))
    await call('link_edit', { id: 'a-b', says: 'slides in' })
    expect(book.get().links[0].by).toBe('agent')
  })

  test("of the person's are neither said anew nor removed by Claude, which is told to ask them", async () => {
    await addLink()
    await links.edit(project, 'a-b', 'slides in', person)
    expect(await refusal('link_edit', { id: 'a-b', says: 'holds' })).toBe("The link a-b is the person's: you cannot change its words, so ask them to.")
    expect(await refusal('link_remove', { id: 'a-b' })).toBe("The link a-b is the person's: you cannot remove it, so ask them to.")
    expect(book.get().links).toMatchObject([{ id: 'a-b', says: 'slides in', by: 'person' }])
  })

  test.each<[string, string, Record<string, unknown>]>([
    ['an end of a link', 'link_edit', { id: 'a-b', says: 'holds', a: 'c' }],
    ['the other end', 'link_edit', { id: 'a-b', says: 'holds', b: 'c' }],
    ['who made a link it says anew', 'link_edit', { id: 'a-b', says: 'holds', by: 'person' }],
    ['who made a link it makes', 'link_add', { a: 'a', b: 'c', says: 'holds', by: 'person' }]
  ])('take from Claude no %s', async (_what, tool, args) => {
    await addLink()
    const before = book.get().links
    expect((await mcp.result(tool, args)).isError).toBe(true)
    expect(book.get().links).toEqual(before)
  })

  test("what Links refuses is said in its words, the person's entries on a link first among them", async () => {
    await addLink()
    await brief.add(project.id, { kind: 'decision', scope: { on: 'link', link: 'a-b' }, text: 'x' }, person)
    expect(await refusal('link_remove', { id: 'a-b' })).toBe("The link a-b has 1 entry of the person's: ask them before it goes.")
    expect(await refusal('link_add', { a: 'a', b: 'nothing', says: 'holds' })).toBe('nothing is not in this project.')
    expect(book.get().links).toHaveLength(1)
  })
})

describe('brief_check', () => {
  const checked = () => call('entry_add', { kind: 'requirement', scope: 'a', text: 'Says milk', check: { check: 'kit_says-words', params: { words: 'milk' } } })

  test('runs all, or one, waits 60 s at most and says each verdict', async () => {
    await checked()
    await checked()
    ran = []
    found = [{ id: 'E1', verdict: verdict('Yes') }, { id: 'E2', verdict: verdict('No') }]
    expect((await call('brief_check')).split('\n')).toEqual(['E1 on a: Yes', 'E2 on a: No'])
    expect(await call('brief_check', { id: 'E2' })).toBe('E2 on a: No')
    expect(ran).toEqual([{ ms: 60_000 }, { entry: 'E2', ms: 60_000 }])
  })

  test('with nothing to check it says so, and an id with no check is refused', async () => {
    expect(await call('brief_check')).toBe('No requirement has a check.')
    await call('entry_add', { kind: 'decision', scope: 'a', text: 'x' })
    expect(await refusal('brief_check', { id: 'E1' })).toBe('E1 has no check.')
    expect(await refusal('brief_check', { id: 'E7' })).toBe('There is no entry "E7".')
    expect(ran).toEqual([])
  })
})
