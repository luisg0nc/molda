// "Make usual": the export an item's toolkit suggests, asked once of a build; and what the page's table is told, for
// which no toolkit is asked anything.
import type { ExportDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { exportsHarness, type Harness } from '../../test/exportsHarness'
import { exportItem, exportRows } from './page'
import { EXPORT_ASK_TIMEOUT_MS, USUAL_AT_ONCE } from './run'

let h: Harness
/** Every call of an advice or a pieces, as `<export> <item> #<build>`. */
let asked: string[]
beforeEach(async () => {
  h = await exportsHarness()
  h.defs.clear()
  asked = []
})
afterEach(() => {
  vi.useRealTimers()
  h.end()
})

type Advice = NonNullable<ExportDef['advice']>
const suggests = (line: string): Awaited<ReturnType<Advice>> => ({ line, suggest: { options: {}, pieces: 'all' } })

/** Registers an export whose advice answers this; in the order of the calls. */
function offer(id: string, advice?: (item: string) => ReturnType<Advice>): void {
  h.register({
    id,
    kind: 'note',
    name: id.toUpperCase(),
    line: `The ${id}`,
    options: {},
    ...(advice
      ? {
          advice: async (item, { build }) => {
            asked.push(`${id} ${item.id} #${build.number}`)
            return advice(item.id)
          }
        }
      : {}),
    make: async () => ({ verdict: 'Made', files: [] })
  })
}
const usual = (item = 'todo') => h.exporter.usual(h.project, item)

describe('the usual export', () => {
  test('is the first, in the order registered, whose advice suggests', async () => {
    offer('zeta', async () => ({ line: 'Only a word.' }))
    offer('mid', async () => suggests('Printed.'))
    offer('alpha', async () => suggests('Machined.'))
    h.build('todo', 'one')
    expect(await usual()).toEqual({ build: 1, usual: { export: 'mid', name: 'MID', line: 'Printed.', options: {} } })
    expect(asked).toEqual(['zeta todo #1', 'mid todo #1'])
  })

  test('there is none without a suggestion, nor without a good build, which is asked nothing', async () => {
    offer('one', async () => ({ line: 'Only a word.' }))
    offer('two')
    expect(await usual()).toEqual({ build: null, usual: null })
    expect(asked).toEqual([])
    h.build('todo', 'one')
    expect(await usual()).toEqual({ build: 1, usual: null })
  })

  test('there is none when an advice throws before one that suggests', async () => {
    offer('bad', async () => {
      throw new Error('no')
    })
    offer('good', async () => suggests('Yes.'))
    h.build('todo', 'one')
    expect(await usual()).toEqual({ build: 1, usual: null })
  })

  test('there is none when an advice is too slow', async () => {
    vi.useFakeTimers()
    offer('slow', () => new Promise(() => {}))
    h.build('todo', 'one')
    const answer = usual()
    await vi.advanceTimersByTimeAsync(EXPORT_ASK_TIMEOUT_MS + 1)
    expect(await answer).toEqual({ build: 1, usual: null })
  })

  test('a toolkit switched off is asked nothing, and has none of the build its row names', async () => {
    offer('one', async () => suggests('Yes.'))
    h.build('todo', 'one')
    h.on.clear()
    const row = (await exportRows(h.exporter, h.saved, h.project)).find((one) => one.item === 'todo')
    // A row listed for what was saved or made of it names its build, and takes only an answer of that build.
    expect(await usual()).toEqual({ build: 1, usual: null })
    if (row) expect(row.build).toBe(1)
    expect(await usual('lid')).toEqual({ build: null, usual: null })
    expect(await usual('nothing')).toEqual({ build: null, usual: null })
    expect(asked).toEqual([])
  })

  test('each answer is kept for the item and the build: asked again only of a newer one', async () => {
    offer('one', async () => suggests('Yes.'))
    h.build('todo', 'one')
    h.build('lid', 'one')
    await Promise.all([usual(), usual(), usual('lid')])
    await usual()
    // What is shown under the table is the same answer.
    await exportItem(h.exporter, h.saved, h.project, 'todo')
    expect(asked.sort()).toEqual(['one lid #1', 'one todo #1'])
    h.build('todo', 'two')
    await usual()
    expect(asked.at(-1)).toBe('one todo #2')
  })

  test('only a few items are asked at once', async () => {
    const open: Array<() => void> = []
    offer('one', () => new Promise((resolve) => open.push(() => resolve(suggests('Yes.')))))
    h.items.push(...['c', 'd', 'e', 'f'].map((id) => ({ id, toolkit: 'example', kind: 'note', dir: h.path(id) })))
    for (const { id } of h.items) h.build(id, 'one')
    const all = Promise.all(h.items.map((one) => usual(one.id)))
    for (let done = 0; done < h.items.length; done++) {
      await expect.poll(() => open.length).toBeGreaterThan(done)
      expect(open.length - done).toBeLessThanOrEqual(USUAL_AT_ONCE)
      open[done]!()
    }
    expect((await all).every((one) => one.usual !== null)).toBe(true)
  })
})

describe('what the page is told', () => {
  test('the table asks no toolkit anything, and lists what has something to export', async () => {
    offer('one', async () => suggests('Yes.'))
    h.build('todo', 'one')
    await h.saved.save(h.project, { item: 'todo', export: 'one', pieces: 'all' })
    asked.length = 0
    expect(await exportRows(h.exporter, h.saved, h.project)).toEqual([
      { item: 'todo', toolkit: 'example', build: 1, saved: [{ id: 'S1', running: false, lastBuild: 0, failed: null, problem: null, inTheWay: 0, written: false }] },
      { item: 'lid', toolkit: 'example', build: null, saved: [] }
    ])
    expect(asked).toEqual([])
  })

  test('one item is told whole, and opens on its usual export', async () => {
    offer('beta', async () => suggests('Second by name, first registered.'))
    offer('alpha', async () => suggests('First by name.'))
    h.build('todo', 'one')
    const told = await exportItem(h.exporter, h.saved, h.project, 'todo')
    expect(told!.exports.map((one) => one.id)).toEqual(['alpha', 'beta'])
    expect(told!.first).toBe('beta')
    expect(await exportItem(h.exporter, h.saved, h.project, 'nothing')).toBeNull()
  })
})
