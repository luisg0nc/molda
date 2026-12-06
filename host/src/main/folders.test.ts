import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Adopted, FolderOffer, ItemInfo } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { BriefStore } from './brief/store'
import { ADOPT_TIMEOUT_MS, Folders, type FoldersDeps, RECOGNIZE_TIMEOUT_MS, type Recognizer } from './folders'
import { MarkStore } from './marks'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'

let root: string
let project: ProjectInfo
let book: ProjectBook | null
let brief: BriefStore
let marks: MarkStore
let notices: string[]
let logged: string[]
let recognizers: Recognizer[]
let checked: string[]
let folders: Folders

const NOTHING: Adopted = { entries: [], marks: [], frames: {}, lines: [] }

const offer = (ids: string[], over: Partial<FolderOffer> = {}): FolderOffer => ({
  says: `A folder of ${ids.length} notes`,
  items: ids.map((id) => ({ id, kind: 'note' })),
  skipped: [],
  adopt: async () => NOTHING,
  ...over
})

const toolkit = (id: string, name: string, answer: Recognizer['recognize']): Recognizer => ({ toolkit: id, name, kinds: [{ kind: 'note', name: 'Note' }], recognize: answer })
const answers = (id: string, name: string, made: FolderOffer | null): Recognizer => toolkit(id, name, async () => made)

const deps = (): FoldersDeps => {
  const items = (): ItemInfo[] => (book?.get().items ?? []).map((item) => ({ id: item.id, toolkit: item.toolkit, kind: item.kind, dir: join(project.dir, item.folder) }))
  return {
    recognizers: () => recognizers,
    book: (open) => (open.id === project.id ? book : null),
    brief: { addBrought: (...args) => brief.addBrought(...args) },
    marks: { add: (...args) => marks.add(...args) },
    checks: (id) => new Map(id === 'example' ? [['says-words', { kind: 'note' }]] : []),
    checkSoon: () => checked.push(...items().map((item) => item.id)),
    notify: (_id, words) => notices.push(words),
    log: (id, message) => logged.push(`${id}: ${message}`)
  }
}

/** `<project>/<name>/note.md`. */
const note = (name: string): void => {
  mkdirSync(join(project.dir, name), { recursive: true })
  writeFileSync(join(project.dir, name, 'note.md'), `# ${name}\n`)
}

const openBook = (): Promise<ProjectBook> => ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['example', 'other'] })

const molda = () => book!.get()
const written = (): boolean => existsSync(join(project.dir, 'molda.json'))

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-folders-')))
  project = { id: 'p000000000000', dir: join(root, 'lamp'), name: 'lamp' }
  mkdirSync(project.dir)
  note('box')
  note('lid')
  book = await openBook()
  const quiet = { notify: () => {} }
  brief = new BriefStore({
    project: (id) => (id === project.id ? project : undefined),
    scopes: () => ({ items: new Set(book!.get().items.map((item) => item.id)), links: new Set() }),
    notices: quiet
  })
  marks = new MarkStore({
    project: (id) => (id === project.id ? project : undefined),
    items: async () => book!.get().items.map((item) => ({ id: item.id, views: [{ id: 'scene' }, { id: 'text' }] })),
    notices: quiet
  })
  await brief.open(project)
  await marks.open(project)
  notices = []
  logged = []
  checked = []
  recognizers = []
  folders = new Folders(deps())
})

afterEach(async () => {
  vi.useRealTimers()
  await brief.writing()
  await marks.writing()
  rmSync(root, { recursive: true, force: true })
})

const shown = () => folders.offers(project.id)

