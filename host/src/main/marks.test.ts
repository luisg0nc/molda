import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Mark, MarkAnchor } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_ANCHOR_DATA, MAX_NOTE, MOST_MARKS } from '../shared/marks'
import type { ProjectInfo } from '../shared/project'
import { MARKS_LINE_LIMIT, MarkStore, MAX_FILE_BYTES, marksLine, MOST_IN_PROMPT, type NewMarkBy } from './marks'

/** What the next write does instead of writing, once. */
const disk = vi.hoisted(() => ({ next: null as null | (() => Promise<void>) }))
vi.mock('./own', async (original) => {
  const own = await original<typeof import('./own')>()
  const writeOwn: typeof own.writeOwn = (...args) => {
    const instead = disk.next
    disk.next = null
    return instead ? instead() : own.writeOwn(...args)
  }
  return { ...own, writeOwn }
})

let root: string
let project: ProjectInfo
let items: Array<{ id: string; views: Array<{ id: string }> }>
let notices: Array<[string, string]>
/** The stores of the test. */
let made: MarkStore[]

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-marks-')))
  project = { id: 'p1', dir: join(root, 'lamp'), name: 'lamp' }
  await mkdir(project.dir)
  items = [
    { id: 'todo', views: [{ id: 'scene' }, { id: 'text' }] },
    { id: 'ideas', views: [{ id: 'text' }] }
  ]
  notices = []
  disk.next = null
  made = []
})
afterEach(async () => {
  // `takeDrafts` writes behind: the folder is not taken from under a write.
  await Promise.all(made.map((one) => one.writing()))
  await rm(root, { recursive: true, force: true })
})

const file = (): string => join(project.dir, '.molda', 'marks.json')

async function store(): Promise<MarkStore> {
  const one = new MarkStore({
    project: (id) => (id === project.id ? project : undefined),
    items: async () => items,
    notices: { notify: (id, text) => void notices.push([id, text]) }
  })
  made.push(one)
  await one.open(project)
  return one
}

const inScene: MarkAnchor = { in: 'scene', ref: 'todo/title', point: [0, 8, 3] }
const inView: MarkAnchor = { in: 'view', view: 'todo/text', data: { line: 2 } }
const pin = (over: Partial<NewMarkBy> = {}): NewMarkBy => ({ item: 'todo', anchor: inScene, note: 'here', by: 'person', ...over })
const onFile = async (): Promise<{ format: number; marks: Mark[] }> => JSON.parse(await readFile(file(), 'utf8'))

