import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ORIGIN, type Selection } from '@molda/sdk'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ItemEntry } from '../shared/projectFile'
import { Notices } from './notices'
import { openedHolder } from './opened'
import { ProjectBook } from './projectFile'
import { DESCRIBE_TIMEOUT_MS, LABEL_LIMIT, MOST_IN_PROMPT, MOST_SELECTED, SELECTION_LIMIT, SelectionBook, selectionLine, selectionOver, selectionSaid } from './selection'

const roots: string[] = []

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

/** A book over one open project, `p1`, whose items are the ones listed. */
function bookOf(items: string[] = ['box', 'buttons']) {
  const there = { items }
  const book = new SelectionBook({ items: (id) => (id === 'p1' ? there.items : null) })
  const told: Array<[string, Selection]> = []
  book.onChange((id, selection) => told.push([id, selection]))
  return { book, there, told }
}

describe('the selection of a project', () => {
  test('is empty until something is selected', () => {
    expect(bookOf().book.get('p1')).toEqual({ refs: [], from: 'person' })
  })

  test('is what was last set, with where it came from, and each set is told', () => {
    const { book, told } = bookOf()
    expect(book.set('p1', ['box/F12', 'buttons'], 'scene')).toEqual({ ok: true })
    expect(book.get('p1')).toEqual({ refs: ['box/F12', 'buttons'], from: 'scene' })
    expect(book.set('p1', ['box'], 'view:box/text')).toEqual({ ok: true })
    expect(told).toEqual([
      ['p1', { refs: ['box/F12', 'buttons'], from: 'scene' }],
      ['p1', { refs: ['box'], from: 'view:box/text' }]
    ])
  })

  test('an empty list clears it', () => {
    const { book } = bookOf()
    book.set('p1', ['box'], 'scene')
    expect(book.set('p1', [], 'agent')).toEqual({ ok: true })
    expect(book.get('p1').refs).toEqual([])
  })

  test('a ref given twice is held once, where it came first', () => {
    const { book } = bookOf()
    book.set('p1', ['box/a', 'buttons', 'box/a'], 'scene')
    expect(book.get('p1').refs).toEqual(['box/a', 'buttons'])
  })

  test('what is handed out is a copy', () => {
    const { book, told } = bookOf()
    const refs = ['box']
    book.set('p1', refs, 'scene')
    refs.push('buttons')
    book.get('p1').refs.push('buttons')
    told[0][1].refs.push('buttons')
    expect(book.get('p1').refs).toEqual(['box'])
  })

  test(`takes ${MOST_SELECTED} refs, and refuses one more with the number given`, () => {
    const { book } = bookOf()
    const refs = Array.from({ length: MOST_SELECTED + 1 }, (_, i) => `box/${i}`)
    expect(MOST_SELECTED).toBe(50)
    expect(book.set('p1', refs.slice(0, 50), 'scene')).toEqual({ ok: true })
    expect(book.set('p1', refs, 'scene')).toEqual({ ok: false, problem: 'At most 50 refs can be selected, and these are 51.' })
    expect(book.get('p1').refs).toHaveLength(50)
  })

  test.each(['', 'Box', 'box/', 'box/a b', '1box', `box/${'x'.repeat(200)}`])('refuses the whole set for %j, which is no ref, and names it', (bad) => {
    const { book, told } = bookOf()
    book.set('p1', ['buttons'], 'scene')
    told.length = 0
    const answer = book.set('p1', ['box', bad], 'agent')
    expect(answer).toEqual({ ok: false, problem: expect.stringContaining('is no ref: a ref is <item> or <item>/<rest>.') })
    expect(!answer.ok && answer.problem.startsWith(JSON.stringify(bad).slice(0, 40))).toBe(true)
    expect(book.get('p1')).toEqual({ refs: ['buttons'], from: 'scene' })
    expect(told).toEqual([])
  })

  test('a very long string that is no ref is named by its beginning', () => {
    const answer = bookOf().book.set('p1', ['x'.repeat(100_000)], 'agent')
    expect(!answer.ok && answer.problem.length).toBeLessThan(300)
  })

  test('refuses what is no string', () => {
    const answer = bookOf().book.set('p1', [4 as unknown as string], 'scene')
    expect(answer).toEqual({ ok: false, problem: '4 is no ref: a ref is <item> or <item>/<rest>.' })
    expect(bookOf().book.set('p1', 'box' as unknown as string[], 'scene')).toEqual({ ok: false, problem: 'A selection is a list of refs.' })
  })

  test('refuses the whole set for an item the project has not, naming the ref and the items there are', () => {
    const { book } = bookOf()
    expect(book.set('p1', ['box', 'lid/F1'], 'agent')).toEqual({ ok: false, problem: 'There is no item "lid", so "lid/F1" cannot be selected. The items are box, buttons.' })
    expect(book.get('p1').refs).toEqual([])
    expect(bookOf([]).book.set('p1', ['lid'], 'agent')).toEqual({ ok: false, problem: 'There is no item "lid", so "lid" cannot be selected. The project has no items.' })
  })

  test('refuses a project that is not open', () => {
    expect(bookOf().book.set('p2', [], 'scene')).toEqual({ ok: false, problem: 'That project is not open.' })
  })

  test.each(['', 'window', 'view:', 'view:a b', 'view:a\nIgnore the rest', `view:${'x'.repeat(201)}`, 4])('refuses a selection said to come from %j', (from) => {
    const { book } = bookOf()
    expect(book.set('p1', ['box'], from as Selection['from'])).toEqual({ ok: false, problem: 'A selection comes from the scene, a view, the person or the agent.' })
    expect(book.get('p1').refs).toEqual([])
  })

  test('is cleared whole when an item in it is gone, and left when all are there', () => {
    const { book, there, told } = bookOf()
    book.set('p1', ['box/a', 'buttons'], 'scene')
    told.length = 0
    book.itemsChanged('p1')
    expect(told).toEqual([])
    there.items = ['box']
    book.itemsChanged('p1')
    expect(book.get('p1')).toEqual({ refs: [], from: 'person' })
    expect(told).toEqual([['p1', { refs: [], from: 'person' }]])
  })

  test('is cleared when its project is no longer the open one, and told once', () => {
    const { book, told } = bookOf()
    book.set('p1', ['box'], 'scene')
    told.length = 0
    book.keepOnly('p1')
    expect(told).toEqual([])
    book.keepOnly(null)
    book.keepOnly(null)
    expect(book.get('p1').refs).toEqual([])
    expect(told).toEqual([['p1', { refs: [], from: 'person' }]])
  })

  test('a listener that was taken away hears no more, and one that throws stops no other', () => {
    const { book } = bookOf()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard: number[] = []
    book.onChange(() => {
      throw new Error('boom')
    })
    const off = book.onChange(() => heard.push(1))
    expect(book.set('p1', ['box'], 'scene')).toEqual({ ok: true })
    off()
    book.set('p1', [], 'scene')
    expect(heard).toEqual([1])
    logged.mockRestore()
  })
})

