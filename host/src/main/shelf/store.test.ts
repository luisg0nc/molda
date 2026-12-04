import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ItemInfo, ShelfKindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { MAX_SHELF_ENTRY_BYTES, MOST_SHELF_ENTRIES, SHELF_READ_TIMEOUT_MS } from '../../shared/shelf'
import type { PreviewKey, PreviewPicture } from '../../shared/preview'
import { tellsCapitalsApart } from '../../test/disk'
import { type ShelfDeps, ShelfStore } from './store'

let root: string
let shelf: string
let project: ProjectInfo
let kinds: Map<string, ShelfKindDef>
let logged: string[]
let off: Set<string>
let picked: string | null
let store: ShelfStore
let version = '1.0.0'
let asked: PreviewKey[]
let makes: Array<() => Promise<unknown>>
let answer: PreviewPicture | null

/** A kind that knows a folder with a `snippet.md`, whose first line is what it is. */
const snippet: ShelfKindDef = {
  kind: 'snippet',
  name: 'Snippet',
  into: ['note'],
  read: async (dir) => {
    const file = join(dir, 'snippet.md')
    return existsSync(file) ? { name: 'A snippet', line: readFileSync(file, 'utf8').trim(), problems: [] } : null
  },
  place: (entry) => `box/shelf/${entry.id}`
}

let ids: string[]

const items = (): ItemInfo[] => ids.map((id) => ({ id, toolkit: 'example', kind: 'note', dir: join(project.dir, id) }))

const deps = (): ShelfDeps => ({
  dir: () => shelf,
  items: {
    all: () => items(),
    find: async (_project, id) => {
      const item = items().find((one) => one.id === id)
      if (!item) return { problem: `there is no item ${JSON.stringify(id)}` }
      return off.has(id) ? { problem: 'Example is switched off in this project' } : { item, kind: { kind: 'note', name: 'Note' } }
    },
    list: async () => items().map((item) => ({ id: item.id, toolkit: item.toolkit, kind: item.kind, state: off.has(item.id) ? 'toolkit-off' : 'ready' }) as never)
  },
  kinds: (toolkit) => (toolkit === 'example' ? kinds : new Map()),
  toolkitName: (id) => (id === 'example' ? 'Example' : id),
  pickFolder: async () => picked,
  keepFolder: async (dir) => void (shelf = dir),
  log: (id, message) => logged.push(`${id}: ${message}`),
  toolkitVersion: (id) => (id === 'example' ? version : undefined),
  previews: { ask: async (key, make, wanted) => (asked.push(key), makes.push(() => make('/out', wanted ?? new AbortController().signal)), answer) }
})

/** `<item>/<folder>/snippet.md` with this text. */
function write(item: string, folder: string, text: string): string {
  const dir = join(project.dir, item, folder)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'snippet.md'), text)
  return dir
}

const put = (over: Partial<{ item: string; folder: string; id: string; name: string; replaces: number }> = {}) => store.put(project, { item: 'a', folder: 'mine', id: 'm3_insert', name: 'M3 insert', ...over })
const shelfJson = (id = 'm3_insert') => JSON.parse(readFileSync(join(shelf, id, 'shelf.json'), 'utf8'))

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda shelf-')))
  shelf = join(root, 'shelf')
  project = { id: 'p000000000000', dir: join(root, 'lamp'), name: 'lamp' }
  ids = ['a', 'b']
  for (const id of ids) mkdirSync(join(project.dir, id), { recursive: true })
  kinds = new Map([['snippet', snippet]])
  logged = []
  off = new Set()
  picked = null
  version = '1.0.0'
  asked = []
  makes = []
  answer = null
  store = new ShelfStore(deps())
  write('a', 'mine', 'first\n')
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

