import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type KindDef, ORIGIN, type ToolkitManifest } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { ProjectInfo } from '../shared/project'
import type { ToolkitState } from '../shared/toolkits'
import { disk } from './exactName'
import { CREATE_TIMEOUT_MS, DESCRIBE_TIMEOUT_MS, FEATURES_TIMEOUT_MS, Items } from './items'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'

let root: string
let project: ProjectInfo
let book: ProjectBook | null
let states: ToolkitState[]
let manifests: ToolkitManifest[]
let kinds: Map<string, Map<string, KindDef>>
let logged: string[]
let items: Items
/** By item: the one its kind's `reads` says it is placed with, as the host would be told. */
let standsWith: Record<string, string>
let readsOf: Record<string, string[]>
/** By item: the line its kind said for its card, as the host would keep it. */
let cardLines: Record<string, string>

const manifest = (id: string, name: string): ToolkitManifest => ({
  id, name, version: '1.0.0', sdk: '^1.0.0', description: 'A fixture',
  items: [{ kind: 'note', name: 'Note' }, { kind: 'bare', name: 'Bare thing' }], dependsOn: [],
  views: [{ id: 'text', kind: 'note', name: 'Text' }, { id: 'other', kind: 'bare', name: 'Other' }],
  panels: []
})

const stateOf = (m: ToolkitManifest, status: ToolkitState['status'] = 'loaded', problem?: string): ToolkitState => ({
  id: m.id, name: m.name, version: m.version, description: m.description, dir: '/kits/' + m.id, builtIn: true, status, problem,
  items: m.items, dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] }
})

/** The kind most tests make: it writes one file. */
const writes: KindDef = { kind: 'note', name: 'Note', create: (item) => ({ 'note.md': `# ${item.id}\n` }) }

/** Puts this in place of the kind `note` of the toolkit `kit`. */
const note = (def: Partial<KindDef>): void => void kinds.get('kit')!.set('note', { kind: 'note', name: 'Note', ...def })

const open = async (): Promise<void> => {
  book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['kit'] })
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-items-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0', dir, name: 'lamp' }
  manifests = [manifest('kit', 'Kit')]
  states = [stateOf(manifests[0])]
  kinds = new Map([['kit', new Map([['note', writes]])]])
  logged = []
  standsWith = {}
  await open()
  readsOf = {}
  cardLines = {}
  items = new Items({
    placedWith: (_projectId, id) => standsWith[id] ?? null,
    reads: (_projectId, id) => readsOf[id] ?? [],
    cardLine: (_projectId, id) => cardLines[id],
    book: (p) => (p.id === project.id ? book : null),
    toolkits: { states: () => states, loaded: () => manifests.map((m) => ({ manifest: m, dir: '/kits/' + m.id })) },
    kinds: (id) => kinds.get(id) ?? new Map(),
    log: (id, message) => logged.push(`${id}: ${message}`)
  })
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

const at = (...path: string[]): string => join(project.dir, ...path)
const fileText = (): string | null => (existsSync(at('molda.json')) ? readFileSync(at('molda.json'), 'utf8') : null)
const make = (id = 'todo', more: { toolkit?: string; kind?: string; reference?: boolean } = {}) => items.create(project, { toolkit: 'kit', kind: 'note', id, ...more })
const inFile = (): string[] => book!.get().items.map((i) => i.id)

test('an item is listed with the items it reads, those that are in the project; one that reads none says nothing', async () => {
  await make('bracket')
  await make('s1')
  readsOf = { s1: ['bracket', 'gone'] }
  const listed = await items.list(project)
  expect(listed.find((one) => one.id === 's1')!.reads).toEqual(['bracket'])
  expect(listed.find((one) => one.id === 'bracket')).not.toHaveProperty('reads')
})

test('an item says the line its kind gave for its card; one with none, and one that is not listed, say nothing', async () => {
  await make('bracket')
  await make('s1')
  cardLines = { bracket: '3 things', gone: 'not listed' }
  const listed = await items.list(project)
  expect(listed.find((one) => one.id === 'bracket')!.cardLine).toBe('3 things')
  expect(listed.find((one) => one.id === 's1')).not.toHaveProperty('cardLine')
  expect(listed.map((one) => one.id)).toEqual(['bracket', 's1'])
  await book!.change((file) => ({ ...file, toolkits: [] }))
  expect((await items.list(project))[0]).not.toHaveProperty('cardLine')
})

test('each item says whose it is: its toolkit’s name and icon, of one that did not load too', async () => {
  await make()
  const icon = { light: 'mark.svg', id: 'kit', stamp: 4 }
  states = [{ ...stateOf(manifests[0]!, 'failed', 'boom'), icon }]
  expect((await items.list(project))[0]!.owner).toEqual({ name: 'Kit', icon })
})