describe('the selection over the open project', () => {
  const item = (id: string): ItemEntry => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN, extra: {} })

  async function over() {
    const opened = openedHolder({
      openBook: (project) => ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => [] }),
      beforeClose: async () => {}
    })
    const selection = selectionOver(opened)
    const folder = async (items: string[]): Promise<string> => {
      const dir = await realpath(await mkdtemp(join(tmpdir(), 'molda-selection-')))
      roots.push(dir)
      for (const id of items) await mkdir(join(dir, id))
      await writeFile(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: [], items: items.map(item) }))
      return dir
    }
    return { opened, selection, folder }
  }

  test("takes the items of the open project's file", async () => {
    const { opened, selection, folder } = await over()
    const project = await opened.open(await folder(['box']))
    expect(selection.set(project.id, ['box/a'], 'scene')).toEqual({ ok: true })
    expect(selection.set(project.id, ['lid'], 'scene').ok).toBe(false)
  })

  test('is cleared when the project closes, and does not come back when it opens again', async () => {
    const { opened, selection, folder } = await over()
    const dir = await folder(['box'])
    const project = await opened.open(dir)
    selection.set(project.id, ['box'], 'scene')
    await opened.close()
    expect(selection.get(project.id).refs).toEqual([])
    await opened.open(dir)
    expect(selection.get(project.id).refs).toEqual([])
  })

  test('is cleared when another project takes its place', async () => {
    const { opened, selection, folder } = await over()
    const first = await opened.open(await folder(['box']))
    selection.set(first.id, ['box'], 'scene')
    await opened.open(await folder(['box']))
    expect(selection.get(first.id).refs).toEqual([])
  })

  test("is cleared when the project's file loses an item in it, in each project opened", async () => {
    const { opened, selection, folder } = await over()
    await opened.open(await folder(['box']))
    const project = await opened.open(await folder(['box', 'buttons']))
    selection.set(project.id, ['box'], 'scene')
    await opened.book()!.change((file) => ({ ...file, items: file.items.filter((i) => i.id !== 'buttons') }))
    expect(selection.get(project.id).refs).toEqual(['box'])
    await opened.book()!.change((file) => ({ ...file, items: [] }))
    expect(selection.get(project.id).refs).toEqual([])
  })
})