// The card is the person's yes for a write of the shelf's, so it says what the yes does, as the shelf stands.
describe('what the card of a call says a yes does', () => {
  const PUT = 'mcp__molda__shelf_put'
  const USE = 'mcp__molda__shelf_use'
  const input = { item: 'a', folder: 'mine', id: 'm3_insert', name: 'M3 insert' }
  const card = (tool: string, args: unknown) => store.card(project, tool, args)

  const words = (tool: string, args: unknown) => card(tool, args)?.words
  const copyIn = (item: string) => store.use(project, { entry: 'm3_insert', item })
  const fromCopy = (item: string) => ({ ...input, item, folder: 'box/shelf/m3_insert' })
  const GONE = (version: number) => `MOLDA cannot give v${version} back, so it asks in every mode.`

  test('a put of an id that is not there is a new entry, which it says apart from its words', () => {
    expect(card(PUT, input)).toEqual({ words: 'A yes puts a/mine on the shelf as a new entry, m3_insert.', newEntry: true })
    expect(words(PUT, { ...input, folder: 'common/bolt', from: 'project' })).toBe('A yes puts common/bolt on the shelf as a new entry, m3_insert.')
    expect(words(PUT, { ...input, replaces: 1 })).toBe('There is no m3_insert on the shelf to replace, so a yes changes nothing.')
  })

  test('a put over an entry that is there says what goes, in one sentence for a copy’s update and for replaces', async () => {
    await put()
    await copyIn('b')
    expect(card(PUT, fromCopy('b'))).toEqual({ words: `A yes replaces m3_insert v1 on the shelf with b/box/shelf/m3_insert, which becomes v2. ${GONE(1)}` })
    expect(words(PUT, { ...input, replaces: 1 })).toBe(`A yes replaces m3_insert v1 on the shelf with a/mine, which becomes v2. ${GONE(1)} The copy in b stays at v1.`)
  })

  test('names the other items of the project that hold a copy of the version that goes', async () => {
    ids = ['a', 'b', 'c', 'd', 'e', 'f']
    for (const id of ids) mkdirSync(join(project.dir, id), { recursive: true })
    await put()
    await copyIn('a')
    await copyIn('b')
    expect(words(PUT, fromCopy('b'))).toContain(`${GONE(1)} The copy in a stays at v1.`)
    expect(words(PUT, { ...input, replaces: 1 })).toContain(`${GONE(1)} The copies in a and b stay at v1.`)
    for (const id of ['c', 'd', 'e']) await copyIn(id)
    expect(words(PUT, { ...input, replaces: 1 })).toContain(`${GONE(1)} The copies in a, b, c and 2 more items stay at v1.`)
    // A copy of an older version is not at the one that goes.
    await put({ replaces: 1 })
    await copyIn('f')
    expect(words(PUT, { ...input, replaces: 2 })).toContain(`${GONE(2)} The copy in f stays at v2.`)
  })

  test('does not say a copy stays when it is the folder put from, written in other capitals', async () => {
    await put()
    await copyIn('b')
    // On a computer that takes the two for one folder, such a path leads to the copy; elsewhere a second folder stands for that.
    if (tellsCapitalsApart(root)) cpSync(join(project.dir, 'b', 'box'), join(project.dir, 'b', 'Box'), { recursive: true, force: true })
    expect(words(PUT, { ...input, item: 'b', folder: 'Box/shelf/m3_insert', replaces: 1 })).toBe(`A yes replaces m3_insert v1 on the shelf with b/Box/shelf/m3_insert, which becomes v2. ${GONE(1)}`)
  })

  test('says that a yes changes nothing for a put that the shelf will refuse', async () => {
    await put()
    expect(card(PUT, input)).toEqual({ words: 'This put is from a/mine, which is no copy of m3_insert, so a yes changes nothing.' })
    expect(words(PUT, { ...input, replaces: 4 })).toBe('This put names v4, and the shelf has m3_insert v1, so a yes changes nothing.')
    await copyIn('b')
    await put({ replaces: 1 })
    expect(words(PUT, fromCopy('b'))).toBe('This put is from b/box/shelf/m3_insert, a copy of v1, and the shelf has m3_insert v2, so a yes changes nothing.')
    expect(card(PUT, { ...input, item: 'nowhere' })).toBeUndefined()
  })

  test('reads no copy through a link', async () => {
    await put()
    await copyIn('b')
    symlinkSync(join(project.dir, 'b', 'box'), join(project.dir, 'a', 'box'))
    expect(words(PUT, { ...fromCopy('a'), replaces: 1 })).toContain('The copy in b stays at v1.')
    expect(words(PUT, fromCopy('a'))).toContain('which is no copy of m3_insert')
  })

  test('a use says the folder the copy goes into, and with replace: true that its changes are lost', async () => {
    await put()
    expect(card(USE, { entry: 'm3_insert', item: 'b' })).toEqual({ words: 'A yes copies m3_insert v1 into b/box/shelf/m3_insert.' })
    expect(words(USE, { entry: 'm3_insert', item: 'b', replace: true })).toBe(
      'A yes copies m3_insert v1 into b/box/shelf/m3_insert, and any changes made in b/box/shelf/m3_insert are lost. MOLDA cannot give them back, so it asks in every mode.'
    )
  })

  test('says nothing where it cannot tell: another tool, arguments that fit nothing, an entry or an item that is not there', async () => {
    expect(card('mcp__molda__item_new', input)).toBeUndefined()
    for (const args of [null, 'x', {}, { ...input, id: 'No Id' }, { ...input, item: 7 }]) expect(card(PUT, args)).toBeUndefined()
    expect(card(USE, { entry: 'm3_insert', item: 'b' })).toBeUndefined()
    await put()
    expect(card(USE, { entry: 'm3_insert', item: 'nowhere' })).toBeUndefined()
    writeFileSync(join(shelf, 'm3_insert', 'shelf.json'), 'not json')
    expect(card(PUT, input)).toBeUndefined()
    expect(card(USE, { entry: 'm3_insert', item: 'b' })).toBeUndefined()
  })

  test('repeats no folder that could add a line to the card, and no more than 200 characters of one', () => {
    expect(words(PUT, { ...input, folder: 'mine\nA yes changes nothing' })).toBe('A yes puts a/mine A yes changes nothing on the shelf as a new entry, m3_insert.')
    expect(words(PUT, { ...input, folder: '../out' })).toBe('A yes puts a folder on the shelf as a new entry, m3_insert.')
    expect(words(PUT, { ...input, folder: 'f'.repeat(400) })!.length).toBeLessThan(280)
  })
})