describe('asking the toolkits about a folder', () => {
  test('shows what each that knows it offers, by toolkit id, and writes nothing', async () => {
    recognizers = [
      answers('other', 'Other', offer(['lid'])),
      answers('none', 'None', null),
      answers('example', 'Example', offer(['box'], { says: 'A folder of 1 note', skipped: [{ folder: 'old', why: 'it has no note' }] }))
    ]
    await folders.ask(project)
    expect(shown()).toEqual([
      { toolkit: 'example', name: 'Example', says: 'A folder of 1 note', items: [{ id: 'box', kind: 'note', kindName: 'Note' }], skipped: [{ folder: 'old', why: 'it has no note' }] },
      { toolkit: 'other', name: 'Other', says: 'A folder of 1 notes', items: [{ id: 'lid', kind: 'note', kindName: 'Note' }], skipped: [] }
    ])
    expect(written()).toBe(false)
    expect(existsSync(join(project.dir, '.molda'))).toBe(false)
  })

  test('hands each the folder, and asks them all at once', async () => {
    const asked: string[] = []
    let let_go = (): void => {}
    const gate = new Promise<void>((go) => (let_go = go))
    recognizers = ['example', 'other'].map((id) => toolkit(id, id, async (dir) => (asked.push(dir), await gate, null)))
    const done = folders.ask(project)
    await vi.waitFor(() => expect(asked).toEqual([project.dir, project.dir]))
    let_go()
    await done
    expect(shown()).toBeNull()
  })

  test('a recognizer that throws costs only itself', async () => {
    recognizers = [toolkit('bad', 'Bad', () => Promise.reject(new Error('boom'))), answers('example', 'Example', offer(['box']))]
    await folders.ask(project)
    expect(shown()?.map((one) => one.toolkit)).toEqual(['example'])
    expect(logged.join('\n')).toContain('boom')
    expect(notices).toEqual([])
  })

  test('one that is too slow is given 10 s, then passed over, and its signal aborts', async () => {
    let signal: AbortSignal | undefined
    recognizers = [toolkit('slow', 'Slow', (_dir, ctx) => ((signal = ctx.signal), new Promise(() => {}))), answers('example', 'Example', offer(['box']))]
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = folders.ask(project)
    await vi.waitFor(() => expect(signal).toBeDefined())
    await vi.advanceTimersByTimeAsync(RECOGNIZE_TIMEOUT_MS)
    await done
    expect(shown()?.map((one) => one.toolkit)).toEqual(['example'])
    expect(signal!.aborted).toBe(true)
    expect(logged.join('\n')).toContain('did not answer in 10 s')
  })

  test('a folder with molda.json is never offered, whatever the file holds', async () => {
    writeFileSync(join(project.dir, 'molda.json'), 'nonsense')
    const recognize = vi.fn(async () => offer(['box']))
    recognizers = [toolkit('example', 'Example', recognize)]
    await folders.ask(project)
    expect(recognize).not.toHaveBeenCalled()
    expect(shown()).toBeNull()
  })

  test.each([
    ['a folder that is not there', ['box', 'gone'], 'there is no folder gone'],
    ['what is no item id', ['box', 'My_Box'], '"My_Box" is not an item id'],
    ['a name the app keeps', ['box', 'shelf'], '"shelf" is a name MOLDA keeps'],
    ['one id twice', ['box', 'box'], 'The id "box" is taken.']
  ])('an offer naming %s is refused whole with a notice', async (_what, ids, why) => {
    note('shelf')
    note('My_Box')
    recognizers = [answers('bad', 'Bad', offer(ids)), answers('example', 'Example', offer(['lid']))]
    await folders.ask(project)
    expect(shown()?.map((one) => one.toolkit)).toEqual(['example'])
    expect(notices).toHaveLength(1)
    expect(notices[0]).toContain("Bad's offer was not taken")
    expect(notices[0]).toContain(why)
  })

  // A computer that takes capitals for the same answers a `stat` for any of them: the folder's listing is what says.
  test('an offer of an item whose folder is spelled in other capitals is refused whole', async () => {
    note('Shelf-2')
    recognizers = [answers('bad', 'Bad', offer(['box', 'shelf-2']))]
    await folders.ask(project)
    expect(shown()).toBeNull()
    expect(notices[0]).toContain('there is no folder shelf-2: it is there as Shelf-2, and must be named exactly shelf-2.')
  })

  test('one whose folder was renamed in its capitals since it was shown is refused as it is taken', async () => {
    note('box')
    note('lid')
    recognizers = [answers('example', 'Example', offer(['box', 'lid']))]
    await folders.ask(project)
    renameSync(join(project.dir, 'lid'), join(project.dir, 'Lid'))
    await folders.take(project.id, ['example'])
    expect(written()).toBe(false)
    expect(notices[0]).toContain('there is no folder lid')
  })

  test("an offer of a kind that is not the toolkit's is refused whole", async () => {
    recognizers = [answers('bad', 'Bad', offer(['box'], { items: [{ id: 'box', kind: 'sheet' }] }))]
    await folders.ask(project)
    expect(shown()).toBeNull()
    expect(notices[0]).toContain('has no item kind "sheet"')
  })

  test.each([
    ['says nothing', { says: '' }],
    ['has no items', { items: [] }],
    ['has no adopt', { adopt: undefined as never }],
    ['skips what has no why', { skipped: [{ folder: 'x' }] as never }]
  ])('an offer that %s is none', async (_what, over) => {
    recognizers = [answers('bad', 'Bad', offer(['box'], over))]
    await folders.ask(project)
    expect(shown()).toBeNull()
    expect(logged.join('\n')).toContain('bad: ')
  })

  test('tells whoever listens, and lets the offer go with its project', async () => {
    const heard = vi.fn()
    folders.onChange(heard)
    recognizers = [answers('example', 'Example', offer(['box']))]
    await folders.ask(project)
    expect(heard).toHaveBeenLastCalledWith(project.id, shown())
    folders.keepOnly(null)
    expect(shown()).toBeNull()
  })

  test('answers nothing for a project that was left meanwhile', async () => {
    let let_go = (): void => {}
    recognizers = [toolkit('example', 'Example', () => new Promise((done) => (let_go = () => done(offer(['box'])))))]
    const done = folders.ask(project)
    await vi.waitFor(() => expect(recognizers).toHaveLength(1))
    await new Promise((tick) => setTimeout(tick, 20))
    folders.keepOnly(null)
    let_go()
    await done
    expect(shown()).toBeNull()
  })

  test('an offer is let go once the folder has a molda.json', async () => {
    recognizers = [answers('example', 'Example', offer(['box']))]
    await folders.ask(project)
    await book!.change((file) => ({ ...file, toolkits: ['example'] }))
    folders.fileWritten(project)
    await vi.waitFor(() => expect(shown()).toBeNull())
  })
})

