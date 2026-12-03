import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ORIGIN } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import type { ItemEntry, ProjectFile } from '../shared/projectFile'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'

let root: string
let project: ProjectInfo
let notices: Notices
let loaded: string[]

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-book-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0', dir, name: 'lamp' }
  notices = new Notices(() => {})
  loaded = ['kit', 'other']
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

const path = (): string => join(project.dir, 'molda.json')
const onDisk = (): string => readFileSync(path(), 'utf8')
const open = (): Promise<ProjectBook> => ProjectBook.open(project, { notices, loadedToolkits: () => loaded })
const said = (): string[] => notices.held().map((n) => n.text)

const item = (id: string): ItemEntry => ({ id, toolkit: 'kit', kind: 'note', folder: id, frame: ORIGIN, extra: {} })
const adding =
  (id: string) =>
  (file: ProjectFile): ProjectFile => ({ ...file, items: [...file.items, item(id)] })
const ids = (book: ProjectBook): string[] => book.get().items.map((i) => i.id)

const text = (more: Record<string, unknown> = {}): string => JSON.stringify({ format: 1, name: 'lamp', toolkits: ['kit'], items: [], ...more })
const stored = (id: string) => ({ id, toolkit: 'kit', kind: 'note', folder: id })

const CHANGED = 'molda.json in lamp was changed outside MOLDA, so MOLDA did not write over it. It now shows the file as it is: make the change again.'
const unreadable = (why: string): string => `molda.json in lamp cannot be read: ${why}. MOLDA will not change it until it can.`

describe('no file', () => {
  it('has no items, every toolkit loaded when it opened, and writes nothing', async () => {
    const book = await open()
    loaded = ['late']
    expect(book.get()).toEqual({ format: 1, name: 'lamp', toolkits: ['kit', 'other'], items: [], links: [], extra: {} })
    expect(book.writable).toBe(true)
    expect(readdirSync(project.dir)).toEqual([])
    expect(said()).toEqual([])
  })

  it('writes the file at the first change, with format 1 and nothing left beside it', async () => {
    const book = await open()
    await book.change(adding('todo'))
    expect(JSON.parse(onDisk())).toMatchObject({ format: 1, name: 'lamp', toolkits: ['kit', 'other'], items: [{ id: 'todo' }] })
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
    expect(ids(book)).toEqual(['todo'])
  })

  it('does not write over a file made since it opened', async () => {
    const book = await open()
    writeFileSync(path(), text({ items: [stored('theirs')] }))
    await expect(book.change(adding('mine'))).rejects.toThrow(CHANGED)
    expect(onDisk()).toBe(text({ items: [stored('theirs')] }))
    expect(ids(book)).toEqual(['theirs'])
  })
})

describe('a file with an item named as MOLDA keeps', () => {
  it('is read with that item left out, and is not written over', async () => {
    const content = text({ items: [stored('good'), stored('shelf')] })
    writeFileSync(path(), content)
    const book = await open()
    expect(ids(book)).toEqual(['good'])
    expect(book.writable).toBe(false)
    expect(said().join('\n')).toContain('"shelf" is a name MOLDA keeps, so no item or link can have it.')
    await expect(book.change(adding('mine'))).rejects.toThrow('has problems')
    expect(onDisk()).toBe(content)
  })
})