describe('putting a folder on the shelf', () => {
  test('copies it with its shelf.json, which says whose it is and where it came from', async () => {
    expect(await put()).toMatchObject({ id: 'm3_insert', version: 1, kindName: 'Snippet', problems: [] })
    expect(readFileSync(join(shelf, 'm3_insert', 'files', 'snippet.md'), 'utf8')).toBe('first\n')
    expect(shelfJson()).toEqual({ format: 1, id: 'm3_insert', toolkit: 'example', kind: 'snippet', name: 'M3 insert', version: 1, madeAt: expect.any(String), from: { project: 'lamp', item: 'a' } })
    expect(readdirSync(shelf)).toEqual(['m3_insert'])
  })

  test('again, is its next version, whole', async () => {
    await put()
    writeFileSync(join(project.dir, 'a', 'mine', 'old.txt'), 'x')
    await put({ replaces: 1 })
    rmSync(join(project.dir, 'a', 'mine', 'old.txt'))
    write('a', 'mine', 'second\n')
    expect(await put({ replaces: 2 })).toMatchObject({ version: 3 })
    expect(readdirSync(join(shelf, 'm3_insert', 'files'))).toEqual(['snippet.md'])
    expect(readdirSync(shelf)).toEqual(['m3_insert'])
  })

  describe('of an id that is on the shelf already', () => {
    const copyOf = join('b', 'box', 'shelf', 'm3_insert')
    const fromCopy = (over: Partial<{ id: string; replaces: number }> = {}) => put({ item: 'b', folder: 'box/shelf/m3_insert', ...over })
    const copyFile = (item = 'b') => JSON.parse(readFileSync(join(project.dir, item, 'box', 'shelf', 'm3_insert', '.shelf.json'), 'utf8'))

    beforeEach(async () => {
      await put()
      await store.use(project, { entry: 'm3_insert', item: 'b' })
    })

    test('from a folder that is no copy of it is refused, and says how it is updated', async () => {
      write('a', 'mine', 'second\n')
      await expect(put()).rejects.toThrow(/m3_insert is on the shelf already, as v1.*copy of it.*replaces: 1/s)
      expect(shelfJson().version).toBe(1)
      expect(readFileSync(join(shelf, 'm3_insert', 'files', 'snippet.md'), 'utf8')).toBe('first\n')
      expect(existsSync(join(project.dir, 'a', 'mine', '.shelf.json'))).toBe(false)
    })

    test.each(['', '{}', '{"entry":"other","version":1,"copiedAt":""}'])('from a folder whose .shelf.json is %j is no copy of it either', async (text) => {
      write('a', 'mine', 'second\n')
      if (text) writeFileSync(join(project.dir, 'a', 'mine', '.shelf.json'), text)
      await expect(put()).rejects.toThrow('is on the shelf already, as v1')
      expect(shelfJson().version).toBe(1)
    })

    test('from the copy that its own .shelf.json names is its next version, and the copy is marked as that version', async () => {
      write('b', 'box/shelf/m3_insert', 'second\n')
      expect(await fromCopy()).toMatchObject({ id: 'm3_insert', version: 2 })
      expect(readFileSync(join(shelf, 'm3_insert', 'files', 'snippet.md'), 'utf8')).toBe('second\n')
      expect(readdirSync(join(shelf, 'm3_insert', 'files'))).toEqual(['snippet.md'])
      expect(copyFile()).toEqual({ entry: 'm3_insert', version: 2, copiedAt: expect.any(String), hash: expect.any(String) })
      expect(readdirSync(join(project.dir, copyOf)).sort()).toEqual(['.shelf.json', 'snippet.md'])
    })

    // Some computers take .Shelf.json and .shelf.json for one file, so MOLDA's note would be written over it.
    test('over a folder with a file of the person’s named like the note in other capitals is refused, and nothing is written', async () => {
      write('b', 'box/shelf/m3_insert', 'second\n')
      // Where the disk takes the two names for one, theirs can only stand in the note's place: the folder then says it is
      // a copy of nothing, so the put names the version it replaces.
      const oneFile = !tellsCapitalsApart(root)
      if (oneFile) rmSync(join(project.dir, copyOf, '.shelf.json'))
      writeFileSync(join(project.dir, copyOf, '.Shelf.json'), 'theirs')
      const note = oneFile ? null : copyFile()
      await expect(fromCopy(oneFile ? { replaces: 1 } : {})).rejects.toThrow('.Shelf.json is in the way: MOLDA keeps its note of a copy under the name .shelf.json, and some computers take the two for one file. Rename or move it. Nothing was written.')
      expect(shelfJson().version).toBe(1)
      expect(readdirSync(join(project.dir, copyOf))).toContain('.Shelf.json')
      expect(readFileSync(join(project.dir, copyOf, '.Shelf.json'), 'utf8')).toBe('theirs')
      if (!oneFile) expect(copyFile()).toEqual(note)
    })

    test('leaves the other copies as they were, behind, until they are used again', async () => {
      await store.use(project, { entry: 'm3_insert', item: 'a' })
      write('b', 'box/shelf/m3_insert', 'second\n')
      await fromCopy()
      expect(copyFile('a')).toMatchObject({ version: 1 })
      expect((await store.list(project)).entries[0]!.items).toEqual([{ item: 'a', has: 1 }, { item: 'b', has: 2 }])
      expect(await store.use(project, { entry: 'm3_insert', item: 'a' })).toMatchObject({ version: 2, replaced: 1 })
    })

    test('the copy it was put from can be used again at once, and is not seen as changed', async () => {
      write('b', 'box/shelf/m3_insert', 'second\n')
      await fromCopy()
      expect(await store.use(project, { entry: 'm3_insert', item: 'b' })).toMatchObject({ version: 2, replaced: 2 })
    })

    test('from a copy of an older version is refused: the newer version would be lost', async () => {
      write('b', 'box/shelf/m3_insert', 'second\n')
      await fromCopy()
      await store.use(project, { entry: 'm3_insert', item: 'a' }) // a holds v2
      write('b', 'box/shelf/m3_insert', 'third\n')
      await fromCopy() // the shelf has v3
      await expect(put({ item: 'a', folder: 'box/shelf/m3_insert' })).rejects.toThrow(/copy of v2.*the shelf has v3.*shelf_use/s)
      expect(shelfJson().version).toBe(3)
    })

    test('from any folder, with replaces naming the version it replaces, is its next version, and that folder is marked', async () => {
      write('a', 'mine', 'second\n')
      expect(await put({ replaces: 1 })).toMatchObject({ version: 2 })
      expect(readFileSync(join(shelf, 'm3_insert', 'files', 'snippet.md'), 'utf8')).toBe('second\n')
      expect(JSON.parse(readFileSync(join(project.dir, 'a', 'mine', '.shelf.json'), 'utf8'))).toMatchObject({ entry: 'm3_insert', version: 2 })
      expect(readdirSync(join(shelf, 'm3_insert', 'files'))).toEqual(['snippet.md'])
    })

    test('with replaces naming another version is refused, and says which the shelf has', async () => {
      await expect(put({ replaces: 2 })).rejects.toThrow('replaces v2, but the shelf has m3_insert v1')
      expect(shelfJson().version).toBe(1)
    })

    test('of one that is not on the shelf is refused with replaces', async () => {
      await expect(put({ id: 'new_one', replaces: 1 })).rejects.toThrow('There is no new_one on the shelf to replace.')
      expect(existsSync(join(shelf, 'new_one'))).toBe(false)
    })

    test('marks no folder through a link, and puts all the same', async () => {
      writeFileSync(join(root, 'outside.json'), 'keep')
      symlinkSync(join(root, 'outside.json'), join(project.dir, 'a', 'mine', '.shelf.json'))
      expect(await put({ replaces: 1 })).toMatchObject({ version: 2 })
      expect(readFileSync(join(root, 'outside.json'), 'utf8')).toBe('keep')
    })

    test('says in its answer whether the folder was marked', async () => {
      expect(await put({ replaces: 1 })).toMatchObject({ updated: true, marked: true })
      await store.use(project, { entry: 'm3_insert', item: 'b' })
      write('b', 'box/shelf/m3_insert', 'third\n')
      expect(await fromCopy()).toMatchObject({ marked: true })
    })
  })

  test('a new entry marks nothing', async () => {
    await put()
    expect(existsSync(join(project.dir, 'a', 'mine', '.shelf.json'))).toBe(false)
    expect(await put({ id: 'second_one' })).toMatchObject({ version: 1, marked: false })
  })

  test('takes a folder of the project that is in no item, when told to, by the kinds of the item named', async () => {
    mkdirSync(join(project.dir, 'shared', 'bolt'), { recursive: true })
    writeFileSync(join(project.dir, 'shared', 'bolt', 'snippet.md'), 'a bolt\n')
    expect(await store.put(project, { item: 'a', folder: 'shared/bolt', id: 'bolt', name: 'Bolt', from: 'project' })).toMatchObject({ version: 1, kindName: 'Snippet' })
    expect(readFileSync(join(shelf, 'bolt', 'files', 'snippet.md'), 'utf8')).toBe('a bolt\n')
    expect(shelfJson('bolt')).toMatchObject({ toolkit: 'example', from: { project: 'lamp', item: 'a' } })
  })

  test('of the project, a folder that is not there is said by its own path, and nothing is put', async () => {
    await expect(put({ folder: 'shared/none', from: 'project' } as never)).rejects.toThrow('shared/none is not there.')
    expect(existsSync(shelf)).toBe(false)
  })

  test.each(['..', 'shared/../..', '.molda/brief', '.git', '/etc', ''])('of the project, %j is no folder inside it', async (folder) => {
    await expect(put({ folder, from: 'project' } as never)).rejects.toThrow('is not a folder inside the project')
    expect(existsSync(shelf)).toBe(false)
  })

  test('of the project, nothing is read through a link', async () => {
    mkdirSync(join(root, 'outside'))
    writeFileSync(join(root, 'outside', 'snippet.md'), 'secret\n')
    symlinkSync(join(root, 'outside'), join(project.dir, 'shared'))
    await expect(put({ folder: 'shared', from: 'project' } as never)).rejects.toThrow('shared is a link')
    expect(existsSync(shelf)).toBe(false)
  })

  test('under an id of another kind is refused, and that entry stays', async () => {
    await put()
    kinds = new Map([['other', { ...snippet, kind: 'other', name: 'Other' }]])
    await expect(put({ replaces: 1 })).rejects.toThrow('m3_insert is on the shelf already, as a snippet of Example: choose another id.')
    expect(shelfJson().version).toBe(1)
  })

  test('under an id that is there and cannot be read is refused', async () => {
    mkdirSync(join(shelf, 'm3_insert'), { recursive: true })
    writeFileSync(join(shelf, 'm3_insert', 'mine.txt'), 'x')
    await expect(put()).rejects.toThrow('cannot be read')
    expect(readdirSync(join(shelf, 'm3_insert'))).toEqual(['mine.txt'])
  })

  test('that no kind reads is refused with the kinds’ names, and leaves nothing', async () => {
    mkdirSync(join(project.dir, 'a', 'empty'))
    await expect(put({ folder: 'empty' })).rejects.toThrow('No kind of shelf entry of Example reads a/empty. Its kinds are Snippet.')
    expect(readdirSync(shelf)).toEqual([])
  })

  test('of a toolkit with no kinds is refused', async () => {
    kinds = new Map()
    await expect(put()).rejects.toThrow('Example keeps nothing on the shelf.')
  })

  test('goes by the first kind that reads it, past one that throws', async () => {
    kinds = new Map([
      ['bad', { ...snippet, kind: 'bad', name: 'Bad', read: async () => Promise.reject(new Error('boom')) }],
      ['snippet', snippet]
    ])
    expect(await put()).toMatchObject({ kindName: 'Snippet' })
    expect(logged.join('\n')).toContain('boom')
  })

  test('gives a kind 10 s to read, and no more', async () => {
    let signal: AbortSignal | undefined
    kinds = new Map([['slow', { ...snippet, kind: 'slow', name: 'Slow', read: (_dir, ctx) => ((signal = ctx.signal), new Promise(() => {})) }]])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = put().catch((e: Error) => e.message)
    await vi.waitFor(() => expect(signal).toBeDefined())
    await vi.advanceTimersByTimeAsync(SHELF_READ_TIMEOUT_MS)
    expect(await done).toContain('did not answer in 10 s')
    expect(signal!.aborted).toBe(true)
  })

  test('passes on the problems a kind sees, and does not refuse for them', async () => {
    kinds = new Map([['snippet', { ...snippet, read: async () => ({ name: 'x', line: 'x', problems: ['It has no title.'] }) }]])
    expect(await put()).toMatchObject({ version: 1, problems: ['It has no title.'] })
  })

  test('leaves out the copy’s own .shelf.json', async () => {
    writeFileSync(join(project.dir, 'a', 'mine', '.shelf.json'), '{}')
    await put()
    expect(readdirSync(join(shelf, 'm3_insert', 'files'))).toEqual(['snippet.md'])
  })

  test('with a link that leads out of the folder is refused', async () => {
    writeFileSync(join(project.dir, 'a', 'outside'), 'x')
    symlinkSync('../outside', join(project.dir, 'a', 'mine', 'out'))
    await expect(put()).rejects.toThrow('leads out of the folder')
    expect(existsSync(join(shelf, 'm3_insert'))).toBe(false)
  })

  test('of 65 MiB is refused', async () => {
    writeFileSync(join(project.dir, 'a', 'mine', 'big'), '')
    truncateSync(join(project.dir, 'a', 'mine', 'big'), MAX_SHELF_ENTRY_BYTES + 1024 * 1024)
    await expect(put()).rejects.toThrow('more than 64 MB')
    expect(existsSync(join(shelf, 'm3_insert'))).toBe(false)
  })

  test('through a link inside the item is refused', async () => {
    symlinkSync(join(project.dir, 'a', 'mine'), join(project.dir, 'a', 'way'))
    await expect(put({ folder: 'way' })).rejects.toThrow('is a link')
  })

  test.each([
    [{ id: 'M3' }, 'is no id of a shelf entry'],
    [{ folder: '../b' }, 'is not a folder inside the item'],
    [{ folder: '.' }, 'is not a folder inside the item'],
    [{ folder: 'nothing' }, 'a/nothing is not there'],
    [{ item: 'z' }, 'there is no item "z"'],
    [{ name: '  ' }, 'has a name'],
    [{ name: 'x'.repeat(81) }, 'at most 80 characters']
  ])('with %j is refused', async (over, why) => {
    await expect(put(over)).rejects.toThrow(why)
  })

  test('of an item that is not ready is refused', async () => {
    off.add('a')
    await expect(put()).rejects.toThrow('switched off')
  })

  test('is refused for a 501st entry, and not for a next version', async () => {
    await put()
    for (let n = 1; n < MOST_SHELF_ENTRIES; n++) mkdirSync(join(shelf, `other_${n}`))
    await expect(put({ id: 'one_more' })).rejects.toThrow(`at most ${MOST_SHELF_ENTRIES} entries`)
    expect(await put({ replaces: 1 })).toMatchObject({ version: 2 })
  })
})

