import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RequirementCheckDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, type Mock, test, vi } from 'vitest'
import { z } from 'zod'
import type { Entry } from '../../shared/brief'
import type { ItemState } from '../../shared/items'
import type { LinkState } from '../../shared/links'
import type { ProjectInfo } from '../../shared/project'
import { Links } from '../links'
import { Notices } from '../notices'
import { ProjectBook } from '../projectFile'
import { type BriefDesk, briefDesk, type BriefDeskDeps } from './desk'
import { BriefStore } from './store'

let root: string
let project: ProjectInfo
let book: ProjectBook
let brief: BriefStore
let desk: BriefDesk
let soon: Mock<BriefDeskDeps['checker']['soon']>
let run: Mock<BriefDeskDeps['checker']['run']>
let answer: Mock<BriefDeskDeps['questions']['answer']>
let itemsChanged: () => void
let known: string[]

const offered = (check: string, kind: string, input: RequirementCheckDef['input']) => {
  const def: RequirementCheckDef = { id: check, kind, name: check, description: 'A fixture', input, run: async () => ({ state: 'passing', words: 'Passing' }) }
  return { toolkit: 'kit', def }
}
const stored = (id: string) => ({ id, toolkit: 'kit', kind: 'note', folder: id })
const scopes = () => ({ items: new Set(book.get().items.map((item) => item.id)), links: new Set(book.get().links.map((link) => link.id)) })

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-brief-desk-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0123456789ab', dir, name: 'lamp' }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['kit'], items: ['a', 'b', 'c'].map(stored), links: [] }))
  const notices = new Notices(() => {})
  book = await ProjectBook.open(project, { notices, loadedToolkits: () => ['kit'] })
  const open = (id: string): ProjectInfo | undefined => (id === project.id ? project : undefined)
  brief = new BriefStore({ project: open, scopes, notices })
  await brief.open(project)
  const items = async (): Promise<ItemState[]> =>
    book.get().items.map(({ id, toolkit, kind, frame }): ItemState => ({ id, toolkit, kind, kindName: 'Note', frame, placedWith: null, state: 'ready', views: [] }))
  soon = vi.fn<BriefDeskDeps['checker']['soon']>()
  run = vi.fn<BriefDeskDeps['checker']['run']>(async () => [])
  answer = vi.fn<BriefDeskDeps['questions']['answer']>(async () => ({ ok: false, refusal: 'asked' }))
  known = []
  desk = briefDesk({
    project: open,
    openProject: () => project,
    knownDirs: () => known,
    brief,
    links: new Links({ book: (id) => (id === project.id ? book : undefined), items, brief }),
    linkList: () => book.get().links,
    scopes,
    checker: { soon, run },
    itemKind: (_project, item) => book.get().items.find((one) => one.id === item),
    checks: () => [offered('near', 'note', { a: z.string() }), offered('of-another', 'card', {})],
    questions: { answer, chosen: (sessionId, requestId) => ({ [`${sessionId} ${requestId}`]: 'One' }) },
    items: { onChange: (fn) => ((itemsChanged = fn), () => {}) }
  })
})

afterEach(async () => {
  await brief.writing()
  rmSync(root, { recursive: true, force: true })
})

const id = (): string => project.id