describe('a file that is read', () => {
  it('shows what it holds, and keeps the keys it does not know through a change', async () => {
    writeFileSync(path(), text({ later: { a: 1 }, items: [{ ...stored('todo'), colour: 'red' }] }))
    const book = await open()
    expect(ids(book)).toEqual(['todo'])
    await book.change(adding('ideas'))
    const written = JSON.parse(onDisk())
    expect(written.later).toEqual({ a: 1 })
    expect(written.items[0].colour).toBe('red')
    expect(written.items.map((i: { id: string }) => i.id)).toEqual(['todo', 'ideas'])
    expect(said()).toEqual([])
  })

  it('lands two quick changes, in their order', async () => {
    const book = await open()
    await Promise.all([book.change(adding('one')), book.change(adding('two'))])
    expect(ids(book)).toEqual(['one', 'two'])
    expect(JSON.parse(onDisk()).items.map((i: { id: string }) => i.id)).toEqual(['one', 'two'])
    expect(said()).toEqual([])
  })

  it('is changed by `change` alone: not through what `get` or `change` hand out', async () => {
    const book = await open()
    book.get().toolkits.push('sneaked')
    await expect(
      book.change((file) => {
        file.toolkits.push('half-done')
        throw new Error('no')
      })
    ).rejects.toThrow('no')
    expect(book.get().toolkits).toEqual(['kit', 'other'])
    expect(existsSync(path())).toBe(false)
  })

  it('goes on after a change that failed', async () => {
    const book = await open()
    const failed = book.change(() => {
      throw new Error('no')
    })
    const next = book.change(adding('todo'))
    await expect(failed).rejects.toThrow('no')
    await next
    expect(ids(book)).toEqual(['todo'])
  })

  it('refuses a change whose file it could not read back whole, and writes nothing', async () => {
    writeFileSync(path(), text())
    const book = await open()
    await expect(book.change(adding('Not An Id'))).rejects.toThrow("An item's id is")
    expect(onDisk()).toBe(text())
    expect(ids(book)).toEqual([])
  })

  it('tells whoever listens of each change, until they stop, and one that throws stops nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const book = await open()
    const heard: string[][] = []
    book.onChange(() => {
      throw new Error('listener')
    })
    const stop = book.onChange((file) => heard.push(file.items.map((i) => i.id)))
    await book.change(adding('one'))
    stop()
    await book.change(adding('two'))
    expect(heard).toEqual([['one']])
    expect(logged).toHaveBeenCalledTimes(2)
  })
})

describe('a file that cannot be read', () => {
  it.each([
    ['is not JSON', '{ nope', /^molda\.json in lamp cannot be read: it is not JSON: .+[^.]\. MOLDA will not change it until it can\.$/],
    ['has a format this MOLDA does not know', '{"format": 2}', /cannot be read: its format is 2, and this MOLDA reads format 1\. MOLDA will not/]
  ])('%s: a notice, no items, and a change leaves it as it was', async (_what, content, words) => {
    writeFileSync(path(), content)
    const book = await open()
    expect(book.writable).toBe(false)
    expect(ids(book)).toEqual([])
    expect(said()).toEqual([expect.stringMatching(words)])
    const fn = vi.fn(adding('todo'))
    await expect(book.change(fn)).rejects.toThrow(said()[0])
    expect(fn).not.toHaveBeenCalled()
    expect(onDisk()).toBe(content)
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
  })

  it('is not UTF-8 text: a write would not keep its bytes', async () => {
    const bytes = Buffer.concat([Buffer.from('{"format":1,"name":"'), Buffer.from([0xff]), Buffer.from('","toolkits":[],"items":[]}')])
    writeFileSync(path(), bytes)
    const book = await open()
    expect(said()).toEqual([unreadable('it is not UTF-8 text')])
    await expect(book.change(adding('todo'))).rejects.toThrow('cannot be read')
    expect(readFileSync(path())).toEqual(bytes)
  })

  it('is a folder', async () => {
    mkdirSync(path())
    const book = await open()
    expect(said()).toEqual([unreadable('it is not a file')])
    expect(book.writable).toBe(false)
  })

  it('is a link: it is not followed, and stays a link', async () => {
    const outside = join(root, 'outside.json')
    writeFileSync(outside, text({ items: [stored('theirs')] }))
    symlinkSync(outside, path())
    const book = await open()
    expect(said()).toEqual([unreadable('it is a link, not a file')])
    expect(ids(book)).toEqual([])
    await expect(book.change(adding('todo'))).rejects.toThrow('cannot be read')
    expect(lstatSync(path()).isSymbolicLink()).toBe(true)
    expect(readFileSync(outside, 'utf8')).toBe(text({ items: [stored('theirs')] }))
  })

  it('is said again by each open that finds it so', async () => {
    writeFileSync(path(), '[]')
    await open()
    await open()
    // The window shows an id once: a second open under the first's id would be silent.
    expect(new Set(notices.held().map((n) => n.id)).size).toBe(2)
  })
})