describe('the marks of a project', () => {
  test('are none at first, and nothing is written for looking', async () => {
    const marks = await store()
    expect(marks.list('p1')).toEqual([])
    await expect(readdir(project.dir)).resolves.toEqual([])
  })

  test("the person's is a draft, the agent's is sent, each numbered and kept in .molda/marks.json", async () => {
    const marks = await store()
    const mine = await marks.add('p1', pin())
    const its = await marks.add('p1', pin({ by: 'agent', anchor: inView, note: 'there' }))
    expect(mine).toEqual({ id: '1', item: 'todo', kind: 'pin', note: 'here', status: 'draft', by: 'person', madeAt: expect.any(String), anchor: inScene })
    expect(its).toMatchObject({ id: '2', status: 'sent', by: 'agent', anchor: inView })
    expect(Date.parse(mine.madeAt)).not.toBeNaN()
    expect(await onFile()).toEqual({ format: 1, marks: [mine, its] })
    expect((await store()).list('p1')).toEqual([mine, its])
  })

  test('reads a mark written with at as madeAt, and writes madeAt', async () => {
    const AT = '2026-11-01T10:00:00.000Z'
    const old = { id: '1', item: 'todo', kind: 'pin', note: 'old', status: 'sent', by: 'agent', at: AT, anchor: inScene }
    await mkdir(join(project.dir, '.molda'))
    await writeFile(file(), JSON.stringify({ format: 1, marks: [old, { ...old, id: '2', madeAt: AT, at: 'older' }] }))
    const marks = await store()
    for (const one of marks.list('p1')) {
      expect(one.madeAt).toBe(AT)
      expect(one).not.toHaveProperty('at')
    }
    await marks.add('p1', pin())
    const written = (await onFile()).marks
    expect(written.map((one) => one.madeAt).slice(0, 2)).toEqual([AT, AT])
    for (const one of written) expect(one).not.toHaveProperty('at')
    expect(notices).toEqual([])
  })

  test('are listed by status and by item', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    await marks.add('p1', pin({ item: 'ideas', anchor: { in: 'scene', ref: null, point: [0, 0, 0] }, by: 'agent' }))
    expect(marks.list('p1', { status: 'draft' }).map((m) => m.id)).toEqual(['1'])
    expect(marks.list('p1', { item: 'ideas' }).map((m) => m.id)).toEqual(['2'])
    expect(marks.list('p1', { item: 'ideas', status: 'draft' })).toEqual([])
    expect(marks.list('other')).toEqual([])
  })

  test('what is handed out is a copy', async () => {
    const marks = await store()
    const mine = await marks.add('p1', pin())
    mine.note = 'changed'
    ;(marks.list('p1')[0].anchor as { point: number[] }).point[0] = 99
    expect(marks.list('p1')[0]).toMatchObject({ note: 'here', anchor: inScene })
  })

  /** `count` marks as a file holds them, numbered from `from`. */
  const kept = (count: number, status: Mark['status'], from = 1, more: Partial<Mark> = {}) =>
    Array.from({ length: count }, (_, i) => ({ id: String(from + i), item: 'todo', kind: 'pin', note: '', status, by: 'agent', madeAt: '2026-01-01T00:00:00.000Z', anchor: inScene, ...more }))
  const holding = async (all: unknown[]): Promise<MarkStore> => {
    await mkdir(join(project.dir, '.molda'))
    await writeFile(file(), JSON.stringify({ format: 1, marks: all }))
    return store()
  }
  const FULL = 'A project holds at most 500 open marks, drafts and sent ones, and this one has that many. Resolve one to make room.'

  test(`that are open are at most ${MOST_MARKS}, with notes of at most ${MAX_NOTE} characters`, async () => {
    const marks = await holding([...kept(250, 'sent'), ...kept(MOST_MARKS - 251, 'draft', 251)])
    await expect(marks.add('p1', pin({ note: 'x'.repeat(MAX_NOTE + 1) }))).rejects.toThrow("A mark's note is at most 2000 characters, and this one has 2001.")
    // Two at once for the last place: one has it.
    const both = await Promise.allSettled([marks.add('p1', pin({ note: 'x'.repeat(MAX_NOTE) })), marks.add('p1', pin())])
    expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
    await expect(marks.add('p1', pin())).rejects.toThrow(FULL)
    expect(marks.list('p1')).toHaveLength(MOST_MARKS)
  })

  test('that are resolved are kept, and count for nothing toward the limit', async () => {
    const marks = await holding([...kept(MOST_MARKS + 20, 'resolved'), ...kept(MOST_MARKS - 1, 'sent', MOST_MARKS + 21)])
    expect((await marks.add('p1', pin())).id).toBe(String(2 * MOST_MARKS + 20))
    await expect(marks.add('p1', pin())).rejects.toThrow(FULL)
    // One resolved is room for one more, and stays in the file.
    await marks.resolve('p1', String(MOST_MARKS + 21))
    await marks.add('p1', pin())
    await expect(marks.add('p1', pin())).rejects.toThrow(FULL)
    expect((await onFile()).marks).toHaveLength(2 * MOST_MARKS + 21)
    expect(marks.list('p1', { status: 'resolved' })).toHaveLength(MOST_MARKS + 21)
  })

  test('are never written as a file too large to be read back', async () => {
    // Just under the most that is read, as resolved marks may come to in time.
    const long = { note: 'x'.repeat(MAX_NOTE), resolution: 'x'.repeat(MAX_NOTE) }
    const each = JSON.stringify({ format: 1, marks: kept(1, 'resolved', 1, long) }).length
    let count = Math.floor(MAX_FILE_BYTES / each)
    while (JSON.stringify({ format: 1, marks: kept(count, 'resolved', 1, long) }).length > MAX_FILE_BYTES) count--
    const marks = await holding(kept(count, 'resolved', 1, long))
    expect(marks.list('p1')).toHaveLength(count)
    await expect(marks.add('p1', pin({ note: 'x'.repeat(MAX_NOTE) }))).rejects.toThrow('would be over 32 MB')
    expect(marks.list('p1')).toHaveLength(count)
    expect((await store()).list('p1')).toHaveLength(count)
    expect(notices).toEqual([])
  })

  test('refuse in words an item, an anchor, a view or data that will not do', async () => {
    const marks = await store()
    const refused = async (over: Partial<Record<keyof NewMarkBy, unknown>>): Promise<string> => {
      const done = await marks.add('p1', { ...pin(), ...over } as NewMarkBy).then(
        () => 'added',
        (e: Error) => e.message
      )
      return done
    }
    expect(await refused({ item: 'lid', anchor: { in: 'scene', ref: null, point: [0, 0, 0] } })).toBe('There is no item "lid". The items are todo, ideas.')
    const NO_ANCHOR = "A mark's anchor is in the scene, with a ref or null and a point of three numbers, or in a view, with the view and its data."
    expect(await refused({ anchor: null })).toBe(NO_ANCHOR)
    expect(await refused({ anchor: { in: 'scene', ref: null, point: [0, 0] } })).toBe(NO_ANCHOR)
    expect(await refused({ anchor: { in: 'scene', ref: null, point: [0, 0, Number.NaN] } })).toBe(NO_ANCHOR)
    expect(await refused({ anchor: { in: 'scene', ref: 'ideas/title', point: [0, 0, 0] } })).toBe('"ideas/title" is not a ref of todo.')
    expect(await refused({ anchor: { in: 'view', view: 'todo/wiring', data: {} } })).toBe('"todo/wiring" is not a view of todo a mark can be in. Those are todo/text.')
    expect(await refused({ anchor: { in: 'view', view: 'ideas/text', data: {} } })).toBe('"ideas/text" is not a view of todo a mark can be in. Those are todo/text.')
    // The 3D view is the app's: a mark in it is a scene anchor.
    expect(await refused({ anchor: { in: 'view', view: 'todo/scene', data: {} } })).toContain('is not a view of todo a mark can be in')
    expect(await refused({ anchor: { in: 'view', view: 'todo/text' } })).toBe("A view anchor's data is JSON, and this is not.")
    expect(await refused({ anchor: { in: 'view', view: 'todo/text', data: 'é'.repeat(MAX_ANCHOR_DATA / 2) } })).toBe("A view anchor's data is at most 4 KB of JSON, and this is more.")
    expect(await refused({ anchor: { in: 'view', view: 'todo/text', data: 'x'.repeat(MAX_ANCHOR_DATA - 2) } })).toBe('added')
    expect(await refused({ note: 7 })).toBe("A mark's note is text.")
    expect(marks.list('p1')).toHaveLength(1)
  })

  test('are of the open project alone', async () => {
    const marks = await store()
    await expect(marks.add('other', pin())).rejects.toThrow('That project is not open.')
    await expect(marks.resolve('other', '1')).rejects.toThrow('That project is not open.')
    await marks.add('p1', pin())
    marks.keepOnly(null)
    expect(marks.list('p1')).toEqual([])
  })

  test('a draft takes another note, and one that has gone does not', async () => {
    const marks = await store()
    await marks.add('p1', pin({ note: '' }))
    await marks.edit('p1', '1', 'the corner')
    expect((await onFile()).marks[0].note).toBe('the corner')
    await expect(marks.edit('p1', '1', 'x'.repeat(MAX_NOTE + 1))).rejects.toThrow('at most 2000 characters')
    marks.takeDrafts('p1')
    await expect(marks.edit('p1', '1', 'late')).rejects.toThrow('Mark #1 is not a draft any more, so its note stays as it is.')
  })

  test('are resolved once, with what was said of it', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    await marks.add('p1', pin())
    expect(await marks.resolve('p1', '1', 'moved it')).toMatchObject({ id: '1', status: 'resolved', resolution: 'moved it' })
    expect(await marks.resolve('p1', '#2')).not.toHaveProperty('resolution')
    expect((await onFile()).marks.map((m) => m.status)).toEqual(['resolved', 'resolved'])
    await expect(marks.resolve('p1', '1')).rejects.toThrow('Mark #1 is resolved already.')
    await expect(marks.resolve('p1', '9')).rejects.toThrow('There is no mark "9".')
    await marks.add('p1', pin())
    await expect(marks.resolve('p1', '3', 'x'.repeat(MAX_NOTE + 1))).rejects.toThrow('at most 2000 characters')
  })

  test('drafts are taken once, and are sent from then on', async () => {
    const marks = await store()
    await marks.add('p1', pin({ note: 'one' }))
    await marks.add('p1', pin({ note: 'agent', by: 'agent' }))
    await marks.add('p1', pin({ note: 'two' }))
    await marks.add('p1', pin({ note: 'gone' }))
    await marks.resolve('p1', '4')
    expect(marks.takeDrafts('p1').map((m) => [m.note, m.status])).toEqual([['one', 'sent'], ['two', 'sent']])
    expect(marks.takeDrafts('p1')).toEqual([])
    await marks.writing()
    expect((await onFile()).marks.map((m) => m.status)).toEqual(['sent', 'sent', 'sent', 'resolved'])
  })

  test('each change is told, with all of them as they stand', async () => {
    const marks = await store()
    const heard: Array<[string, string[]]> = []
    const off = marks.onChange((id, all) => heard.push([id, all.map((m) => m.status)]))
    await marks.add('p1', pin())
    marks.takeDrafts('p1')
    await marks.resolve('p1', '1')
    marks.takeDrafts('p1')
    off()
    await marks.add('p1', pin())
    expect(heard).toEqual([['p1', ['draft']], ['p1', ['sent']], ['p1', ['resolved']]])
  })

  test('of an item that is gone stay in the file', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    items = [items[1]]
    expect(marks.list('p1').map((m) => m.item)).toEqual(['todo'])
    await marks.add('p1', pin({ item: 'ideas', anchor: { in: 'scene', ref: 'ideas', point: [0, 0, 0] } }))
    expect((await onFile()).marks.map((m) => m.item)).toEqual(['todo', 'ideas'])
    expect((await marks.resolve('p1', '1')).status).toBe('resolved')
  })

  test.each([
    ['not JSON', '{ nope'],
    ['of another format', JSON.stringify({ format: 2, marks: [] })],
    ['holding what is no mark', JSON.stringify({ format: 1, marks: [{ id: '1' }] })]
  ])('a marks.json that is %s is moved aside, and the person is told', async (_what, held) => {
    await mkdir(join(project.dir, '.molda'))
    await writeFile(file(), held)
    const marks = await store()
    expect(marks.list('p1')).toEqual([])
    const names = await readdir(join(project.dir, '.molda'))
    expect(names).toEqual([expect.stringMatching(/^marks\.json\.bad-/)])
    expect(await readFile(join(project.dir, '.molda', names[0]), 'utf8')).toBe(held)
    expect(notices).toHaveLength(1)
    expect(notices[0][1]).toContain(`${file()} cannot be read`)
    expect(notices[0][1]).toContain(names[0])
    await marks.add('p1', pin())
    expect((await onFile()).marks).toHaveLength(1)
  })

  test('nothing is read or written through a .molda that is a link', async () => {
    const elsewhere = join(root, 'elsewhere')
    await mkdir(elsewhere)
    await writeFile(join(elsewhere, 'marks.json'), '{ nope')
    await symlink(elsewhere, join(project.dir, '.molda'))
    const marks = await store()
    expect(marks.list('p1')).toEqual([])
    await expect(marks.add('p1', pin())).rejects.toThrow('is a link')
    expect(marks.list('p1')).toEqual([])
    expect(await readdir(elsewhere)).toEqual(['marks.json'])
  })

  /**
   * Adds a mark whose write fails when `fail` is called, as on a full disk, and answers once the mark is held and that
   * write is on its way.
   */
  const addUnwritten = async (marks: MarkStore): Promise<{ id: string; fail: () => Promise<void> }> => {
    let release!: () => void
    const reached = new Promise<void>((there) => {
      disk.next = () => {
        there()
        return new Promise((_done, refuse) => (release = () => refuse(new Error('no space left'))))
      }
    })
    const refused = expect(marks.add('p1', pin({ note: 'lost' }))).rejects.toThrow('no space left')
    await reached
    return {
      id: marks.list('p1').at(-1)!.id,
      fail: () => {
        release()
        return refused
      }
    }
  }

  test('a write that fails leaves the change made after it, and the file holds only that one', async () => {
    const marks = await store()
    await marks.add('p1', pin({ note: 'one' }))
    const lost = await addUnwritten(marks)
    // Asked before that write has failed.
    const edited = marks.edit('p1', '1', 'changed')
    await new Promise((done) => setTimeout(done, 50))
    await lost.fail()
    await edited
    expect(marks.list('p1').map((m) => m.note)).toEqual(['changed'])
    expect((await onFile()).marks.map((m) => m.note)).toEqual(['changed'])
  })

  test('a change to a mark that was not saved is not saved either, and no number is given twice', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    const lost = await addUnwritten(marks)
    // Taken with the drafts there are, so that the agent has been told its number.
    expect(marks.takeDrafts('p1').map((m) => m.id)).toEqual(['1', lost.id])
    const resolved = expect(marks.resolve('p1', lost.id)).rejects.toThrow('That change was not saved, since the mark it changes was not.')
    await lost.fail()
    await resolved
    await marks.writing()
    expect(marks.list('p1').map((m) => [m.id, m.status])).toEqual([['1', 'sent']])
    const next = await marks.add('p1', pin())
    expect([next.id, next.status]).toEqual(['3', 'draft'])
    expect((await onFile()).marks.map((m) => [m.id, m.status])).toEqual([['1', 'sent'], ['3', 'draft']])
  })

  test('what was taken with a prompt and could not be written is written with the next change', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    await chmod(join(project.dir, '.molda'), 0o500)
    marks.takeDrafts('p1')
    await marks.writing()
    await chmod(join(project.dir, '.molda'), 0o755)
    expect(notices.at(-1)![1]).toContain('marks.json')
    expect(marks.list('p1').map((m) => m.status)).toEqual(['sent'])
    await marks.add('p1', pin())
    expect((await onFile()).marks.map((m) => m.status)).toEqual(['sent', 'draft'])
  })

  test('a project opened again while its marks are being written reads them as written', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    const edited = marks.edit('p1', '1', 'again')
    marks.keepOnly(null)
    const again = store()
    await edited
    expect((await again).list('p1')[0].note).toBe('again')
  })

  test('a mark that cannot be written is not kept', async () => {
    const marks = await store()
    await marks.add('p1', pin())
    await rm(project.dir, { recursive: true })
    await expect(marks.add('p1', pin())).rejects.toThrow()
    await expect(marks.resolve('p1', '1')).rejects.toThrow()
    expect(marks.list('p1').map((m) => [m.id, m.status])).toEqual([['1', 'draft']])
    // What was sent was sent, written or not: the person is told it could not be.
    expect(marks.takeDrafts('p1')).toHaveLength(1)
    await marks.writing()
    expect(notices.at(-1)![1]).toContain('marks.json')
  })
})