describe("the window's calls on the brief", () => {
  test("add the person's entry, whatever the window says of who wrote it", async () => {
    const added = await desk.add(id(), { kind: 'decision', scope: { on: 'item', item: 'a' }, text: 'Matte', by: 'agent', id: 'E9', turn: { prompt: 'x' } } as never)
    expect(added).toMatchObject({ id: 'E1', by: 'person', text: 'Matte' })
    expect(added.turn).toBeUndefined()
    expect(desk.list(id())).toEqual([added])
    expect(soon).not.toHaveBeenCalled()
    expect(desk.list('p000000000000')).toEqual([])
    await expect(desk.add('p000000000000', { kind: 'words', scope: { on: 'project' }, text: 'x' })).rejects.toThrow('That project is not open')
  })

  test("add a requirement with a toolkit's check of the item's kind, which then runs", async () => {
    const check = { test: 'toolkit' as const, toolkit: 'kit', check: 'near', params: { a: 'a/lid' } }
    const added = await desk.add(id(), { kind: 'requirement', scope: { on: 'item', item: 'a' }, text: 'Near', check })
    expect(added).toMatchObject({ by: 'person', check })
    expect(soon).toHaveBeenLastCalledWith(project, { entry: added.id })
  })

  test.each<[string, { toolkit?: string; check?: string; params?: Record<string, unknown> }, string]>([
    ['that is none', { check: 'nothing' }, 'There is no check "nothing" for a.'],
    ['of another kind', { check: 'of-another', params: {} }, 'There is no check "of-another" for a.'],
    ["of another toolkit than the item's", { toolkit: 'other' }, 'There is no check "near" for a.'],
    ['whose params do not fit', { params: { a: 2 } }, 'The params of near do not fit: a: '],
    ['with a param its input does not name', { params: { a: 'a/lid', b: 1 } }, 'The params of near do not fit: ']
  ])("add no entry with a toolkit's check %s, and say why", async (_what, change, why) => {
    const check = { test: 'toolkit' as const, toolkit: 'kit', check: 'near', params: { a: 'a/lid' }, ...change }
    await expect(desk.add(id(), { kind: 'requirement', scope: { on: 'item', item: 'a' }, text: 'Near', check })).rejects.toThrow(why)
    expect(desk.list(id())).toEqual([])
  })

  test.each(['question', 'reference', 'sketch', undefined])('add no entry of kind %s', async (kind) => {
    await expect(desk.add(id(), { kind, scope: { on: 'project' }, text: 'x', options: ['a', 'b'] } as never)).rejects.toThrow("The window adds your words, a requirement or a decision.")
    expect(desk.list(id())).toEqual([])
  })

  test('run the check of a requirement added or edited, and hold its refs to the link', async () => {
    await desk.addLink(id(), { a: 'a', b: 'b', says: 'sits in' })
    const scope = { on: 'link' as const, link: 'a-b' }
    await expect(desk.add(id(), { kind: 'requirement', scope, text: 'x', check: { test: 'clearance', a: 'a', b: 'c', mm: 1 } })).rejects.toThrow('A check on the link a-b names a ref of a and a ref of b.')
    await desk.add(id(), { kind: 'requirement', scope, text: 'x', check: { test: 'clearance', a: 'a', b: 'b', mm: 1 } })
    expect(soon).toHaveBeenLastCalledWith(project, { entry: 'E1' })
    await expect(desk.edit(id(), 'E1', { check: { test: 'clearance', a: 'c', b: 'b', mm: 1 } })).rejects.toThrow('A check on the link a-b names')
    soon.mockClear()
    await desk.edit(id(), 'E1', { text: 'y' })
    expect(soon).not.toHaveBeenCalled()
    await desk.edit(id(), 'E1', { check: { test: 'clearance', a: 'a', b: 'b', mm: 2 } })
    expect(soon).toHaveBeenCalledWith(project, { entry: 'E1' })
    expect((await desk.edit(id(), 'E1', { check: null })).check).toBeUndefined()
  })

  test("move or remove Claude's question without taking it over, and make another entry of Claude's theirs", async () => {
    await brief.add(id(), { kind: 'question', scope: { on: 'project' }, text: 'Which?', options: ['One', 'Two'] }, { by: 'agent' })
    const moved = await desk.move(id(), 'E1', { on: 'item', item: 'b' })
    expect(moved).toMatchObject({ by: 'agent', text: 'Which?', scope: { on: 'item', item: 'b' } })
    await expect(desk.edit(id(), 'E1', { text: 'Other?' })).rejects.toThrow("E1 is Claude's question: answer it, move it or remove it.")
    await expect(desk.adopt(id(), 'E1')).rejects.toThrow("E1 is a question, which stays Claude's")
    await desk.remove(id(), 'E1')
    await brief.add(id(), { kind: 'decision', scope: { on: 'project' }, text: 'Matte' }, { by: 'agent' })
    expect((await desk.adopt(id(), 'E2')).by).toBe('person')
    await desk.remove(id(), 'E2')
    expect(desk.list(id())).toEqual([])
    expect(desk.state(id())).toEqual({ kept: 0, refusal: null })
  })

  test('answer by the folder of the open project or of a known one, and of no other', async () => {
    known = ['/work/other']
    await desk.answer(project.dir, 'E1', 'One')
    await desk.answer('/work/other', 'E1', 'One')
    expect(answer.mock.calls).toEqual([[project.dir, 'E1', 'One'], ['/work/other', 'E1', 'One']])
    expect(await desk.answer('/work/elsewhere', 'E1', 'One')).toEqual({ ok: false, refusal: 'MOLDA knows no project in that folder.' })
    expect(await desk.answer(project.dir, 'E1', undefined as never)).toEqual({ ok: false, refusal: 'An answer says something.' })
    expect(answer).toHaveBeenCalledTimes(2)
  })

  test('say which answers a list has given to a request that waits', () => {
    expect(desk.chosen('s1', 'r1')).toEqual({ 's1 r1': 'One' })
  })

  test('check again runs every check, for 60 s at most', async () => {
    await desk.checkAgain(id())
    expect(run).toHaveBeenCalledWith(project, { ms: 60_000 })
  })
})