describe('putting an entry into an item', () => {
  beforeEach(async () => void (await put()))

  const use = (item = 'b', entry = 'm3_insert') => store.use(project, { entry, item })
  const placed = () => join(project.dir, 'b', 'box', 'shelf', 'm3_insert')

  test('copies its files where its kind says, with .shelf.json beside them', async () => {
    expect(await use()).toEqual({ entry: 'm3_insert', item: 'b', folder: 'b/box/shelf/m3_insert', version: 1, replaced: null })
    expect(readdirSync(placed()).sort()).toEqual(['.shelf.json', 'snippet.md'])
    expect(JSON.parse(readFileSync(join(placed(), '.shelf.json'), 'utf8'))).toEqual({ entry: 'm3_insert', version: 1, copiedAt: expect.any(String), hash: expect.any(String) })
    expect(readdirSync(join(project.dir, 'b', 'box', 'shelf'))).toEqual(['m3_insert'])
  })

  test('hands the kind the entry as it stands on the shelf', async () => {
    const place = vi.fn(snippet.place)
    kinds = new Map([['snippet', { ...snippet, place }]])
    await use()
    expect(place).toHaveBeenCalledWith(
      { id: 'm3_insert', toolkit: 'example', kind: 'snippet', name: 'M3 insert', version: 1, dir: join(shelf, 'm3_insert', 'files') },
      { id: 'b', toolkit: 'example', kind: 'note', dir: join(project.dir, 'b') }
    )
  })

  test('replaces an older copy of the same entry whole', async () => {
    await use()
    writeFileSync(join(placed(), 'mine.txt'), 'x')
    write('a', 'mine', 'second\n')
    await put({ replaces: 1 })
    expect(await store.use(project, { entry: 'm3_insert', item: 'b', replace: true })).toMatchObject({ version: 2, replaced: 1 })
    expect(readdirSync(placed()).sort()).toEqual(['.shelf.json', 'snippet.md'])
    expect(readFileSync(join(placed(), 'snippet.md'), 'utf8')).toBe('second\n')
  })

  test('writes nothing for a yes to a version the shelf has left, and says which it has now', async () => {
    await use()
    writeFileSync(join(placed(), 'mine.txt'), 'x')
    write('a', 'mine', 'second\n')
    await put({ replaces: 1 })
    await expect(store.use(project, { entry: 'm3_insert', item: 'b', replace: true, version: 1 })).rejects.toThrow('The shelf has m3_insert v2 now, not the v1 you were asked about. Nothing was written.')
    expect(readdirSync(placed()).sort()).toEqual(['.shelf.json', 'mine.txt', 'snippet.md'])
    expect(await store.use(project, { entry: 'm3_insert', item: 'b', replace: true, version: 2 })).toMatchObject({ version: 2, replaced: 1 })
  })

  test('replaces an older copy that nobody changed, with no word of it', async () => {
    await use()
    write('a', 'mine', 'second\n')
    await put({ replaces: 1 })
    expect(await use()).toMatchObject({ version: 2, replaced: 1 })
    expect(readFileSync(join(placed(), 'snippet.md'), 'utf8')).toBe('second\n')
  })

  test('of an entry with a file named like the note in other capitals is refused, and nothing is put into the item', async () => {
    writeFileSync(join(shelf, 'm3_insert', 'files', '.SHELF.json'), 'theirs')
    await expect(use()).rejects.toThrow('.SHELF.json is in the way: MOLDA keeps its note of a copy under the name .shelf.json')
    expect(existsSync(join(project.dir, 'b', 'box'))).toBe(false)
  })

  test("a .DS_Store in a shelf copy is no change of its own: it is replaced with no word of it", async () => {
    await use()
    writeFileSync(join(placed(), '.DS_Store'), 'Finder')
    writeFileSync(join(placed(), '._snippet.md'), 'Finder')
    expect(await use()).toMatchObject({ version: 1, replaced: 1 })
    expect(readdirSync(placed()).sort()).toEqual(['.shelf.json', 'snippet.md'])
  })

  describe('over a copy whose files differ from the version it names', () => {
    const edited: Array<[string, () => void]> = [
      ['changed', () => writeFileSync(join(placed(), 'snippet.md'), 'mine\n')],
      ['added to', () => writeFileSync(join(placed(), 'mine.txt'), 'x')],
      ['taken from', () => rmSync(join(placed(), 'snippet.md'))]
    ]

    test.each(edited)('is refused, in words, when it was %s, and the copy stays', async (_how, edit) => {
      await use()
      edit()
      const before = readdirSync(placed()).sort()
      await expect(use()).rejects.toThrow(/b\/box\/shelf\/m3_insert has changes of its own.*m3_insert v1.*shelf_put.*replace/s)
      expect(readdirSync(placed()).sort()).toEqual(before)
      expect(JSON.parse(readFileSync(join(placed(), '.shelf.json'), 'utf8')).version).toBe(1)
    })

    test.each(edited)('is replaced when asked for with replace, when it was %s', async (_how, edit) => {
      await use()
      edit()
      expect(await store.use(project, { entry: 'm3_insert', item: 'b', replace: true })).toMatchObject({ version: 1, replaced: 1 })
      expect(readdirSync(placed()).sort()).toEqual(['.shelf.json', 'snippet.md'])
      expect(readFileSync(join(placed(), 'snippet.md'), 'utf8')).toBe('first\n')
    })

    test('is refused when it is behind the shelf too: its edits are of the older version', async () => {
      await use()
      writeFileSync(join(placed(), 'mine.txt'), 'x')
      write('a', 'mine', 'second\n')
      await put({ replaces: 1 })
      await expect(use()).rejects.toThrow('has changes of its own')
      expect(readFileSync(join(placed(), 'snippet.md'), 'utf8')).toBe('first\n')
    })

    test('made before copies were fingerprinted is compared with the entry when it names its version, and not otherwise', async () => {
      await use()
      const marker = join(placed(), '.shelf.json')
      writeFileSync(marker, JSON.stringify({ entry: 'm3_insert', version: 1, copiedAt: '2026-03-01T10:00:00.000Z' }))
      expect(await use()).toMatchObject({ replaced: 1 })
      writeFileSync(join(placed(), 'mine.txt'), 'x')
      writeFileSync(marker, JSON.stringify({ entry: 'm3_insert', version: 1, copiedAt: '2026-03-01T10:00:00.000Z' }))
      await expect(use()).rejects.toThrow('has changes of its own')
      write('a', 'mine', 'second\n')
      await put({ replaces: 1 })
      expect(await use()).toMatchObject({ version: 2, replaced: 1 })
    })
  })

  test.each([
    ['a folder with no .shelf.json', (dir: string) => writeFileSync(join(dir, 'mine.txt'), 'x')],
    ['an empty folder', () => {}],
    ['a copy of another entry', (dir: string) => writeFileSync(join(dir, '.shelf.json'), '{"entry":"other","version":1,"copiedAt":""}')]
  ])('is refused over %s, which stays', async (_what, make) => {
    mkdirSync(placed(), { recursive: true })
    make(placed())
    const before = readdirSync(placed())
    await expect(use()).rejects.toThrow('b/box/shelf/m3_insert is there and is not a copy of m3_insert')
    expect(readdirSync(placed())).toEqual(before)
  })

  test('is refused over a file, and through a link, writing nothing', async () => {
    mkdirSync(join(root, 'elsewhere'))
    symlinkSync(join(root, 'elsewhere'), join(project.dir, 'b', 'box'))
    await expect(use()).rejects.toThrow('is a link')
    expect(readdirSync(join(root, 'elsewhere'))).toEqual([])
  })

  test.each(['../a/x', '/etc/x', 'x/../../y', '', '.git/hooks'])('is refused where its kind says %j', async (where) => {
    kinds = new Map([['snippet', { ...snippet, place: () => where }]])
    await expect(use()).rejects.toThrow('is not a folder inside the item')
  })

  test('that fails leaves no folder it made', async () => {
    symlinkSync('/nonexistent-target', join(shelf, 'm3_insert', 'files', 'out'))
    await expect(use()).rejects.toThrow('leads out')
    expect(readdirSync(join(project.dir, 'b'))).toEqual([])
  })

  test.each([
    ['an entry that is not there', 'b', 'nothing', 'There is no entry nothing on the shelf.'],
    ['an item that is not there', 'z', 'm3_insert', 'there is no item "z"']
  ])('refuses %s', async (_what, item, entry, why) => {
    await expect(use(item, entry)).rejects.toThrow(why)
  })

  test('refuses an item whose kind the entry does not go into', async () => {
    kinds = new Map([['snippet', { ...snippet, into: ['sheet'] }]])
    await expect(use()).rejects.toThrow('m3_insert does not go into b')
  })

  test('refuses an entry of a kind its toolkit has not registered', async () => {
    kinds = new Map()
    await expect(use()).rejects.toThrow('Example is not here to say where m3_insert goes')
  })
})