describe('create', () => {
  test('makes the folder, writes the first files, and only then lists the item in molda.json', async () => {
    const seen: unknown[] = []
    note({
      create: (item, ctx) => {
        seen.push([item, ctx, readdirSync(item.dir), fileText()])
        return { 'note.md': '# todo\n', 'parts/a.bin': new Uint8Array([1, 2]) }
      }
    })
    const made = await make()
    expect(seen).toEqual([[{ id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') }, { project, input: {} }, [], null]])
    expect(readFileSync(at('todo', 'note.md'), 'utf8')).toBe('# todo\n')
    expect([...readFileSync(at('todo', 'parts', 'a.bin'))]).toEqual([1, 2])
    // With no frame: it is not placed.
    expect(JSON.parse(fileText()!).items).toEqual([{ id: 'todo', toolkit: 'kit', kind: 'note', folder: 'todo' }])
    expect(made).toEqual({ id: 'todo', toolkit: 'kit', kind: 'note', kindName: 'Note', frame: null, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }], owner: { name: 'Kit' } })
  })

  test('takes a folder of that name that is there and empty', async () => {
    mkdirSync(at('todo'))
    await make()
    expect(readdirSync(at('todo'))).toEqual(['note.md'])
  })

  test.each([
    ['Todo', "An item's id is 1 to 40 small letters, digits and hyphens, a letter first."],
    ['../x', "An item's id is 1 to 40 small letters, digits and hyphens, a letter first."],
    ['map', '"map" is a name MOLDA keeps, so no item or link can have it.']
  ])('refuses the id %s', async (id, words) => {
    await expect(make(id)).rejects.toThrow(words)
    expect(readdirSync(project.dir)).toEqual([])
  })

  describe('with input', () => {
    /** A kind that takes `source`, and says what `create` was handed. */
    const takes = (seen: unknown[]): void =>
      note({
        createInput: { source: z.string().describe('The file to start from'), times: z.number().int().default(1) },
        create: (_item, ctx) => (seen.push(ctx.input), { 'note.md': 'x' })
      })
    const withInput = (input?: unknown) => items.create(project, { toolkit: 'kit', kind: 'note', id: 'todo', ...(input === undefined ? {} : { input: input as Record<string, unknown> }) })

    test('hands create the input as the kind’s shape reads it', async () => {
      const seen: unknown[] = []
      takes(seen)
      await withInput({ source: '/a/b.txt' })
      expect(seen).toEqual([{ source: '/a/b.txt', times: 1 }])
    })

    test('hands create `picked` only when the caller says the person chose the file', async () => {
      const seen: unknown[] = []
      note({ createInput: { source: z.string() }, create: (_item, ctx) => (seen.push(ctx), { 'note.md': 'x' }) })
      await items.create(project, { toolkit: 'kit', kind: 'note', id: 'one', input: { source: 'a' } })
      await items.create(project, { toolkit: 'kit', kind: 'note', id: 'two', input: { source: 'a' }, picked: true })
      expect(seen).toEqual([{ project, input: { source: 'a' } }, { project, input: { source: 'a' }, picked: true }])
      expect(Object.hasOwn(seen[0] as object, 'picked')).toBe(false)
    })

    test('a `picked` the input carries is only input, and the shape refuses it', async () => {
      const seen: unknown[] = []
      note({ createInput: { source: z.string() }, create: (_item, ctx) => (seen.push(ctx), { 'note.md': 'x' }) })
      const refused = await withInput({ source: 'a', picked: true }).then(() => null, (e: Error) => e.message)
      expect(refused).toContain('picked')
      expect(seen).toEqual([])
    })

    test.each<[string, unknown, string]>([
      ['none', undefined, 'source'],
      ['a field of the wrong type', { source: 4 }, 'source'],
      ['a field the kind does not take', { source: 'a', other: 1 }, 'other'],
      ['no object', ['a'], 'object']
    ])('refuses %s in the words of the shape, before anything is made or asked of the kind', async (_what, input, word) => {
      const seen: unknown[] = []
      takes(seen)
      const refused = await withInput(input).then(() => null, (e: Error) => e.message)
      expect(refused).toMatch(/^The input of a new Note of Kit is wrong:/)
      expect(refused).toContain(word)
      expect(seen).toEqual([])
      expect(readdirSync(project.dir)).toEqual([])
    })

    test('a kind with no createInput gets {}, and refuses any input', async () => {
      const seen: unknown[] = []
      note({ create: (_item, ctx) => (seen.push(ctx.input), { 'note.md': 'x' }) })
      await expect(withInput({ source: 'a' })).rejects.toThrow('The input of a new Note of Kit is wrong:')
      await withInput({})
      expect(seen).toEqual([{}])
    })

    test('a shape that throws, or never answers, refuses the item in words', async () => {
      note({ createInput: { source: z.string().refine(() => { throw new Error('boom') }) }, create: writes.create })
      await expect(withInput({ source: 'a' })).rejects.toThrow('Kit could not read the input of a new Note: boom')
      vi.useFakeTimers()
      note({ createInput: { source: z.string().refine(() => new Promise<boolean>(() => {})) }, create: writes.create })
      const refused = expect(withInput({ source: 'a' })).rejects.toThrow(`Kit did not read the input of a new Note in ${CREATE_TIMEOUT_MS / 1000} s.`)
      await vi.advanceTimersByTimeAsync(CREATE_TIMEOUT_MS)
      await refused
    })

    test('inputs lists the fields of each kind that takes input and can be made now, each with what it is', async () => {
      expect(items.inputs(project)).toEqual([])
      takes([])
      expect(items.inputs(project)).toEqual([{ toolkit: 'kit', kind: 'note', fields: [{ name: 'source', description: 'The file to start from' }, { name: 'times' }] }])
      expect(items.inputs(project, new Set())).toEqual([])
    })
  })

  describe('before the person is asked about one', () => {
    const prepare = (id?: string, more: { kind?: string } = {}) => items.prepare(project, { toolkit: 'kit', kind: 'note', ...(id === undefined ? {} : { id }), ...more })

    test('names the kind and the toolkit, and the id asked for or the next free one of the kind', async () => {
      expect(await prepare('todo')).toEqual({ id: 'todo', toolkitName: 'Kit', kindName: 'Note', takes: [], reference: false })
      expect((await prepare()).id).toBe('note-1')
      // Where the kind says a new item starts, unless the argument says otherwise.
      note({ create: writes.create, startsAsReference: true })
      expect((await prepare('todo')).reference).toBe(true)
      expect((await items.prepare(project, { toolkit: 'kit', kind: 'note', id: 'todo', reference: false })).reference).toBe(false)
      note({ create: writes.create })
      expect((await items.prepare(project, { toolkit: 'kit', kind: 'note', id: 'todo', reference: true })).reference).toBe(true)
      await make('note-1')
      // A link has the second, and a folder that holds something the third. An empty folder is free.
      await book!.change((file) => ({ ...file, links: [{ id: 'note-2', a: 'a', b: 'b', says: 'sits in', extra: {} }] }))
      mkdirSync(at('note-3'))
      writeFileSync(at('note-3', 'mine.txt'), 'keep')
      writeFileSync(at('note-4'), 'a file')
      mkdirSync(at('note-5'))
      expect((await prepare()).id).toBe('note-5')
    })

    test('says what the kind takes', async () => {
      note({ createInput: { source: z.string() }, create: writes.create })
      expect((await prepare()).takes).toEqual(['source'])
    })

    test('cuts a long kind so that the id is one', async () => {
      const long = 'a'.repeat(37) + '-bcdef'
      manifests[0]!.items.push({ kind: long, name: 'Long' })
      kinds.get('kit')!.set(long, { kind: long, name: 'Long', create: writes.create })
      expect((await prepare(undefined, { kind: long })).id).toBe(`${'a'.repeat(37)}-1`)
    })

    test('refuses what create would refuse', async () => {
      await expect(prepare('map')).rejects.toThrow('"map" is a name MOLDA keeps')
      await expect(prepare(undefined, { kind: 'bare' })).rejects.toThrow('Kit cannot make a new Bare thing.')
      mkdirSync(at('todo'))
      writeFileSync(at('todo', 'mine.txt'), 'keep')
      await expect(prepare('todo')).rejects.toThrow('The folder todo is there already and is not empty.')
    })

    test('holds the input to the kind’s shape, and makes nothing', async () => {
      note({ createInput: { source: z.string() }, create: writes.create })
      const spec = { toolkit: 'kit', kind: 'note' }
      await expect(items.checkInput(project, spec, {})).rejects.toThrow('The input of a new Note of Kit is wrong:')
      await expect(items.checkInput(project, spec, { source: 'a' })).resolves.toBeUndefined()
      expect(readdirSync(project.dir)).toEqual([])
    })
  })

  test('refuses a taken id', async () => {
    await make()
    const before = fileText()
    await expect(make()).rejects.toThrow('The id "todo" is taken.')
    expect(fileText()).toBe(before)
  })

  test("refuses the id of a link, which items share their ids with", async () => {
    await book!.change((file) => ({ ...file, links: [{ id: 'a-b', a: 'a', b: 'b', says: 'sits in', extra: {} }] }))
    const before = fileText()
    await expect(make('a-b')).rejects.toThrow('"a-b" is the id of a link.')
    expect(fileText()).toBe(before)
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
  })

  test('takes back its files when a link took the id while the kind was asked', async () => {
    note({
      create: async () => {
        await book!.change((file) => ({ ...file, links: [{ id: 'todo', a: 'a', b: 'b', says: 'sits in', extra: {} }] }))
        return { 'note.md': 'x' }
      }
    })
    await expect(make()).rejects.toThrow('"todo" is the id of a link.')
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
    expect(inFile()).toEqual([])
  })

  test('of two creates of one id at once, one makes it and the other is refused', async () => {
    const both = await Promise.allSettled([make(), make()])
    expect(both.map((one) => one.status)).toEqual(['fulfilled', 'rejected'])
    expect(inFile()).toEqual(['todo'])
    expect(existsSync(at('todo', 'note.md'))).toBe(true)
  })

  test('refuses a toolkit that is not there, not switched on, or not loaded', async () => {
    await expect(make('todo', { toolkit: 'nope' })).rejects.toThrow('There is no toolkit "nope".')
    await book!.change((file) => ({ ...file, toolkits: [] }))
    await expect(make()).rejects.toThrow('Kit is switched off in this project.')
    await book!.change((file) => ({ ...file, toolkits: ['kit'] }))
    states = [stateOf(manifests[0], 'failed', 'boom')]
    await expect(make()).rejects.toThrow('Kit did not load, so it makes no item.')
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
  })

  test('refuses a kind the toolkit does not have, and one it cannot make', async () => {
    await expect(make('todo', { kind: 'drawing' })).rejects.toThrow('Kit has no item kind "drawing". Its kinds are note, bare.')
    await expect(make('todo', { kind: 'bare' })).rejects.toThrow('Kit cannot make a new Bare thing.')
    expect(readdirSync(project.dir)).toEqual([])
  })

  test('refuses a folder that is there and not empty, and leaves it as it was', async () => {
    mkdirSync(at('todo'))
    writeFileSync(at('todo', 'mine.txt'), 'keep')
    await expect(make()).rejects.toThrow('The folder todo is there already and is not empty.')
    expect(readdirSync(at('todo'))).toEqual(['mine.txt'])
    expect(fileText()).toBeNull()
  })

  // Some computers take names that differ only in capitals for one file, so a new item's folder never shares one.
  test.each([
    ['an empty folder', () => mkdirSync(at('Todo'))],
    ['a file', () => writeFileSync(at('Todo'), 'keep')]
  ])('refuses an id that %s in the project is, but for its capitals', async (_what, plant) => {
    plant()
    const why = "Todo is there already, and some computers take that name for todo: a new item's folder is spelled exactly as its id. Rename Todo, or choose another id."
    await expect(make()).rejects.toThrow(why)
    await expect(items.prepare(project, { toolkit: 'kit', kind: 'note', id: 'todo' })).rejects.toThrow(why)
    expect(readdirSync(project.dir)).toEqual(['Todo'])
    expect(fileText()).toBeNull()
  })

  test('the next free id passes over one that a folder is in other capitals', async () => {
    mkdirSync(at('Note-1'))
    expect((await items.prepare(project, { toolkit: 'kit', kind: 'note' })).id).toBe('note-2')
  })

  test("takes a folder that holds Finder's own files and nothing else, and gives its id as free", async () => {
    mkdirSync(at('todo'))
    writeFileSync(at('todo', '.DS_Store'), 'Finder')
    writeFileSync(at('todo', '._todo'), 'Finder')
    await make()
    expect(readdirSync(at('todo'))).toEqual(expect.arrayContaining(['.DS_Store', '._todo']))
    expect(fileText()).toContain('"todo"')
  })

  test('refuses a file or a link of that name, and writes nothing through the link', async () => {
    writeFileSync(at('todo'), 'keep')
    await expect(make()).rejects.toThrow('todo is there already and is not a folder.')
    mkdirSync(join(root, 'elsewhere'))
    symlinkSync(join(root, 'elsewhere'), at('ideas'))
    await expect(make('ideas')).rejects.toThrow('ideas is there already and is not a folder.')
    expect(readdirSync(join(root, 'elsewhere'))).toEqual([])
  })

  test('makes nothing when molda.json is one MOLDA will not write', async () => {
    writeFileSync(at('molda.json'), '{')
    await open()
    await expect(make()).rejects.toThrow('molda.json in lamp cannot be changed')
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
  })

  test('takes back its files when molda.json was changed outside and is not written', async () => {
    note({
      create: () => {
        writeFileSync(at('molda.json'), JSON.stringify({ format: 1, name: 'theirs', toolkits: ['kit'], items: [] }))
        return { 'parts/note.md': 'x' }
      }
    })
    await expect(make()).rejects.toThrow('was changed outside MOLDA')
    expect(existsSync(at('todo'))).toBe(false)
    expect(JSON.parse(fileText()!).name).toBe('theirs')
  })

  test.each<[string, NonNullable<KindDef['create']>, string]>([
    ['throws', () => { throw new Error('boom') }, 'Kit could not make todo: boom'],
    ['answers no files', () => ({}), 'Kit gave no files for a new Note.'],
    ['answers nothing', () => undefined as never, 'Kit gave no files for a new Note.'],
    ['answers a list', () => ['note.md'] as never, 'Kit gave no files for a new Note.'],
    ['answers content that is no text or bytes', () => ({ 'a.md': 'a', 'b.md': 4 }) as never, '"b.md" is neither text nor bytes.']
  ])('a create that %s leaves no folder and the file unchanged', async (_what, create, words) => {
    note({ create })
    await expect(make()).rejects.toThrow(words)
    expect(readdirSync(project.dir)).toEqual([])
  })

  test.each(['../x', 'a/../../x', '/etc/x', 'a//b', './a', 'a/', '', '..', 'a\\b', 'a\0b'])(
    'a path that leads outside the folder (%j) is refused, and nothing is written',
    async (path) => {
      note({ create: () => ({ 'note.md': 'fine', [path]: 'out' }) })
      await expect(make()).rejects.toThrow(`${JSON.stringify(path)} is not a path inside the item's folder`)
      expect(readdirSync(project.dir)).toEqual([])
      expect(readdirSync(root)).toEqual(['lamp'])
    }
  )

  test('never writes over a file that is there (wx), and takes back only what it wrote', async () => {
    note({
      create: (item) => {
        writeFileSync(join(item.dir, 'b.md'), 'theirs')
        return { 'a.md': 'a', 'b.md': 'ours' }
      }
    })
    await expect(make()).rejects.toThrow('Kit could not make todo')
    expect(readdirSync(at('todo'))).toEqual(['b.md'])
    expect(readFileSync(at('todo', 'b.md'), 'utf8')).toBe('theirs')
    expect(fileText()).toBeNull()
  })

  test('keeps an empty folder that was there before when the create fails', async () => {
    mkdirSync(at('todo'))
    note({ create: () => ({}) })
    await expect(make()).rejects.toThrow('gave no files')
    expect(readdirSync(at('todo'))).toEqual([])
  })

  test('a create that never answers is given up, leaves no folder, and does not hold up the next', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let started!: () => void
    const running = new Promise<void>((done) => (started = done))
    note({ create: () => (started(), new Promise(() => {})) })
    const refused = expect(make()).rejects.toThrow(`Kit did not make todo in ${CREATE_TIMEOUT_MS / 1000} s.`)
    await running
    await vi.advanceTimersByTimeAsync(CREATE_TIMEOUT_MS)
    await refused
    expect(readdirSync(project.dir)).toEqual([])
    note({ create: writes.create })
    await make()
  })

  test('a project closed while the toolkit works gets no item', async () => {
    note({ create: () => ((book = null), { 'note.md': 'x' }) })
    await expect(make()).rejects.toThrow('The project lamp is not open.')
    expect(readdirSync(project.dir)).toEqual([])
  })
})

describe('list', () => {
  test('an item of a toolkit that is gone is toolkit-missing, with its files untouched', async () => {
    await make()
    states = []
    manifests = []
    expect(await items.list(project)).toEqual([
      { id: 'todo', toolkit: 'kit', kind: 'note', kindName: 'note', frame: null, placedWith: null, state: 'toolkit-missing', problem: 'The toolkit "kit" is not here.', views: [], owner: { name: 'kit' } }
    ])
    expect(readFileSync(at('todo', 'note.md'), 'utf8')).toBe('# todo\n')
  })

  test.each(['failed', 'blocked'] as const)('an item of a toolkit that is %s is toolkit-failed', async (status) => {
    await make()
    states = [stateOf(manifests[0], status, 'boom')]
    manifests = []
    expect((await items.list(project))[0]).toMatchObject({ state: 'toolkit-failed', kindName: 'Note', problem: 'Kit did not load: boom', views: [] })
  })

  test('an item of a toolkit switched off is toolkit-off', async () => {
    await make()
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect((await items.list(project))[0]).toMatchObject({ state: 'toolkit-off', problem: 'Kit is switched off in this project.' })
  })

  test('an item of a kind its toolkit no longer has is toolkit-failed', async () => {
    await make()
    manifests = [{ ...manifests[0], items: [], views: [] }]
    states = [stateOf(manifests[0])]
    expect((await items.list(project))[0]).toMatchObject({ state: 'toolkit-failed', problem: 'Kit has no item kind "note".' })
  })

  test('an item whose folder was deleted by hand is folder-missing, and stays in molda.json', async () => {
    await make()
    rmSync(at('todo'), { recursive: true })
    expect((await items.list(project))[0]).toMatchObject({ state: 'folder-missing', problem: 'The folder todo is not there.' })
    expect(inFile()).toEqual(['todo'])
  })

  // A computer that takes capitals for the same answers a `stat` for any of them: the folder's listing is what says.
  test('an item whose folder is there in other capitals is folder-missing, and the words say how it is spelled', async () => {
    await make()
    // As such a computer has it once the folder is renamed by hand: the old path still leads there.
    const list = disk.list
    const spy = vi.spyOn(disk, 'list').mockImplementation(async (folder) => (await list(folder)).map((name) => (folder === project.dir && name === 'todo' ? 'Todo' : name)))
    expect((await items.list(project))[0]).toMatchObject({ state: 'folder-missing', problem: 'The folder todo is there as Todo, and must be named exactly todo.' })
    expect(await items.find(project, 'todo')).toEqual({ problem: 'The folder todo is there as Todo, and must be named exactly todo' })
    spy.mockRestore()
    expect(inFile()).toEqual(['todo'])
  })

  // On the macOS runner, on its own disk. Where the disk tells capitals apart, a renamed folder is plainly gone.
  test('on a disk that takes capitals for the same, a folder renamed in its capitals is not taken for the item’s', async (ctx) => {
    await make()
    renameSync(at('todo'), at('Todo'))
    if (!existsSync(at('todo'))) ctx.skip('this file system tells capital letters apart')
    expect((await items.list(project))[0]).toMatchObject({ state: 'folder-missing', problem: 'The folder todo is there as Todo, and must be named exactly todo.' })
    expect(readdirSync(project.dir)).toContain('Todo')
  })

  test('a kind with a scene has the 3D view first', async () => {
    note({ create: writes.create, scene: () => null })
    await make()
    expect((await items.list(project))[0].views).toEqual([{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }])
  })

  test('so has a kind that builds, whose scene is what its builds answer', async () => {
    note({ create: writes.create, sources: ['*.md'], build: async () => ({ ok: true, verdict: 'made' }) })
    await make()
    expect((await items.list(project))[0].views).toEqual([{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }])
  })

  test("an item has its kind's panels, as the manifest lists them, and none is said where there are none", async () => {
    await make()
    expect((await items.list(project))[0]).not.toHaveProperty('panels')
    manifests = [{ ...manifests[0], panels: [{ id: 'count', kind: 'note', name: 'Count' }, { id: 'other', kind: 'bare', name: 'Other' }] }]
    expect((await items.list(project))[0].panels).toEqual([{ id: 'count', name: 'Count' }])
  })

  test('a project that is not open is refused', async () => {
    book = null
    await expect(items.list(project)).rejects.toThrow('The project lamp is not open.')
  })

  test('the toolkits switched on are said, and the kinds that can be made are those of the loaded ones among them', async () => {
    await book!.change((file) => ({ ...file, toolkits: ['kit', 'gone'] }))
    expect(items.switchedOn(project)).toEqual(['kit', 'gone'])
    // With the toolkit as the window draws it (`owner`), as an item has it.
    expect(items.makeable(project)).toEqual([{ toolkit: 'kit', toolkitName: 'Kit', kind: 'note', name: 'Note', how: 'plain', owner: { name: 'Kit' } }])
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(items.makeable(project)).toEqual([])
  })

  describe('how the New item form makes a kind', () => {
    const how = (): string | undefined => items.makeable(project)[0]?.how
    const pick = { key: 'source', title: 'A file', extensions: ['txt'] }

    test.each([
      ['has no createInput', {}, 'plain'],
      ['takes only fields that are optional or have a default', { createInput: { size: z.number().default(1), label: z.string().optional() } }, 'plain'],
      ['requires only the pick’s key', { createInput: { source: z.string(), size: z.number().default(1) }, createPick: pick }, 'pick'],
      ['has a pick whose key is optional', { createInput: { source: z.string().optional() }, createPick: pick }, 'pick'],
      ['requires a field that is not the pick’s key', { createInput: { source: z.string(), other: z.string() }, createPick: pick }, 'claude'],
      ['requires a field and has no pick', { createInput: { source: z.string() } }, 'claude']
    ])('a kind that %s is made %s', (_what, over, expected) => {
      note({ ...over, create: writes.create })
      expect(how()).toBe(expected)
    })

    test('is told by what the shape says it is, not by its class, so a shape of another zod copy reads the same', () => {
      // The JSON form is all the host reads: a field with a transform and a refine is as required as a bare one.
      note({ createInput: { source: z.string().transform((s) => s.trim()).refine(() => true) }, createPick: pick, create: writes.create })
      expect(how()).toBe('pick')
    })

    test('a kind whose shape cannot be read is one to ask Claude for,', () => {
      note({ createInput: { source: z.custom<string>(() => true), other: z.instanceof(Date) }, createPick: pick, create: writes.create })
      expect(how()).toBe('claude')
    })

    test('pickOf is the kind’s pick as it was registered, and null for a kind with none or that is not there', () => {
      note({ createInput: { source: z.string() }, createPick: pick, create: writes.create })
      expect(items.pickOf('kit', 'note')).toEqual(pick)
      expect(items.pickOf('kit', 'bare')).toBeNull()
      expect(items.pickOf('gone', 'note')).toBeNull()
    })
  })
})

describe('with a molda.json that was broken at open, and is fixed by hand', () => {
  const listing = (...ids: string[]): string =>
    JSON.stringify({ format: 1, name: 'lamp', toolkits: ['kit'], items: ids.map((id) => ({ id, toolkit: 'kit', kind: 'note', folder: id })) })

  beforeEach(async () => {
    writeFileSync(at('molda.json'), '{ nope')
    await open()
  })

  test('a new item is made, beside what the file now lists', async () => {
    writeFileSync(at('molda.json'), listing('theirs'))
    await make()
    expect(inFile()).toEqual(['theirs', 'todo'])
  })

  test('an item the file now lists is placed', async () => {
    writeFileSync(at('molda.json'), listing('theirs'))
    await items.place(project, 'theirs', { position: [1, 2, 3], rotation: [0, 0, 0] })
    expect(JSON.parse(fileText()!).items[0].frame.position).toEqual([1, 2, 3])
  })

  test('while it is still broken, no item is made and no file is written', async () => {
    await expect(make()).rejects.toThrow('molda.json in lamp cannot be changed, so no item is made')
    expect(fileText()).toBe('{ nope')
    expect(existsSync(at('todo'))).toBe(false)
  })
})

describe('place', () => {
  const frame = { position: [60, 0, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }

  test('writes the frame in molda.json and tells nothing else', async () => {
    await make()
    await items.place(project, 'todo', frame)
    expect(JSON.parse(fileText()!).items[0].frame).toEqual(frame)
    expect((await items.list(project))[0].frame).toEqual(frame)
  })

  test('refuses an item that is not there, saying what is, and numbers that are not finite', async () => {
    await expect(items.place(project, 'lid', frame)).rejects.toThrow('There is no item "lid". The project has no items.')
    await make()
    await expect(items.place(project, 'lid', frame)).rejects.toThrow('There is no item "lid". The items are todo.')
    await expect(items.place(project, 'todo', { ...frame, position: [Number.NaN, 0, 0] })).rejects.toThrow('three numbers')
    expect((await items.list(project))[0].frame).toBeNull()
  })

  test('names the items that are not placed, until each is', async () => {
    expect(items.unplaced(project)).toEqual([])
    await make()
    expect(items.unplaced(project)).toEqual(['todo'])
    await items.place(project, 'todo', frame)
    expect(items.unplaced(project)).toEqual([])
  })
})

describe('an item placed with another', () => {
  const at = (x: number) => ({ position: [x, 0, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] })
  const WORDS = 's1 stands on bracket and moves with it: move bracket instead.'
  const frameIn = (id: string) => JSON.parse(fileText()!).items.find((one: { id: string }) => one.id === id).frame
  const listedAs = async (id: string) => (await items.list(project)).find((one) => one.id === id)!

  beforeEach(async () => {
    await make('bracket')
    await make('s1')
    standsWith = { s1: 'bracket' }
  })

  test('stands where that one stands, and moves with it', async () => {
    expect(items.frame(project, 's1')).toBeNull()
    await items.place(project, 'bracket', at(10))
    expect(items.frame(project, 's1')).toEqual(at(10))
    expect(await listedAs('s1')).toMatchObject({ frame: at(10), placedWith: 'bracket' })
    expect(await listedAs('bracket')).toMatchObject({ frame: at(10), placedWith: null })
    await items.place(project, 'bracket', at(40))
    expect(items.frame(project, 's1')).toEqual(at(40))
    // None is written for it: a file that lists an item with no frame leaves the field out.
    expect(frameIn('s1')).toBeUndefined()
  })

  test('is not placed in words, and molda.json is not written', async () => {
    const before = fileText()
    await expect(items.place(project, 's1', at(5))).rejects.toThrow(new Error(WORDS))
    await expect(items.place(project, 's1', at(5), 'kit')).rejects.toThrow(new Error(WORDS))
    expect(fileText()).toBe(before)
  })

  test('is refused with the item that can be moved, through as many as there are', async () => {
    await make('s2')
    standsWith = { s1: 'bracket', s2: 's1' }
    await expect(items.place(project, 's2', at(5))).rejects.toThrow('s2 stands on bracket and moves with it: move bracket instead.')
  })

  test('keeps in the file a frame it already has, unused', async () => {
    standsWith = {}
    await items.place(project, 's1', at(7))
    standsWith = { s1: 'bracket' }
    await items.place(project, 'bracket', at(10))
    expect(items.frame(project, 's1')).toEqual(at(10))
    expect(frameIn('s1')).toEqual(at(7))
  })

  test('is not among the items not placed: the one it stands on is', () => {
    expect(items.unplaced(project)).toEqual(['bracket'])
  })

  test('stands at its own frame while what it is placed with is not in the project, and can be placed', async () => {
    standsWith = { s1: 'gone' }
    await items.place(project, 's1', at(3))
    expect(await listedAs('s1')).toMatchObject({ frame: at(3), placedWith: null })
  })
})

describe('a kind that draws nothing', () => {
  const frame = { position: [60, 0, 0] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }
  const listedAs = async (id: string) => (await items.list(project)).find((one) => one.id === id)!

  beforeEach(() => {
    note({ drawsNothing: true, build: async () => ({ ok: true, verdict: 'x' }), sources: ['*.md'], create: (item) => ({ 'note.md': `# ${item.id}\n` }) })
  })

  test('has no 3D view, no frame whatever molda.json says, and says it draws nothing', async () => {
    await make('sum')
    await book!.change((file) => ({ ...file, items: file.items.map((one) => ({ ...one, frame })) }))
    expect(await listedAs('sum')).toMatchObject({ views: [{ id: 'text', name: 'Text' }], drawsNothing: true, frame: null, placedWith: null })
  })

  test('has no frame to a toolkit that asks for it, whatever molda.json still says of one', async () => {
    kinds.get('kit')!.set('bare', { kind: 'bare', name: 'Bare thing', create: () => ({ 'bare.md': '' }) })
    await make('sum')
    await make('lid', { kind: 'bare' })
    await book!.change((file) => ({ ...file, items: file.items.map((one) => ({ ...one, frame })) }))
    expect(items.frame(project, 'sum')).toBeNull()
    expect(items.frame(project, 'lid')).toEqual(frame)
  })

  test('an item of any other kind says nothing of it, and keeps its 3D view', async () => {
    note({ build: async () => ({ ok: true, verdict: 'x' }), sources: ['*.md'], create: () => ({ 'note.md': '' }) })
    await make('sum')
    expect(await listedAs('sum')).not.toHaveProperty('drawsNothing')
    expect((await listedAs('sum')).views.map((view) => view.id)).toEqual(['scene', 'text'])
  })

  test('is never among the items not placed, and the others are', async () => {
    kinds.get('kit')!.set('bare', { kind: 'bare', name: 'Bare thing', create: () => ({ 'bare.md': '' }) })
    await make('sum')
    await make('lid', { kind: 'bare' })
    expect(items.unplaced(project)).toEqual(['lid'])
  })

  test('is refused a place, in words, and molda.json is not written', async () => {
    await make('sum')
    const before = fileText()
    await expect(items.place(project, 'sum', frame)).rejects.toThrow('sum draws nothing, so it has no place in the Assembly.')
    await expect(items.place(project, 'sum', frame, 'kit')).rejects.toThrow('sum draws nothing, so it has no place in the Assembly.')
    expect(fileText()).toBe(before)
  })

  test('is placed with nothing, and nothing is placed with it', async () => {
    kinds.get('kit')!.set('bare', { kind: 'bare', name: 'Bare thing', create: () => ({ 'bare.md': '' }) })
    await make('sum')
    await make('lid', { kind: 'bare' })
    standsWith = { sum: 'lid' }
    expect(items.placedWithOf(project.id, 'sum')).toBeNull()
    standsWith = { lid: 'sum' }
    expect(items.placedWithOf(project.id, 'lid')).toBeNull()
    expect(await listedAs('lid')).toMatchObject({ placedWith: null })
    expect(items.unplaced(project)).toEqual(['lid'])
  })

  test('an item whose kind says placedWith another that draws something stands with it', async () => {
    kinds.get('kit')!.set('bare', { kind: 'bare', name: 'Bare thing', create: () => ({ 'bare.md': '' }) })
    await make('a', { kind: 'bare' })
    await make('b', { kind: 'bare' })
    standsWith = { b: 'a' }
    expect(items.placedWithOf(project.id, 'b')).toBe('a')
  })
})

describe('a toolkit placing its items', () => {
  const frame = { position: [1, 2, 3] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }

  test('places one of its own, and frame says where it stands', async () => {
    await make('todo')
    expect(items.frame(project, 'todo')).toBeNull()
    await items.place(project, 'todo', frame, 'kit')
    const stands = items.frame(project, 'todo')!
    expect(stands).toEqual(frame)
    // A copy: what is done with it changes nothing.
    stands.position[0] = 99
    expect(items.frame(project, 'todo')).toEqual(frame)
    expect(items.frame(project, 'nope')).toBeNull()
  })

  test('refuses another toolkit’s, and writes nothing', async () => {
    await make('todo')
    const before = fileText()
    await expect(items.place(project, 'todo', frame, 'other')).rejects.toThrow('todo is not an item of other')
    await expect(items.place(project, 'nope', frame, 'other')).rejects.toThrow('There is no item "nope".')
    expect(fileText()).toBe(before)
  })
})

describe('describe', () => {
  const fallback = { label: 'todo', line: 'Note of Kit' }

  test("is the kind's answer, asked with the ref and the item", async () => {
    const seen: unknown[] = []
    note({ create: writes.create, describe: (ref, item) => (seen.push([ref, item]), { label: 'Title', line: 'The title' }) })
    await make()
    expect(await items.describe(project, 'todo/title')).toEqual({ label: 'Title', line: 'The title' })
    expect(seen).toEqual([['todo/title', { id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') }]])
  })

  test.each<[string, KindDef['describe']]>([
    ['has no describe', undefined],
    ['answers null', () => null]
  ])('of a kind that %s is the item id, and the kind and toolkit names', async (_what, describe_) => {
    note({ create: writes.create, describe: describe_ })
    await make()
    expect(await items.describe(project, 'todo/title')).toEqual(fallback)
    expect(await items.describe(project, 'todo')).toEqual(fallback)
  })

  test('does not ask a toolkit that is switched off, or for an item whose folder is gone', async () => {
    const asked = vi.fn(() => ({ label: 'x', line: 'x' }))
    note({ create: writes.create, describe: asked })
    await make()
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(await items.describe(project, 'todo')).toEqual(fallback)
    await book!.change((file) => ({ ...file, toolkits: ['kit'] }))
    rmSync(at('todo'), { recursive: true })
    expect(await items.describe(project, 'todo')).toEqual(fallback)
    expect(asked).not.toHaveBeenCalled()
  })

  test('refuses what is no ref, and an item that is not there', async () => {
    await make()
    await expect(items.describe(project, 'Todo/x')).rejects.toThrow('"Todo/x" is not a ref')
    await expect(items.describe(project, 'lid/x')).rejects.toThrow('There is no item "lid". The items are todo.')
  })

  test('an answer is kept to a label and one line; one that is neither is passed over and logged', async () => {
    let answer: unknown = { label: ' Two\nlines ', line: 'a\n b'.padEnd(900, 'x') }
    note({ create: writes.create, describe: () => answer as never })
    await make()
    const cut = await items.describe(project, 'todo/x')
    expect(cut.label).toBe('Two lines')
    expect(cut.line).toHaveLength(500)
    expect(cut.line.startsWith('a b')).toBe(true)
    answer = { label: 4 }
    expect(await items.describe(project, 'todo/x')).toEqual(fallback)
    expect(logged.join()).toContain('kit: describe gave no description')
  })

  test('a describe that throws or never answers is refused in words', async () => {
    note({
      create: writes.create,
      describe: () => {
        throw new Error('boom')
      }
    })
    await make()
    await expect(items.describe(project, 'todo/x')).rejects.toThrow('Kit could not describe todo/x: boom')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let started!: () => void
    const running = new Promise<void>((done) => (started = done))
    note({ describe: () => (started(), new Promise(() => {})) })
    const refused = expect(items.describe(project, 'todo/x')).rejects.toThrow(`Kit did not describe todo/x in ${DESCRIBE_TIMEOUT_MS / 1000} s.`)
    await running
    await vi.advanceTimersByTimeAsync(DESCRIBE_TIMEOUT_MS)
    await refused
  })
})

describe('knows', () => {
  test('an item alone is always known, and its kind is not asked', async () => {
    const asked = vi.fn(() => null)
    note({ create: writes.create, describe: asked })
    await make()
    expect(await items.knows(project, 'todo')).toBe(true)
    expect(asked).not.toHaveBeenCalled()
  })

  test('a part of an item is known to a kind with a describe only when it answers for it', async () => {
    note({ create: writes.create, describe: (ref) => (ref === 'todo/title' ? { label: 'Title', line: 'The title' } : null) })
    await make()
    expect(await items.knows(project, 'todo/title')).toBe(true)
    expect(await items.knows(project, 'todo/lid')).toBe(false)
    // The prompt's labels keep the fallback.
    expect(await items.describe(project, 'todo/lid')).toEqual({ label: 'todo', line: 'Note of Kit' })
  })

  test('a kind with no describe knows every part', async () => {
    await make()
    expect(await items.knows(project, 'todo/anything')).toBe(true)
  })

  test('with a toolkit that cannot be asked, no part is called unknown', async () => {
    note({ create: writes.create, describe: () => null })
    await make()
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(await items.knows(project, 'todo/lid')).toBe(true)
    // What the session was given holds over the file.
    expect(await items.knows(project, 'todo/lid', new Set(['kit']))).toBe(false)
  })

  test('refuses what describe refuses', async () => {
    note({
      create: writes.create,
      describe: () => {
        throw new Error('boom')
      }
    })
    await make()
    await expect(items.knows(project, 'Todo/x')).rejects.toThrow('"Todo/x" is not a ref')
    await expect(items.knows(project, 'lid/x')).rejects.toThrow('There is no item "lid". The items are todo.')
    await expect(items.knows(project, 'todo/x')).rejects.toThrow('Kit could not describe todo/x: boom')
  })
})

describe('what answers a session asks with the toolkits the session was given', () => {
  test('they hold over what molda.json says now, for list, create, describe and what is on', async () => {
    note({ create: writes.create, describe: () => ({ label: 'Title', line: 'The title' }) })
    await make()
    await book!.change((file) => ({ ...file, toolkits: [] }))
    const given = new Set(['kit'])
    expect(items.switchedOn(project, given)).toEqual(['kit'])
    expect((await items.list(project, given))[0].state).toBe('ready')
    expect((await items.describe(project, 'todo', given)).label).toBe('Title')
    expect((await items.create(project, { toolkit: 'kit', kind: 'note', id: 'ideas' }, given)).state).toBe('ready')
    expect((await items.list(project))[0].state).toBe('toolkit-off')
  })

  test('and one switched on since the session started is off for it', async () => {
    const given = new Set<string>()
    await expect(items.create(project, { toolkit: 'kit', kind: 'note', id: 'todo' }, given)).rejects.toThrow('Kit is switched off in this project.')
    await make()
    expect((await items.list(project, given))[0].state).toBe('toolkit-off')
  })
})

describe('what the scene and a toolkit ask of an item', () => {
  test('find gives the item, with its folder, and its kind', async () => {
    const scene = () => null
    note({ create: writes.create, scene })
    await make()
    const found = await items.find(project, 'todo')
    expect(found).toEqual({ item: { id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') }, kind: kinds.get('kit')!.get('note') })
  })

  test('find of a kind its toolkit never registered gives one that draws nothing', async () => {
    await make()
    kinds.get('kit')!.clear()
    expect(await items.find(project, 'todo')).toMatchObject({ kind: { kind: 'note', name: 'Note' } })
  })

  test('find goes by what a session was given of the toolkits, when it is told', async () => {
    await make()
    expect(await items.find(project, 'todo', new Set())).toEqual({ problem: 'Kit is switched off in this project' })
  })

  test('find says why there is nothing to ask: no such item, or one that is not ready', async () => {
    expect(await items.find(project, 'lid')).toEqual({ problem: 'there is no item "lid"' })
    await make()
    rmSync(at('todo'), { recursive: true })
    expect(await items.find(project, 'todo')).toEqual({ problem: 'The folder todo is not there' })
  })

  test('all lists every item molda.json of the open project has, however each stands, as copies', async () => {
    await make()
    await make('gone')
    rmSync(at('gone'), { recursive: true })
    states = []
    manifests = []
    const all = items.all(project)
    expect(all).toEqual(['todo', 'gone'].map((id) => ({ id, toolkit: 'kit', kind: 'note', dir: at(id) })))
    all[0].toolkit = 'another'
    expect(items.all(project)[0].toolkit).toBe('kit')
    book = null
    expect(items.all(project)).toEqual([])
  })

  test('has says whether molda.json of the open project lists the item', async () => {
    await make()
    expect(items.has(project, 'todo')).toBe(true)
    expect(items.has(project, 'lid')).toBe(false)
    book = null
    expect(items.has(project, 'todo')).toBe(false)
  })
})

describe('features', () => {
  const build = { number: 4, out: '/builds/4' }
  const dot = { type: 'point' as const, at: [1, 2, 3] as [number, number, number] }
  /** `todo`, made, with this as its kind's `features`; `ask` asks it of `todo/dot`. */
  const made = async (features: KindDef['features']): Promise<(ref?: string, signal?: AbortSignal) => ReturnType<Items['features']>> => {
    note({ create: writes.create, features })
    await make()
    return (ref = 'todo/dot', signal) => items.features(project, ref, build, signal)
  }
  /** A `features` that never answers, and the signal it was handed. */
  const slow = () => {
    const handed: AbortSignal[] = []
    const features: NonNullable<KindDef['features']> = (_ref, _item, ctx) => (handed.push(ctx.signal), new Promise(() => {}))
    return { handed, features }
  }

  test("asks the kind with the ref, the item, the project and the build handed to it, and a signal", async () => {
    const seen: unknown[] = []
    const ask = await made(async (ref, item, ctx) => (seen.push([ref, item, ctx]), [dot]))
    expect(await ask()).toEqual([dot])
    expect(seen).toEqual([['todo/dot', { id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') }, { project, build, signal: expect.any(AbortSignal) }]])
  })

  test('hands on what the contract names of a feature, and no more, as a copy', async () => {
    const answered = [
      { ...dot, colour: 'red' },
      { type: 'axis' as const, at: [0, 0, 0], direction: [0, 0, 2], x: 1 },
      { type: 'box' as const, min: [0, 0, 0], max: [1, 1, 1], solid: true },
      { type: 'outline' as const, points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], normal: [0, 0, 1], holes: [] }
    ]
    const ask = await made(async () => answered as never)
    const got = (await ask())!
    expect(got).toEqual([
      dot,
      { type: 'axis', at: [0, 0, 0], direction: [0, 0, 2] },
      { type: 'box', min: [0, 0, 0], max: [1, 1, 1] },
      { type: 'outline', points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], normal: [0, 0, 1] }
    ])
    ;(got[0] as typeof dot).at[0] = 99
    expect(answered[0]).toMatchObject({ at: [1, 2, 3] })
  })

  test('is null for a kind with no features, and [] for a ref that has none', async () => {
    const ask = await made(undefined)
    expect(await ask()).toBeNull()
    note({ create: writes.create, features: async () => [] })
    expect(await ask()).toEqual([])
  })

  test.each<[string, KindDef['features'], string]>([
    ['does not know the ref', async () => null, 'Kit does not know todo/dot'],
    ['answers a point of words', async () => [{ type: 'point', at: ['x', 0, 0] }] as never, "todo/dot's features are not usable: features[0].at is not three numbers within 1e9 mm"],
    ['answers nothing', (async () => undefined) as never, "todo/dot's features are not usable: it is not a list of features"],
    ['rejects', async () => { throw new Error('boom') }, 'Kit could not give the features of todo/dot: boom'],
    ['throws', () => { throw new Error('boom') }, 'Kit could not give the features of todo/dot: boom']
  ])('says why, of a kind that %s', async (_what, features, why) => {
    const ask = await made(features)
    await expect(ask()).rejects.toThrow(why)
  })

  test('gives the kind 10 s, after which its signal aborts', async () => {
    const { handed, features } = slow()
    const ask = await made(features)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const answer = expect(ask()).rejects.toThrow('Kit did not answer in 10 s')
    await vi.waitFor(() => expect(handed).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(FEATURES_TIMEOUT_MS - 1000)
    expect(handed[0].aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await answer
    expect(handed[0].aborted).toBe(true)
  })

  test("aborts the kind's signal with the one it is handed, and waits for the kind no longer", async () => {
    const { handed, features } = slow()
    const ask = await made(features)
    const stop = new AbortController()
    const answer = expect(ask('todo/dot', stop.signal)).rejects.toThrow('the check was cancelled')
    await vi.waitFor(() => expect(handed).toHaveLength(1))
    stop.abort()
    await answer
    expect(handed[0].aborted).toBe(true)
    await expect(ask('todo/dot', stop.signal)).rejects.toThrow('the check was cancelled')
    expect(handed).toHaveLength(1)
  })

  test('does not ask a toolkit that is switched off, nor of an item that is not there or a string that is no ref', async () => {
    const asked = vi.fn(async () => [dot])
    const ask = await made(asked)
    await expect(ask('lid/dot')).rejects.toThrow('There is no item "lid"')
    await expect(ask('Todo/dot')).rejects.toThrow('is not a ref')
    await book!.change((file) => ({ ...file, toolkits: [] }))
    await expect(ask()).rejects.toThrow('Kit is switched off in this project')
    expect(asked).not.toHaveBeenCalled()
  })
})

test('onChange is told when a change is made, and when someone says so, until it is let go', async () => {
  let told = 0
  const off = items.onChange(() => void (told += 1))
  await make()
  expect(told).toBe(1)
  await items.place(project, 'todo', ORIGIN)
  expect(told).toBe(2)
  items.changed()
  expect(told).toBe(3)
  off()
  items.changed()
  expect(told).toBe(3)
})

test('onShown is told when what the window shows of the items may be another, and the list is not changed', () => {
  let told = 0
  let listed = 0
  const off = items.onShown(() => void (told += 1))
  items.onChange(() => void (listed += 1))
  items.shown()
  expect(told).toBe(1)
  expect(listed).toBe(0)
  items.changed()
  expect(told).toBe(1)
  off()
  items.shown()
  expect(told).toBe(1)
})

describe('builders', () => {
  const built: KindDef = { ...writes, sources: ['*.md'], build: async () => ({ ok: true, verdict: 'made' }) }

  test('the listed items whose kind builds, of toolkits that are loaded and switched on, folder or none', async () => {
    kinds.get('kit')!.set('note', built)
    await make('todo')
    await make('other')
    await make('bare', { kind: 'bare' }).catch(() => {})
    rmSync(at('other'), { recursive: true })
    const all = items.builders(project)
    expect(all.map((one) => one.item)).toEqual([
      { id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') },
      { id: 'other', toolkit: 'kit', kind: 'note', dir: at('other') }
    ])
    expect(all.every((one) => one.kind === built)).toBe(true)

    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(items.builders(project)).toEqual([])
    await book!.change((file) => ({ ...file, toolkits: ['kit'] }))
    // Not loaded: what it registered is of no use.
    manifests = []
    expect(items.builders(project)).toEqual([])
  })

  test('none for a kind that does not build, or for a project that is not open', async () => {
    await make('todo')
    expect(items.builders(project)).toEqual([])
    kinds.get('kit')!.set('note', built)
    expect(items.builders({ ...project, id: 'p1' })).toEqual([])
  })
})

describe('what the builds ask of a kind that is told when an item goes', () => {
  const todo = () => ({ id: 'todo', toolkit: 'kit', kind: 'note', dir: at('todo') })

  test('withKinds lists the items of loaded, switched on toolkits with their kinds, whether they build or not', async () => {
    await make('todo')
    expect(items.withKinds(project)).toEqual([{ item: todo(), kind: writes }])
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(items.withKinds(project)).toEqual([])
    expect(items.withKinds({ ...project, id: 'p1' })).toEqual([])
  })

  test('whyGone says an item left molda.json, or its toolkit was switched off, and nothing of any other', async () => {
    await make('todo')
    expect(items.whyGone(project, todo())).toBeNull()
    // A toolkit that is unloaded is neither.
    manifests = []
    expect(items.whyGone(project, todo())).toBeNull()
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(items.whyGone(project, todo())).toBe('off')
    await book!.change((file) => ({ ...file, items: [] }))
    expect(items.whyGone(project, todo())).toBe('removed')
    expect(items.whyGone({ ...project, id: 'p1' }, todo())).toBeNull()
  })

  test('standingOf says how an item stands for one that reads it', async () => {
    await make('todo')
    const kind = kinds.get(todo().toolkit)!.get(todo().kind)!
    const { build, sources } = kind
    Object.assign(kind, { build: undefined, sources: undefined })
    expect(items.standingOf(project, 'todo')).toBe('no-build')
    Object.assign(kind, { build: async () => ({ ok: true, verdict: 'made' }), sources: ['*.md'] })
    expect(items.standingOf(project, 'todo')).toBe('builds')
    expect(items.standingOf(project, 'nowhere')).toBe('gone')
    expect(items.standingOf({ ...project, id: 'p1' }, 'todo')).toBe('gone')
    manifests = []
    expect(items.standingOf(project, 'todo')).toBe('not-loaded')
    await book!.change((file) => ({ ...file, toolkits: [] }))
    expect(items.standingOf(project, 'todo')).toBe('off')
    Object.assign(kind, { build, sources })
  })

  test('an id that is another kind of item now is the old one removed', async () => {
    await make('todo')
    await book!.change((file) => ({ ...file, items: file.items.map((item) => ({ ...item, kind: 'bare' })) }))
    expect(items.whyGone(project, todo())).toBe('removed')
  })
})

describe('a reference', () => {
  const frame = { position: [60, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] }

  test('is made one by the argument, and listed in molda.json with `reference: true` and nothing else new', async () => {
    const made = await make('rig', { reference: true })
    expect(made.reference).toBe(true)
    expect(JSON.parse(fileText()!).items).toEqual([{ id: 'rig', toolkit: 'kit', kind: 'note', folder: 'rig', reference: true }])
    expect(JSON.parse(fileText()!).format).toBe(1)
    expect(book!.get().items[0].reference).toBe(true)
  })

  test('an item that is not one says nothing of it, and an argument of false writes no key', async () => {
    const made = await make('lid', { reference: false })
    expect(made).not.toHaveProperty('reference')
    expect(JSON.parse(fileText()!).items[0]).not.toHaveProperty('reference')
  })

  test('starts as one where its kind says so, and the argument says otherwise either way', async () => {
    note({ create: writes.create, startsAsReference: true })
    expect((await make('room')).reference).toBe(true)
    expect(JSON.parse(fileText()!).items[0].reference).toBe(true)
    const apart = await make('mine', { reference: false })
    expect(apart).not.toHaveProperty('reference')
    note({ create: writes.create })
    expect((await make('bought', { reference: true })).reference).toBe(true)
    expect(await make('plain')).not.toHaveProperty('reference')
  })

  test('is told to its kind as it is: the item handed to every call of the kind has `reference`', async () => {
    const seen: unknown[] = []
    note({ create: (item) => (seen.push(item), { 'note.md': 'x' }), startsAsReference: true })
    await make('rig')
    expect(seen).toEqual([{ id: 'rig', toolkit: 'kit', kind: 'note', dir: at('rig'), reference: true }])
    expect(items.all(project)[0]).toEqual({ id: 'rig', toolkit: 'kit', kind: 'note', dir: at('rig'), reference: true })
    expect(((await items.find(project, 'rig')) as { item: unknown }).item).toEqual({ id: 'rig', toolkit: 'kit', kind: 'note', dir: at('rig'), reference: true })
  })

  test('is set and cleared on an item that is there, and the file never says false', async () => {
    await make('todo')
    await items.setReference(project, 'todo', true)
    expect(JSON.parse(fileText()!).items[0].reference).toBe(true)
    expect((await items.list(project))[0].reference).toBe(true)
    await items.setReference(project, 'todo', false)
    expect(JSON.parse(fileText()!).items[0]).not.toHaveProperty('reference')
    expect((await items.list(project))[0]).not.toHaveProperty('reference')
  })

  test('keeps its place, and its key, as it is placed or set again; the listeners are told', async () => {
    await make('rig', { reference: true })
    await items.place(project, 'rig', frame)
    expect(JSON.parse(fileText()!).items[0]).toEqual({ id: 'rig', toolkit: 'kit', kind: 'note', folder: 'rig', frame, reference: true })
    const told = vi.fn()
    items.onChange(told)
    await items.setReference(project, 'rig', true)
    expect(told).toHaveBeenCalled()
    expect((await items.list(project))[0].frame).toEqual(frame)
  })

  test('is refused for an item that is not there, saying what is', async () => {
    await make('todo')
    await expect(items.setReference(project, 'lid', true)).rejects.toThrow('There is no item "lid". The items are todo.')
  })

  test('one that is not placed is named as not placed, as any item is', async () => {
    await make('rig', { reference: true })
    expect(items.unplaced(project)).toEqual(['rig'])
    await items.place(project, 'rig', frame)
    expect(items.unplaced(project)).toEqual([])
  })

  test('is built and checked as any item: the builders list it', async () => {
    note({ create: writes.create, sources: ['*.md'], build: async () => ({ ok: true, verdict: 'made' }) })
    await make('rig', { reference: true })
    expect(items.builders(project).map(({ item }) => [item.id, item.reference])).toEqual([['rig', true]])
  })
})
