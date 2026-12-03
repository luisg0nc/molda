import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { KindDef, ToolkitManifest } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { z } from 'zod'
import type { ConfirmItemRequest } from '../shared/items'
import type { ProjectInfo } from '../shared/project'
import type { ToolkitState } from '../shared/toolkits'
import { createFor, type CreateForDeps, newItem, YES_TIMEOUT_MS } from './createFor'
import { Items } from './items'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'
import { NoAnswer } from './window'

let root: string
/** A folder outside the project, where the person's file is. */
let away: string
let picked: string
let project: ProjectInfo
let book: ProjectBook
let items: Items
/** What `create` was handed as its input. */
let handed: unknown[]
/** What `create` was told of `picked`. */
let told: Array<true | undefined>
let kind: KindDef
/** What the pickers and the window were asked. */
let picks: Array<{ title: string; extensions: string[] }>
let asked: ConfirmItemRequest[]
/** What the person does in the dialog, and to the question. */
let chooses: string | null
let answers: (request: ConfirmItemRequest) => unknown
let make: ReturnType<typeof createFor>

const manifest: ToolkitManifest = {
  id: 'kit', name: 'Kit', version: '1.0.0', sdk: '^1.0.0', description: 'A fixture',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], views: [], panels: []
}
const state: ToolkitState = {
  id: 'kit', name: 'Kit', version: '1.0.0', description: 'A fixture', dir: '/kits/kit', builtIn: true, status: 'loaded',
  items: manifest.items, dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] }
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-createfor-'))
  mkdirSync(join(root, 'lamp'))
  away = join(root, 'my-private-folder')
  mkdirSync(away)
  picked = join(away, 'shape.txt')
  writeFileSync(picked, 'a shape')
  project = { id: 'p0', dir: join(root, 'lamp'), name: 'lamp' }
  book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['kit'] })
  handed = []
  told = []
  kind = {
    kind: 'note',
    name: 'Note',
    createInput: { source: z.string(), title: z.string().optional(), times: z.number().default(2) },
    create: (_item, ctx) => (handed.push(ctx.input), told.push(ctx.picked), { 'note.md': 'x' })
  }
  items = new Items({
    book: (p) => (p.id === project.id ? book : null),
    toolkits: { states: () => [state], loaded: () => [{ manifest, dir: '/kits/kit' }] },
    kinds: () => new Map([['note', kind]])
  })
  picks = []
  asked = []
  chooses = picked
  answers = () => ({ yes: true })
  const deps: CreateForDeps = {
    items,
    pickFile: async (spec) => (picks.push(spec), chooses),
    ask: async (request) => (asked.push(request), answers(request))
  }
  make = createFor(deps)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const pick = { key: 'source', title: 'Choose a shape', extensions: ['txt'] }
const spec = (more: Record<string, unknown> = {}) => ({ kind: 'note', pick, ...more })
const untouched = (): void => {
  expect(readdirSync(project.dir)).toEqual([])
  expect(handed).toEqual([])
}
const refusal = (made: Promise<unknown>): Promise<string> => made.then(() => 'nothing was refused', (e: Error) => e.message)