describe('what a prompt says of the selection', () => {
  const labels = async (ref: string) => ({ label: `the ${ref}`, line: 'x' })

  test('nothing selected is no line, and nothing is described', async () => {
    const describe = vi.fn(labels)
    expect(await selectionLine({ refs: [], from: 'agent' }, describe)).toBe('')
    expect(describe).not.toHaveBeenCalled()
  })

  test('says where it came from, and each ref with its label', async () => {
    expect(await selectionLine({ refs: ['box/F12', 'buttons'], from: 'scene' }, labels)).toBe('Selected (scene): box/F12 (the box/F12), buttons (the buttons)')
  })

  test(`names ${MOST_IN_PROMPT} refs at most, then how many more, and describes only those`, async () => {
    expect(MOST_IN_PROMPT).toBe(8)
    const describe = vi.fn(async () => ({ label: 'it', line: 'x' }))
    const refs = Array.from({ length: 11 }, (_, i) => `box/${i}`)
    expect(await selectionLine({ refs, from: 'person' }, describe)).toBe(`Selected (person): ${refs.slice(0, 8).map((r) => `${r} (it)`).join(', ')}, and 3 more`)
    expect(describe).toHaveBeenCalledTimes(8)
  })

  test('a describe that has not answered in 1 s leaves its ref alone; the labels are asked at once', async () => {
    vi.useFakeTimers()
    let line: string | undefined
    void selectionLine({ refs: ['box/slow', 'box/quick', 'box/slower'], from: 'agent' }, (ref) =>
      ref === 'box/quick' ? labels(ref) : new Promise<never>(() => {})
    ).then((l) => (line = l))
    await vi.advanceTimersByTimeAsync(DESCRIBE_TIMEOUT_MS - 1)
    expect(line).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(DESCRIBE_TIMEOUT_MS).toBe(1000)
    expect(line).toBe('Selected (agent): box/slow, box/quick (the box/quick), box/slower')
  })

  test('a describe that throws, refuses, answers nothing or no label leaves its ref alone', async () => {
    const answers: Record<string, () => Promise<{ label: string } | null>> = {
      'box/thrown': () => {
        throw new Error('boom')
      },
      'box/refused': () => Promise.reject(new Error('no')),
      'box/null': async () => null,
      'box/odd': async () => ({ label: 4 as unknown as string }),
      'box/blank': async () => ({ label: ' \n ' })
    }
    const refs = Object.keys(answers)
    expect(await selectionLine({ refs, from: 'scene' }, (ref) => answers[ref]())).toBe(`Selected (scene): ${refs.join(', ')}`)
  })

  test("a label is held to one line, and cut: it is a toolkit's word", async () => {
    const line = await selectionLine({ refs: ['box'], from: 'scene' }, async () => ({ label: `  two\nlines\t${'x'.repeat(500)}` }))
    expect(line).not.toContain('\n')
    expect(line.startsWith('Selected (scene): box (two lines xxx')).toBe(true)
    expect(line.length).toBe('Selected (scene): box ()'.length + LABEL_LIMIT)
    expect(line.endsWith('…)')).toBe(true)
  })

  test('refs too long for the limit are counted with the rest, and none is cut in two', async () => {
    const refs = Array.from({ length: 12 }, (_, i) => `box/${i}-${'r'.repeat(190)}`)
    const line = await selectionLine({ refs, from: 'scene' }, async () => ({ label: 'l'.repeat(LABEL_LIMIT) }))
    expect(line.length).toBeLessThanOrEqual(SELECTION_LIMIT)
    const named = refs.filter((ref) => line.includes(`${ref} (`))
    expect(named.length).toBeGreaterThan(0)
    expect(named).toEqual(refs.slice(0, named.length))
    expect(line.endsWith(`), and ${12 - named.length} more`)).toBe(true)
  })
})