describe('what a prompt is told of the marks it carries', () => {
  const mark = (id: number, note = `note ${id}`, anchor: MarkAnchor = inScene, item = 'todo'): Mark => ({ id: String(id), item, kind: 'pin', note, status: 'sent', by: 'person', madeAt: '', anchor })
  const there = (): boolean => true

  test('is nothing when it carries none', () => {
    expect(marksLine([], there)).toBe('')
  })

  test('names each by its number, where it is and its note', () => {
    expect(marksLine([mark(3, 'move "this"\nleft')], there)).toBe('Marks with this prompt: #3 on todo/title: "move \\"this\\"\\nleft"')
    expect(marksLine([mark(1, 'a', { in: 'scene', ref: null, point: [0, 0, 0] }), mark(2, 'b', inView)], there)).toBe('Marks with this prompt: #1 on todo: "a", #2 on todo/text: "b"')
  })

  test('says of an item that is gone that it is', () => {
    expect(marksLine([mark(3, 'here')], () => false)).toBe('Marks with this prompt: #3 on todo/title (missing item): "here"')
  })

  test(`names at most ${MOST_IN_PROMPT}, and counts the rest`, () => {
    const line = marksLine(Array.from({ length: MOST_IN_PROMPT + 4 }, (_, i) => mark(i + 1)), there)
    expect(line).toContain('#10 on todo/title: "note 10", and 4 more: call mcp__molda__marks')
    expect(line).not.toContain('#11')
  })

  test('keeps to 900 characters', () => {
    expect(MARKS_LINE_LIMIT).toBe(900)
  })

  test('names fewer where the refs are too long for ten, and counts every one it does not name', () => {
    const long = Array.from({ length: 12 }, (_, i) => mark(i + 1, 'x'.repeat(MAX_NOTE), { in: 'scene', ref: `todo/${'r'.repeat(190)}${i}`, point: [0, 0, 0] }))
    const line = marksLine(long, there)
    expect(line.length).toBeLessThanOrEqual(MARKS_LINE_LIMIT)
    const named = line.match(/#\d+ on /g)!.length
    expect(named).toBeGreaterThan(0)
    expect(line).toContain(`and ${12 - named} more: call mcp__molda__marks`)
    // A ref is never cut in two.
    expect(line).toContain(`#1 on todo/${'r'.repeat(190)}0:`)
  })

  test('cuts long notes to keep to its limit, and says where they are whole', () => {
    const line = marksLine(Array.from({ length: 12 }, (_, i) => mark(i + 1, '\n'.repeat(MAX_NOTE))), there)
    expect(line.length).toBeLessThanOrEqual(MARKS_LINE_LIMIT)
    expect(line).toContain('#10 on todo/title')
    expect(line).toContain('and 2 more: call mcp__molda__marks')
    expect(line).toContain('…')
    expect(line).toContain('(mcp__molda__marks has the long notes whole)')
  })
})