describe('references dropped on the window', () => {
  const file = (name: string, text = name): string => {
    const path = join(root, name)
    writeFileSync(path, text)
    return path
  }
  const copies = (): string[] => {
    const dir = join(project.dir, '.molda', 'brief', 'files')
    return existsSync(dir) ? readdirSync(dir) : []
  }

  test("are copied into the project, each with an entry of the person's", async () => {
    const added = await desk.addReferences(id(), { on: 'item', item: 'a' }, [file('photo.png'), file('sheet.pdf')])
    expect(added.map((entry) => [entry.kind, entry.by, entry.text, entry.reference?.type])).toEqual([['reference', 'person', 'photo.png', 'image'], ['reference', 'person', 'sheet.pdf', 'pdf']])
    expect(copies()).toHaveLength(2)
  })

  // Some computers take names that differ only in capitals for one file, so no new pair of them is made.
  test('the same bytes under a name that differs only in capitals take the copy that is there, by its name as written', async () => {
    const [first] = await desk.addReferences(id(), { on: 'project' }, [file('Photo.png', 'bytes')])
    const [second] = await desk.addReferences(id(), { on: 'project' }, [file('photo.png', 'bytes')])
    expect(second!.reference).toMatchObject({ file: first!.reference!.file, name: 'photo.png' })
    expect(copies()).toEqual([expect.stringMatching(/-Photo\.png$/)])
  })

  test('an add that fails leaves a copy that another entry names in other capitals', async () => {
    const add = brief.add.bind(brief)
    const spy = vi.spyOn(brief, 'add').mockImplementationOnce(async (projectId, wanted, who) => {
      // Another entry came to name the same file in other capitals while this one was being added, and this one fails.
      const reference = wanted.reference!
      await add(projectId, { ...wanted, reference: { ...reference, file: reference.file.toLowerCase() } }, who)
      throw new Error('The entry was not added.')
    })
    await expect(desk.addReferences(id(), { on: 'project' }, [file('Photo.png', 'bytes')])).rejects.toThrow('The entry was not added.')
    spy.mockRestore()
    expect(copies()).toEqual([expect.stringMatching(/-Photo\.png$/)])
  })

  test('one that is refused is said, and the others are kept', async () => {
    await expect(desk.addReferences(id(), { on: 'project' }, [file('photo.png'), file('notes.txt')])).rejects.toThrow('Only photos, PDFs and STEP files are references: notes.txt is none.')
    expect(desk.list(id()).map((entry) => entry.text)).toEqual(['photo.png'])
  })

  test('a scope that is not there copies nothing', async () => {
    await expect(desk.addReferences(id(), { on: 'item', item: 'z' }, [file('photo.png')])).rejects.toThrow('There is no item "z" in this project.')
    expect(copies()).toEqual([])
  })

  test('more than 256 MB in one drop copies nothing', async () => {
    const big = [1, 2, 3, 4, 5].map((n) => {
      const path = file(`part${n}.pdf`)
      // A sparse file: its size, and none of the disk.
      truncateSync(path, 60 * 1024 * 1024)
      return path
    })
    await expect(desk.addReferences(id(), { on: 'project' }, big)).rejects.toThrow('The files of one drop are at most 256 MB together.')
    expect(copies()).toEqual([])
  })

  test('what is not a list of paths is refused', async () => {
    await expect(desk.addReferences(id(), { on: 'project' }, [3] as never)).rejects.toThrow('A drop is a list of files.')
    await expect(desk.addReferences(id(), { on: 'project' }, ['photo.png'])).rejects.toThrow('A drop is a list of files.')
  })
})

describe("the window's calls on the links", () => {
  test("make and say anew as the person, whatever the window says of who it is", async () => {
    await desk.addLink(id(), { a: 'a', b: 'b', says: 'sits in', by: 'agent' } as never)
    expect(book.get().links[0].by).toBe('person')
    await book.change((file) => ({ ...file, links: file.links.map((link) => ({ ...link, by: 'agent' as const })) }))
    await desk.editLink(id(), 'a-b', 'holds')
    expect(book.get().links[0].by).toBe('person')
  })

  test("make, say anew, count and remove, the person's removal taking the entries", async () => {
    const made = await desk.addLink(id(), { a: 'a', b: 'b', says: 'sits in', id: 'chosen' } as never)
    expect(made.id).toBe('a-b')
    expect((await desk.editLink(id(), 'a-b', 'holds')).says).toBe('holds')
    await brief.add(id(), { kind: 'decision', scope: { on: 'link', link: 'a-b' }, text: 'x' }, { by: 'person' })
    expect(desk.removal(id(), 'a-b')).toEqual({ entries: 1, claudes: 0 })
    await desk.removeLink(id(), 'a-b')
    expect(await desk.links(id())).toEqual([])
    expect(desk.list(id())).toEqual([])
    expect(await desk.links('p000000000000')).toEqual([])
  })

  test('are told as they stand after a change of the file or of an entry', async () => {
    const heard: Array<{ projectId: string; links: LinkState[] }> = []
    const entries: Entry[][] = []
    desk.onLinks((m) => heard.push(m))
    desk.onChange((m) => entries.push(m.entries))
    await desk.addLink(id(), { a: 'a', b: 'b', says: 'sits in' })
    itemsChanged()
    await vi.waitFor(() => expect(heard.at(-1)?.links.map((link) => link.id)).toEqual(['a-b']))
    heard.length = 0
    await desk.add(id(), { kind: 'requirement', scope: { on: 'link', link: 'a-b' }, text: 'x', check: { test: 'lines-up', a: 'a', b: 'b', mm: 1 } })
    await vi.waitFor(() => expect(heard.at(-1)?.links[0].checks.unchecked).toBe(1))
    expect(heard.at(-1)?.projectId).toBe(id())
    expect(entries.at(-1)?.map((entry) => entry.id)).toEqual(['E1'])
  })
})