describe('the list of the shelf', () => {
  test('is empty with no shelf, and makes no folder to say so', async () => {
    expect(await store.list(null)).toEqual({ dir: shelf, entries: [] })
    expect(existsSync(shelf)).toBe(false)
  })

  test("has each entry with its version, its kind's line, and what each item holds of it", async () => {
    await put()
    await store.use(project, { entry: 'm3_insert', item: 'a' })
    write('a', 'mine', 'second\n')
    await put({ replaces: 1 })
    expect((await store.list(project)).entries).toEqual([
      {
        id: 'm3_insert', name: 'M3 insert', toolkit: 'example', toolkitName: 'Example', kind: 'snippet', kindName: 'Snippet', version: 2, madeAt: shelfJson().madeAt, line: 'second', problems: [],
        items: [{ item: 'a', has: 1 }, { item: 'b', has: null }]
      }
    ])
  })

  const lineOf = async (line: string): Promise<string> => {
    kinds = new Map([['snippet', { ...snippet, read: async () => ({ name: 'x', line, problems: [] }) }]])
    await put()
    return (await store.list(null)).entries[0]!.line
  }

  test('keeps a long line whole, for the person to read', async () => {
    const line = 'word '.repeat(200).trim()
    expect(await lineOf(line)).toBe(line)
  })

  test('cuts a line past 2000 characters between two words, and says that it did', async () => {
    const kept = await lineOf('word '.repeat(1000))
    expect(kept.length).toBeLessThanOrEqual(2000)
    expect(kept).toMatch(/^(word )+word…$/)
  })

  test('names no item without a project, nor one that is not ready', async () => {
    await put()
    expect((await store.list(null)).entries[0]!.items).toEqual([])
    off.add('a')
    expect((await store.list(project)).entries[0]!.items).toEqual([{ item: 'b', has: null }])
  })

  test('says of an entry whose toolkit is not here that it is not', async () => {
    await put()
    kinds = new Map()
    expect((await store.list(null)).entries[0]).toMatchObject({ line: '', kindName: 'snippet', problems: ['Example is not here to read this entry.'] })
  })

  test('passes over what is no entry', async () => {
    await put()
    mkdirSync(join(shelf, '.adding-x'))
    mkdirSync(join(shelf, 'broken'))
    writeFileSync(join(shelf, 'broken', 'shelf.json'), '{')
    mkdirSync(join(shelf, 'renamed'))
    writeFileSync(join(shelf, 'renamed', 'shelf.json'), JSON.stringify(shelfJson()))
    symlinkSync(join(shelf, 'm3_insert'), join(shelf, 'a_link'))
    expect((await store.list(null)).entries.map((one) => one.id)).toEqual(['m3_insert'])
    expect(logged.join('\n')).toContain('broken')
  })
})