describe('an item a toolkit’s UI asks for', () => {
  test('with a file picked and a yes, create gets the whole path, and the window gets the file’s name alone', async () => {
    const answer = await make(project, 'kit', spec({ input: { title: 'Mine' } }))
    expect(answer).toEqual({ id: 'note-1' })
    expect(handed).toEqual([{ source: picked, title: 'Mine', times: 2 }])
    expect(picks).toEqual([{ title: 'Choose a shape', extensions: ['txt'] }])
    expect(asked).toEqual([
      {
        projectId: 'p0',
        label: 'Make a new Note?',
        lines: ['Kind: Note, of Kit', 'Id: note-1', 'title: Mine', 'source: shape.txt (7 bytes), the file you chose'],
        timeoutMs: YES_TIMEOUT_MS
      }
    ])
    expect(JSON.stringify([asked, answer])).not.toContain('my-private-folder')
  })

  describe('as a reference', () => {
    const listedAs = (): unknown => JSON.parse(readFileSync(join(project.dir, 'molda.json'), 'utf8')).items[0].reference

    test('asked for with `reference: true`, it is a reference, and the question says so', async () => {
      expect(await make(project, 'kit', spec({ reference: true }))).toEqual({ id: 'note-1' })
      expect(listedAs()).toBe(true)
      expect(asked[0]!.lines.slice(0, 3)).toEqual(['Kind: Note, of Kit', 'Id: note-1', 'Reference: yes'])
      // It is no part of the kind's input.
      expect(handed).toEqual([{ source: picked, times: 2 }])
    })

    test('the kind starts it as one, unless the argument says it is not', async () => {
      kind.startsAsReference = true
      await make(project, 'kit', spec())
      expect(listedAs()).toBe(true)
      expect(asked[0]!.lines).toContain('Reference: yes')
      await make(project, 'kit', spec({ reference: false }))
      expect(asked[1]!.lines.join('\n')).not.toContain('Reference')
      expect(JSON.parse(readFileSync(join(project.dir, 'molda.json'), 'utf8')).items[1]).not.toHaveProperty('reference')
    })

    test('with no argument and a kind that does not start one, it is an item like any, with no line about it', async () => {
      await make(project, 'kit', spec())
      expect(listedAs()).toBeUndefined()
      expect(asked[0]!.lines.join('\n')).not.toContain('Reference')
    })

    test('a `reference` that is not true or false is refused before anyone is asked', async () => {
      expect(await refusal(make(project, 'kit', spec({ reference: 'yes' })))).toBe('reference is true or false.')
      expect(asked).toEqual([])
      untouched()
    })

    test('a no makes nothing of it', async () => {
      answers = () => ({ yes: false })
      expect(await make(project, 'kit', spec({ reference: true }))).toBeNull()
      untouched()
    })
  })

  const WARNING = 'This file is over 64 MB. If a copy of it is kept in your project, the project grows by as much.'

  test.each<[number, string, boolean]>([
    [1, '1 byte', false],
    [2048, '2 KB', false],
    [3.5 * 1024 * 1024, '3.5 MB', false],
    [64 * 1024 * 1024, '64 MB', false],
    [64 * 1024 * 1024 + 1, '64 MB', true],
    [212.4 * 1024 * 1024, '212 MB', true]
  ])('the question names the size of a file of %d bytes, and warns of one over 64 MiB', async (bytes, said, warned) => {
    // A sparse file: its size, and none of the disk.
    truncateSync(picked, Math.round(bytes))
    await make(project, 'kit', spec())
    expect(asked[0]!.lines.slice(2)).toEqual([`source: shape.txt (${said}), the file you chose`, ...(warned ? [WARNING] : [])])
  })

  test('create is told the person chose the file, after their yes', async () => {
    await make(project, 'kit', spec())
    expect(told).toEqual([true])
  })

  test('without a pick, create is not told so', async () => {
    await make(project, 'kit', { kind: 'note', id: 'todo', input: { source: picked } })
    expect(told).toEqual([undefined])
  })

  test('a no to a large file makes nothing', async () => {
    truncateSync(picked, 65 * 1024 * 1024)
    answers = () => ({ yes: false })
    expect(await make(project, 'kit', spec())).toBeNull()
    expect(asked[0]!.lines).toContain(WARNING)
    untouched()
  })

  test('a picked file that cannot be looked at is asked about with no size', async () => {
    chooses = join(away, 'gone.txt')
    await make(project, 'kit', spec())
    expect(asked[0]!.lines.slice(2)).toEqual(['source: gone.txt, the file you chose'])
  })

  test.each<[string, unknown]>([['a no', { yes: false }], ['nothing that is a yes', { yes: 'yes' }], ['no answer at all', null]])(
    '%s makes nothing',
    async (_what, answer) => {
      answers = () => answer
      expect(await make(project, 'kit', spec())).toBeNull()
      expect(asked).toHaveLength(1)
      untouched()
    }
  )

  test('nothing picked asks nothing and makes nothing', async () => {
    chooses = null
    expect(await make(project, 'kit', spec())).toBeNull()
    expect(asked).toEqual([])
    untouched()
  })

  test('without a pick, no dialog for a file is opened, and the yes lists each value on a line of its own', async () => {
    await make(project, 'kit', { kind: 'note', id: 'todo', input: { source: 'two\nlines  of\ttext', times: 3, title: 'x'.repeat(500) } })
    expect(picks).toEqual([])
    expect(asked[0]!.lines).toEqual(['Kind: Note, of Kit', 'Id: todo', 'source: two lines of text', 'times: 3', `title: ${'x'.repeat(200 - 'title: …'.length)}…`])
    expect(book.get().items.map((one) => one.id)).toEqual(['todo'])
  })

  test.each<[string, unknown, RegExp]>([
    ['no spec', undefined, /takes \{ kind, id\?, reference\?, input\?, pick\? \}/],
    ['a kind the toolkit does not have', { kind: 'drawing' }, /Kit has no item kind "drawing"/],
    ['an id that is none', { kind: 'note', id: 'No', pick }, /An item's id is/],
    ['input that is no object', { kind: 'note', input: 'x' }, /input is an object/],
    ['a pick with no key', { kind: 'note', pick: { title: 'T', extensions: [] } }, /pick takes \{ key, title, extensions \}/],
    ['extensions that are not', { kind: 'note', pick: { ...pick, extensions: ['../x'] } }, /pick takes \{ key, title, extensions \}/],
    ['a pick for a field the kind does not take', { kind: 'note', pick: { ...pick, key: 'other' } }, /A new Note of Kit takes no input "other"/],
    ['a value of its own where the file goes', { kind: 'note', input: { source: '/etc/hosts' }, pick }, /input already has "source"/]
  ])('refuses %s before any dialog', async (_what, asks, words) => {
    await expect(make(project, 'kit', asks)).rejects.toThrow(words)
    expect(picks).toEqual([])
    expect(asked).toEqual([])
    untouched()
  })

  test('refuses input the kind does not take before the yes', async () => {
    await expect(make(project, 'kit', spec({ input: { times: 'often' } }))).rejects.toThrow('The input of a new Note of Kit is wrong:')
    expect(asked).toEqual([])
    untouched()
  })

  test('no refusal after the pick holds the file’s folder', async () => {
    kind.createInput = { source: z.string().refine(() => false, { error: `not a shape: ${picked}` }) }
    const read = await refusal(make(project, 'kit', spec()))
    expect(read).toContain('not a shape: shape.txt')
    expect(read).not.toContain('my-private-folder')

    kind.createInput = { source: z.string() }
    // What a toolkit says may be the path as it is, as JSON writes it, or where a link leads.
    const link = join(root, 'linked.txt')
    symlinkSync(picked, link)
    chooses = link
    kind.create = () => {
      throw new Error(`ENOENT: ${JSON.stringify(link)}, really ${picked}, beside ${join(away, 'other.bin')}`)
    }
    const made = await refusal(make(project, 'kit', spec()))
    expect(made).toContain('Kit could not make note-1: ENOENT: "linked.txt", really shape.txt, beside other.bin')
    expect(made).not.toContain(root + '/my-private-folder')
    expect(made).not.toContain(link)
  })

  test('a question that is not answered makes nothing, and says so', async () => {
    answers = () => {
      throw new NoAnswer('the window did not answer in 300 s')
    }
    await expect(make(project, 'kit', spec())).rejects.toThrow('The question about the new item was not answered (the window did not answer in 300 s), so nothing was made.')
    untouched()
  })

  test('asks about one at a time, and about the next once that one is done', async () => {
    let answer: (value: unknown) => void = () => {}
    answers = () => new Promise((resolve) => (answer = resolve))
    const first = make(project, 'kit', spec())
    await expect.poll(() => asked.length).toBe(1)
    await expect(make(project, 'kit', spec())).rejects.toThrow('MOLDA is asking about another new item.')
    answer({ yes: false })
    expect(await first).toBeNull()
    answers = () => ({ yes: true })
    expect(await make(project, 'kit', spec())).toEqual({ id: 'note-1' })
  })

  test('an id taken while the person was asked is refused, and what took it is left as it was', async () => {
    answers = async () => {
      mkdirSync(join(project.dir, 'note-1'))
      writeFileSync(join(project.dir, 'note-1', 'mine.txt'), 'keep')
      return { yes: true }
    }
    await expect(make(project, 'kit', spec())).rejects.toThrow('The folder note-1 is there already and is not empty.')
    expect(readFileSync(join(project.dir, 'note-1', 'mine.txt'), 'utf8')).toBe('keep')
    expect(existsSync(join(project.dir, 'molda.json'))).toBe(false)
  })
})

describe('New item, the host’s own form', () => {
  let newOne: ReturnType<typeof newItem>
  const press = (id = 'shape', over: { toolkit?: string; kind?: string } = {}) => newOne(project, { toolkit: 'kit', kind: 'note', id, ...over })

  beforeEach(() => {
    // The kind takes one file, which it names itself.
    kind = { ...kind, createInput: { source: z.string(), times: z.number().default(2) }, createPick: pick }
    newOne = newItem({ items, createFor: make })
  })

  test('a kind with a pick asks for the file, then the yes, and makes the item with the path in its field', async () => {
    expect(await press()).toEqual({ id: 'shape' })
    expect(picks).toEqual([{ title: 'Choose a shape', extensions: ['txt'] }])
    expect(handed).toEqual([{ source: picked, times: 2 }])
    expect(asked).toHaveLength(1)
    expect(asked[0]!.lines).toEqual(['Kind: Note, of Kit', 'Id: shape', 'source: shape.txt (7 bytes), the file you chose'])
  })

  test('the path stays with the toolkit’s main side: not in the question, the answer, or a refusal', async () => {
    expect(JSON.stringify([asked, await press()])).not.toContain('my-private-folder')
    kind = { ...kind, create: () => { throw new Error(`cannot read ${picked}`) } }
    const words = await refusal(press('other'))
    expect(words).toContain('cannot read shape.txt')
    expect(words).not.toContain('my-private-folder')
  })

  test('a file over 64 MiB is warned of in the question', async () => {
    truncateSync(picked, 65 * 1024 * 1024)
    await press()
    expect(asked[0]!.lines).toContain('This file is over 64 MB. If a copy of it is kept in your project, the project grows by as much.')
  })

  test('no file picked, or a no to the question, makes nothing and says nothing', async () => {
    chooses = null
    expect(await press()).toBeNull()
    expect(asked).toEqual([])
    chooses = picked
    answers = () => ({ yes: false })
    expect(await press()).toBeNull()
    untouched()
  })

  test('what the window sends is only the kind and the id: the pick is the kind’s, never the window’s', async () => {
    const sneaky = newOne(project, { toolkit: 'kit', kind: 'note', id: 'shape', pick: { key: 'times', title: 'x', extensions: [] }, input: { source: '/etc/passwd' } } as never)
    await sneaky
    expect(picks).toEqual([{ title: 'Choose a shape', extensions: ['txt'] }])
    expect(handed).toEqual([{ source: picked, times: 2 }])
  })

  test('a kind with no pick is made with a press, with no dialog and no question', async () => {
    kind = { kind: 'note', name: 'Note', create: (_item, ctx) => (handed.push(ctx.input), { 'note.md': 'x' }) }
    expect(await press()).toMatchObject({ id: 'shape' })
    expect(picks).toEqual([])
    expect(asked).toEqual([])
    expect(handed).toEqual([{}])
  })

  test('a kind that needs more than the file is refused in words that send the person to Claude, before any dialog', async () => {
    kind = { ...kind, createInput: { source: z.string(), scale: z.number() } }
    expect(await refusal(press())).toBe('A Note of Kit needs more than a file to be made. Ask Claude to make one.')
    expect(picks).toEqual([])
    untouched()
  })

  test('a kind whose pick names a field that is no string, which the host could not tell at the load, is refused in words at the first one', async () => {
    kind = { ...kind, createInput: { times: z.number() }, createPick: { ...pick, key: 'times' } }
    const words = await refusal(press())
    expect(words).toContain('The input of a new Note of Kit is wrong')
    expect(words).not.toContain('my-private-folder')
    untouched()
  })
})