describe('a file with problems', () => {
  it('shows the good items, says each line once, and a change leaves it byte for byte', async () => {
    const content = `${text({ items: [stored('good'), { ...stored('bad'), folder: 'elsewhere' }] })}  \n\n`
    writeFileSync(path(), content)
    const book = await open()
    expect(ids(book)).toEqual(['good'])
    expect(book.writable).toBe(false)
    const words = 'molda.json in lamp has problems MOLDA will not write over: items[1] is left out: its folder must be its id, "bad". Fix them, then make the change again.'
    expect(said()).toEqual([words])
    await expect(book.change(adding('todo'))).rejects.toThrow(words)
    await expect(book.change(adding('again'))).rejects.toThrow(words)
    expect(onDisk()).toBe(content)
    expect(said()).toEqual([words])
  })

  it('holds a number a write would change: the items are shown, and the file is left byte for byte', async () => {
    const content = `{"format":1,"name":"Lamp","toolkits":["kit"],"items":[${JSON.stringify(stored('good'))}],"serial":12345678901234567890}\n`
    writeFileSync(path(), content)
    const book = await open()
    expect(ids(book)).toEqual(['good'])
    expect(book.writable).toBe(false)
    await expect(book.change(adding('todo'))).rejects.toThrow('serial is 12345678901234567890')
    expect(onDisk()).toBe(content)
  })

  it('lists every line in its one notice', async () => {
    writeFileSync(path(), text({ items: [7, 8] }))
    await open()
    expect(said()).toEqual([
      'molda.json in lamp has problems MOLDA will not write over: items[0] is left out: it is not an object. items[1] is left out: it is not an object. Fix them, then make the change again.'
    ])
  })
})

describe('a file that was refused, and is fixed by hand while the project is open', () => {
  const AGAIN = 'molda.json in lamp reads again.'
  const broken: Array<[string, string]> = [
    ['one that could not be read', '{ nope'],
    ['one with problems', text({ items: [{ ...stored('theirs'), folder: 'elsewhere' }] })]
  ]

  it.each(broken)('%s: the next change reads it, says so, and lands in it', async (_what, content) => {
    writeFileSync(path(), content)
    const book = await open()
    const heard: string[][] = []
    book.onChange((file) => heard.push(file.items.map((i) => i.id)))
    const [refusal] = said()
    writeFileSync(path(), text({ later: 1, items: [stored('theirs')] }))
    await book.change(adding('mine'))
    expect(JSON.parse(onDisk())).toMatchObject({ later: 1, items: [{ id: 'theirs' }, { id: 'mine' }] })
    expect(said()).toEqual([refusal, AGAIN])
    expect(heard).toEqual([['theirs'], ['theirs', 'mine']])
    expect(book.writable).toBe(true)
  })

  it.each(broken)('%s: reading it again takes it with no change', async (_what, content) => {
    writeFileSync(path(), content)
    const book = await open()
    writeFileSync(path(), text({ items: [stored('theirs')] }))
    await book.readAgain()
    expect(ids(book)).toEqual(['theirs'])
    expect(book.writable).toBe(true)
    expect(onDisk()).toBe(text({ items: [stored('theirs')] }))
  })

  it('stays refused while it is as it was, saying nothing more', async () => {
    writeFileSync(path(), '{ nope')
    const book = await open()
    const heard = vi.fn()
    book.onChange(heard)
    const [refusal] = said()
    await expect(book.change(adding('mine'))).rejects.toThrow(refusal)
    await book.readAgain()
    expect(said()).toEqual([refusal])
    expect(heard).not.toHaveBeenCalled()
  })

  it('that is broken another way is told of, and shown as it is now', async () => {
    writeFileSync(path(), '{ nope')
    const book = await open()
    const content = text({ items: [stored('good'), 7] })
    writeFileSync(path(), content)
    await expect(book.change(adding('mine'))).rejects.toThrow('items[1] is left out: it is not an object')
    expect(said()).toHaveLength(2)
    expect(ids(book)).toEqual(['good'])
    expect(onDisk()).toBe(content)
  })

  it('whose good items change is shown anew, with nothing more said', async () => {
    writeFileSync(path(), text({ items: [stored('one'), 7] }))
    const book = await open()
    writeFileSync(path(), text({ items: [stored('two'), 7] }))
    await expect(book.change(adding('mine'))).rejects.toThrow('has problems')
    expect(ids(book)).toEqual(['two'])
    expect(said()).toHaveLength(1)
  })

  it('by being removed: it is not made again by the change that found it gone', async () => {
    writeFileSync(path(), '{ nope')
    const book = await open()
    rmSync(path())
    await expect(book.change(adding('mine'))).rejects.toThrow(CHANGED)
    expect(existsSync(path())).toBe(false)
    await book.change(adding('mine'))
    expect(ids(book)).toEqual(['mine'])
  })

  it('is left refused when the project folder is gone', async () => {
    writeFileSync(path(), '{ nope')
    const book = await open()
    rmSync(project.dir, { recursive: true })
    await expect(book.change(adding('mine'))).rejects.toThrow('cannot be read')
    expect(said()).toHaveLength(1)
    expect(existsSync(project.dir)).toBe(false)
  })
})