describe('the shelf as the person changes it', () => {
  test('removes an entry, and leaves the copies in projects', async () => {
    await put()
    await store.use(project, { entry: 'm3_insert', item: 'b' })
    await store.remove('m3_insert')
    expect(readdirSync(shelf)).toEqual([])
    expect(existsSync(join(project.dir, 'b', 'box', 'shelf', 'm3_insert', 'snippet.md'))).toBe(true)
  })

  test('refuses to remove what is no entry', async () => {
    await expect(store.remove('../lamp')).rejects.toThrow('no entry')
    await expect(store.remove('nothing')).rejects.toThrow('no entry')
    expect(existsSync(project.dir)).toBe(true)
  })

  test('removes no folder that is not an entry: the folder chosen for the shelf may hold anything', async () => {
    mkdirSync(join(shelf, 'photos'), { recursive: true })
    writeFileSync(join(shelf, 'photos', 'mine.txt'), 'x')
    await expect(store.remove('photos')).rejects.toThrow('There is no entry "photos" on the shelf.')
    expect(readdirSync(join(shelf, 'photos'))).toEqual(['mine.txt'])
  })

  test('reads from the folder that is chosen from then on, and copies nothing there', async () => {
    await put()
    const was = shelf
    picked = join(root, 'other')
    mkdirSync(picked)
    expect(await store.changeFolder()).toBe(true)
    expect(await store.list(null)).toEqual({ dir: picked, entries: [] })
    expect(readdirSync(picked)).toEqual([])
    expect(readdirSync(was)).toEqual(['m3_insert'])
  })

  test('keeps its folder when none is chosen', async () => {
    expect(await store.changeFolder()).toBe(false)
    expect((await store.list(null)).dir).toBe(shelf)
  })

  test('tells of each change', async () => {
    const heard = vi.fn()
    store.onChange(heard)
    await put()
    await store.use(project, { entry: 'm3_insert', item: 'b' })
    await store.remove('m3_insert')
    expect(heard).toHaveBeenCalledTimes(3)
  })
})