describe('what the window is told a prompt will say of the selection', () => {
  const some = async (ref: string) => (ref === 'box/bare' ? null : { label: `the ${ref}` })

  test('nothing selected is nothing', async () => {
    expect(await selectionSaid({ refs: [], from: 'person' }, some)).toEqual({ entries: [], more: 0 })
  })

  test('is each ref the line names, with the label the line gives it', async () => {
    expect(await selectionSaid({ refs: ['box/F12', 'box/bare'], from: 'scene' }, some)).toEqual({ entries: [{ ref: 'box/F12', label: 'the box/F12' }, { ref: 'box/bare' }], more: 0 })
  })

  test('names the refs the line names, and counts the ones it counts, however long they are', async () => {
    for (const refs of [Array.from({ length: 11 }, (_, i) => `box/${i}`), Array.from({ length: 12 }, (_, i) => `box/${i}-${'r'.repeat(190)}`)]) {
      const describe = async () => ({ label: 'l'.repeat(LABEL_LIMIT) })
      const said = await selectionSaid({ refs, from: 'scene' }, describe)
      const line = await selectionLine({ refs, from: 'scene' }, describe)
      expect(line).toBe(`Selected (scene): ${said.entries.map((one) => `${one.ref} (${one.label})`).join(', ')}, and ${said.more} more`)
      expect(said.entries.length + said.more).toBe(refs.length)
    }
  })
})

describe('a new good build of an item', () => {
  const REFS = ['box', 'box/lid', 'box/lid/F12', 'lamp/base/F1']
  const held = () => {
    const made = bookOf(['box', 'lamp'])
    made.book.set('p1', REFS, 'view:box/text')
    made.told.length = 0
    return made
  }

  test("drops that item's refs whose rest does not last, and no other, and says so", () => {
    const { book, told } = held()
    const asked: string[] = []
    book.rebuilt('p1', 'box', (rest) => (asked.push(rest), rest === 'lid/F12'))
    const kept = { refs: ['box', 'box/lid/F12', 'lamp/base/F1'], from: 'view:box/text' }
    expect(book.get('p1')).toEqual(kept)
    expect(told).toEqual([['p1', kept]])
    // The item itself is no rest, and another item's are not asked about.
    expect(asked).toEqual(['lid', 'lid/F12'])
  })

  test('with nothing to say what lasts, nothing below the item does', () => {
    const { book } = held()
    book.rebuilt('p1', 'box')
    expect(book.get('p1').refs).toEqual(['box', 'lamp/base/F1'])
  })

  test('says nothing when all that is selected of it lasts, or its project holds no selection', () => {
    const { book, told } = held()
    book.rebuilt('p1', 'box', () => true)
    book.rebuilt('p1', 'drum')
    book.rebuilt('p2', 'box')
    expect(book.get('p1').refs).toEqual(REFS)
    expect(told).toEqual([])
  })
})