describe('a file changed outside MOLDA while the project is open', () => {
  it('is not written over: a notice, the book takes it, and the next change is of it', async () => {
    writeFileSync(path(), text())
    const book = await open()
    const heard: string[][] = []
    book.onChange((file) => heard.push(file.items.map((i) => i.id)))
    const theirs = text({ items: [stored('theirs')] })
    writeFileSync(path(), theirs)
    const fn = vi.fn(adding('mine'))
    await expect(book.change(fn)).rejects.toThrow(CHANGED)
    expect(fn).not.toHaveBeenCalled()
    expect(onDisk()).toBe(theirs)
    expect(said()).toEqual([CHANGED])
    expect(ids(book)).toEqual(['theirs'])
    expect(heard).toEqual([['theirs']])
    await book.change(adding('mine'))
    expect(JSON.parse(onDisk()).items.map((i: { id: string }) => i.id)).toEqual(['theirs', 'mine'])
  })

  it('is told of each time', async () => {
    const book = await open()
    for (const name of ['one', 'two']) {
      writeFileSync(path(), text({ toolkits: [name] }))
      await expect(book.change(adding('mine'))).rejects.toThrow(CHANGED)
    }
    expect(new Set(notices.held().map((n) => n.id)).size).toBe(2)
  })

  it('is by content: the same bytes written again are no change', async () => {
    writeFileSync(path(), text())
    const book = await open()
    writeFileSync(path(), text())
    await book.change(adding('todo'))
    expect(ids(book)).toEqual(['todo'])
  })

  it('into one that cannot be read: both are said, and nothing is written from then on', async () => {
    writeFileSync(path(), text({ items: [stored('todo')] }))
    const book = await open()
    writeFileSync(path(), '{ half')
    await expect(book.change(adding('mine'))).rejects.toThrow(CHANGED)
    expect(said()).toEqual([CHANGED, expect.stringContaining('cannot be read: it is not JSON')])
    expect(book.writable).toBe(false)
    expect(ids(book)).toEqual([])
    await expect(book.change(adding('mine'))).rejects.toThrow('cannot be read')
    expect(onDisk()).toBe('{ half')
  })

  it('by being removed: it is not made again by the change that found it gone', async () => {
    writeFileSync(path(), text({ items: [stored('todo')] }))
    const book = await open()
    loaded = ['late']
    rmSync(path())
    await expect(book.change(adding('mine'))).rejects.toThrow(CHANGED)
    expect(existsSync(path())).toBe(false)
    expect(book.get()).toMatchObject({ items: [], toolkits: ['kit', 'other'] })
  })
})

describe('a project folder that is gone', () => {
  it.each([
    ['before its first file', false],
    ['with its file', true]
  ])('%s is not brought back', async (_when, withFile) => {
    if (withFile) writeFileSync(path(), text({ items: [stored('todo')] }))
    const book = await open()
    const before = book.get()
    rmSync(project.dir, { recursive: true })
    await expect(book.change(adding('mine'))).rejects.toThrow(`molda.json in lamp was not written: ${project.dir} is not there.`)
    expect(existsSync(project.dir)).toBe(false)
    expect(book.get()).toEqual(before)
    expect(said()).toEqual([])
  })
})

describe("the project's name", () => {
  it("is the one its file has, on the project as it is open, and the folder's name with no file", async () => {
    await open()
    expect(project.name).toBe('lamp')
    writeFileSync(path(), text({ name: 'Desk lamp' }))
    await open()
    expect(project.name).toBe('Desk lamp')
  })

  it('follows a change, which writes it as given, and a file with no file changed gets the folder name', async () => {
    const book = await open()
    await book.change((file) => ({ ...file, name: 'Candeeiro da sala' }))
    expect(project.name).toBe('Candeeiro da sala')
    expect(JSON.parse(onDisk()).name).toBe('Candeeiro da sala')
    expect(readdirSync(project.dir)).toEqual(['molda.json'])
  })

  it("is the folder's again once the file cannot be read, or is gone", async () => {
    writeFileSync(path(), text({ name: 'Desk lamp' }))
    const book = await open()
    writeFileSync(path(), 'not json')
    await expect(book.change(adding('a'))).rejects.toThrow('was changed outside')
    expect(project.name).toBe('lamp')
    rmSync(path())
    await book.readAgain().catch(() => {})
    expect(project.name).toBe('lamp')
    // What is written then names it as the folder is named, not as it was.
    await book.change(adding('b'))
    expect(JSON.parse(onDisk()).name).toBe('lamp')
  })
})