describe("an entry's preview", () => {
  beforeEach(() => {
    kinds.set('snippet', { ...snippet, preview: async (_dir, out) => ({ image: `${out}/p.png` }) })
  })

  test('is asked of the queue by the entry and the toolkit version, and nothing is made while it only asks', async () => {
    await put()
    answer = { file: '/kept.png', type: 'image/png' }
    expect(await store.preview('m3_insert')).toEqual(answer)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ toolkit: 'example', version: '1.0.0' })
    expect(asked[0]!.library).toBeUndefined()
  })

  test('has another key for another version of the entry, of the toolkit, and for an entry put again after a removal', async () => {
    await put()
    await store.preview('m3_insert')
    version = '1.1.0'
    await store.preview('m3_insert')
    // An entry is put again only after it was removed: a put over a taken id is refused.
    await store.remove('m3_insert')
    writeFileSync(join(project.dir, 'a', 'mine', 'snippet.md'), 'second\n')
    await put()
    await store.preview('m3_insert')
    expect(new Set(asked.map((one) => JSON.stringify(one))).size).toBe(3)
  })

  test("calls the kind's preview with the entry's copy and the folder the queue hands out", async () => {
    const seen: Array<[string, string]> = []
    kinds.set('snippet', { ...snippet, preview: async (dir, out) => (seen.push([dir, out]), { image: `${out}/p.png` }) })
    await put()
    await store.preview('m3_insert')
    expect(await makes[0]!()).toEqual({ image: '/out/p.png' })
    expect(seen).toEqual([[join(shelf, 'm3_insert', 'files'), '/out']])
  })

  test('is none for a kind without one, an entry that is not there and a toolkit that is not loaded', async () => {
    kinds.set('snippet', snippet)
    await put()
    expect(await store.preview('m3_insert')).toBeNull()
    expect(asked).toHaveLength(0)
    expect(await store.preview('nothing_here')).toBeNull()
    kinds.clear()
    expect(await store.preview('m3_insert')).toBeNull()
  })
})