describe('"Open it empty"', () => {
  test('writes nothing, and the offer is gone', async () => {
    recognizers = [answers('example', 'Example', offer(['box']))]
    await folders.ask(project)
    folders.leave(project.id)
    expect(shown()).toBeNull()
    expect(written()).toBe(false)
    expect(existsSync(join(project.dir, '.molda'))).toBe(false)
    expect(folders.takeLine(project.id)).toBe('')
  })
})

describe('taking an offer', () => {
  const take = async (...ids: string[]) => folders.take(project.id, ids)
  const ask = async (...made: Recognizer[]) => {
    recognizers = made
    await folders.ask(project)
  }

  test('puts its items and toolkit into molda.json, then asks it to adopt, with them there', async () => {
    let seen: string[] = []
    const adopt = vi.fn(async () => ((seen = molda().items.map((item) => item.id)), { ...NOTHING, frames: { lid: { position: [60, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] } } }))
    await ask(answers('example', 'Example', offer(['box', 'lid'], { adopt })))
    await take('example')
    expect(seen).toEqual(['box', 'lid'])
    expect(adopt).toHaveBeenCalledWith(project, { signal: expect.any(AbortSignal) })
    expect(molda().toolkits).toEqual(['example', 'other'])
    expect(molda().items.map(({ id, toolkit: owner, kind, folder, frame }) => [id, owner, kind, folder, frame])).toEqual([
      ['box', 'example', 'note', 'box', null],
      ['lid', 'example', 'note', 'lid', { position: [60, 0, 0], rotation: [0, 0, 0] }]
    ])
    expect(shown()).toBeNull()
    expect(written()).toBe(true)
  })

  test('adds the toolkit to those switched on when it was not among them', async () => {
    recognizers = [answers('third', 'Third', offer(['box']))]
    await folders.ask(project)
    await take('third')
    expect(molda().toolkits).toEqual(['example', 'other', 'third'])
  })

  test('adds its entries and marks, each as by whom it says and stamped with the toolkit', async () => {
    await ask(answers('example', 'Example', offer(['box'], {
      adopt: async () => ({
        ...NOTHING,
        entries: [
          { item: 'box', kind: 'words', text: 'A box', by: 'person' },
          { item: 'box', kind: 'decision', text: 'It is blue', by: 'agent' },
          { item: 'box', kind: 'words', text: 'Said by the agent', by: 'agent' },
          { item: 'box', kind: 'requirement', text: 'It says box', by: 'person', check: { check: 'says-words', params: { words: 'box' } } }
        ],
        marks: [{ item: 'box', note: 'move it', anchor: { in: 'scene', ref: 'box', point: [0, 0, 0] }, by: 'agent' }]
      })
    })))
    await take('example')
    expect(brief.list(project.id).map((one) => [one.kind, one.by, one.adopted, one.text])).toEqual([
      ['words', 'person', 'example', 'A box'],
      ['decision', 'agent', 'example', 'It is blue'],
      ['words', 'agent', 'example', 'Said by the agent'],
      ['requirement', 'person', 'example', 'It says box']
    ])
    expect(brief.list(project.id)[3]!.check).toEqual({ test: 'toolkit', toolkit: 'example', check: 'says-words', params: { words: 'box' } })
    expect(marks.list(project.id)).toMatchObject([{ item: 'box', by: 'agent', adopted: 'example', note: 'move it', status: 'sent' }])
    expect(checked).toContain('box')
    expect(notices).toEqual([])
  })

  test("leaves out an entry whose check is not that toolkit's own, with a line that says so", async () => {
    await ask(answers('example', 'Example', offer(['box'], {
      adopt: async () => ({ ...NOTHING, entries: [{ item: 'box', kind: 'requirement', text: 'x', by: 'person', check: { check: 'clearance-of-another', params: {} } }], lines: ['Brought 1 note.'] })
    })))
    await take('example')
    expect(brief.list(project.id)).toEqual([])
    expect(notices).toEqual(['Example brought this folder in. Brought 1 note. An entry on box was left out: "clearance-of-another" is not a check of Example.'])
  })

  test.each([
    ['an entry on an item that is not of the offer', { entries: [{ item: 'lid', kind: 'words', text: 'x', by: 'person' }] }, 'An entry on lid was left out'],
    ['an entry of a kind that is not brought', { entries: [{ item: 'box', kind: 'question', text: 'x', by: 'person' }] }, 'An entry on box was left out'],
    ['an entry by nobody', { entries: [{ item: 'box', kind: 'words', text: 'x' }] }, 'An entry on box was left out'],
    ['an entry with no words', { entries: [{ item: 'box', kind: 'words', text: ' ', by: 'person' }] }, 'An entry on box was left out'],
    ['a mark of an item that is not of the offer', { marks: [{ item: 'lid', note: 'x', anchor: { in: 'scene', ref: null, point: [0, 0, 0] }, by: 'person' }] }, 'A mark on lid was left out'],
    ['a mark with no anchor', { marks: [{ item: 'box', note: 'x', by: 'person' }] }, 'A mark on box was left out'],
    ['a place for an item that is not of the offer', { frames: { lid: { position: [1, 1, 1], rotation: [0, 0, 0] } } }, 'The place of lid was left out'],
    ['a place that is none', { frames: { box: { position: [1] } } }, 'The place of box was left out']
  ])('leaves out %s, and keeps the rest', async (_what, over, line) => {
    await ask(answers('example', 'Example', offer(['box'], { adopt: async () => ({ ...NOTHING, ...(over as unknown as Partial<Adopted>) }) })))
    await take('example')
    expect(molda().items.map((item) => item.id)).toEqual(['box'])
    expect(brief.list(project.id)).toEqual([])
    expect(marks.list(project.id)).toEqual([])
    expect(notices.join(' ')).toContain(line)
  })

  test('says its lines as a notice, and carries them once with the first prompt', async () => {
    await ask(answers('example', 'Example', offer(['box'], { adopt: async () => ({ ...NOTHING, lines: ['Two notes\nbrought in.', 'Nothing changed.'] }) })))
    await take('example')
    expect(notices).toEqual(['Example brought this folder in. Two notes brought in. Nothing changed.'])
    expect(folders.takeLine(project.id)).toBe('Brought into this project from its folder, by Example: Two notes brought in. Nothing changed.')
    expect(folders.takeLine(project.id)).toBe('')
  })

  test('keeps the items when adopt throws, and says so', async () => {
    await ask(answers('example', 'Example', offer(['box'], { adopt: () => Promise.reject(new Error('its file is broken')) })))
    await take('example')
    expect(molda().items.map((item) => item.id)).toEqual(['box'])
    expect(notices).toEqual(['Example made its items, but could not bring over the rest: its file is broken'])
  })

  test('gives adopt 60 s, then goes on, and its signal aborts', async () => {
    let signal: AbortSignal | undefined
    await ask(answers('example', 'Example', offer(['box'], { adopt: (_project, ctx) => ((signal = ctx.signal), new Promise(() => {})) })))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = take('example')
    await vi.waitFor(() => expect(signal).toBeDefined())
    await vi.advanceTimersByTimeAsync(ADOPT_TIMEOUT_MS)
    await done
    expect(signal!.aborted).toBe(true)
    expect(notices[0]).toContain('did not answer in 60 s')
  })

  describe('of two', () => {
    const both = () => ask(answers('example', 'Example', offer(['box'])), answers('other', 'Other', offer(['box', 'lid'])))

    test.each([
      ['example', ['box'], ['example']],
      ['other', ['box', 'lid'], ['other', 'other']]
    ])('%s can be taken alone', async (one, ids, owners) => {
      await both()
      await take(one)
      expect(molda().items.map((item) => item.id)).toEqual(ids)
      expect(molda().items.map((item) => item.toolkit)).toEqual(owners)
      expect(notices).toEqual([])
    })

    test('with an id in common, the first takes its items and the second is refused alone', async () => {
      await both()
      await take('other', 'example')
      expect(molda().items.map((item) => [item.id, item.toolkit])).toEqual([['box', 'example']])
      expect(notices).toEqual(["Other's offer names box, which Example's took: it was not taken"])
    })

    test('a third stands when the second is refused', async () => {
      note('base')
      await ask(answers('example', 'Example', offer(['box'])), answers('other', 'Other', offer(['box', 'lid'])), answers('third', 'Third', offer(['base'])))
      await take('example', 'other', 'third')
      expect(molda().items.map((item) => item.id)).toEqual(['box', 'base'])
      expect(notices).toHaveLength(1)
    })
  })

  test('refuses an offer whose folder has gone since it was shown', async () => {
    await ask(answers('example', 'Example', offer(['box', 'lid'])))
    rmSync(join(project.dir, 'lid'), { recursive: true })
    await take('example')
    expect(written()).toBe(false)
    expect(notices[0]).toContain('there is no folder lid')
  })

  test('with none of the offers named, writes nothing', async () => {
    await ask(answers('example', 'Example', offer(['box'])))
    await take()
    expect(written()).toBe(false)
  })

  test('is refused once there is a molda.json, which is left as it is', async () => {
    await ask(answers('example', 'Example', offer(['box'])))
    await book!.change((file) => ({ ...file, toolkits: [] }))
    await expect(take('example')).rejects.toThrow('molda.json')
    expect(molda().items).toEqual([])
  })

  test('is refused when nothing is offered', async () => {
    await expect(take('example')).rejects.toThrow('Nothing is offered')
  })
})
