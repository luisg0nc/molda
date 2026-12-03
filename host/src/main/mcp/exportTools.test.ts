// The agent's `exports` and `export`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setId } from '../../shared/exports'
import { exportsHarness, type Harness } from '../../test/exportsHarness'
import { PLAN_EXPORTS_NOTHING } from '../sessions/itemNew'
import { exportTools } from './exportTools'
import type { RegisteredTool } from './registry'

let h: Harness
let tools: RegisteredTool[]
let mode: string | undefined
beforeEach(async () => {
  h = await exportsHarness()
  mode = 'default'
  // The tool's own wait: an export that is to end within it must, however busy the machine.
  tools = exportTools({ exporter: h.exporter, saved: h.saved, sessionMode: () => mode })
})
afterEach(() => h.end())

async function call(name: 'exports' | 'export', input: Record<string, unknown> = {}) {
  const tool = tools.find((one) => one.name === name)!
  const reply = await tool.run(input, h.project)
  await h.settle()
  return { words: reply.content.map((one) => (one.type === 'text' ? one.text : '')).join('\n'), refused: reply.isError === true }
}

test('export with an item and an export makes one, and answers the folder and the files; the same again says so', async () => {
  h.build('todo', 'one')
  const first = await call('export', { item: 'todo', export: 'words', options: { letters: 'upper' } })
  const folder = `.molda/${setId(h.store.read(h.project.id).sets[0]!)}`
  expect(first).toEqual({ refused: false, words: `Made 1.\nIn ${folder}: note.txt` })
  expect(h.text(...folder.split('/'), 'note.txt')).toBe('ONE')
  expect((await call('export', { item: 'todo', export: 'words', options: { letters: 'upper' } })).words).toBe(`Made earlier from #1: nothing was made again.\nIn ${folder}: note.txt`)
  // A one-off writes nothing in exports/.
  expect(h.files('exports')).toEqual([])
})

test('one that takes longer than it waits runs on, with jobs to ask', async () => {
  h.build('todo', 'one')
  let open!: () => void
  h.control.gate = new Promise((resolve) => (open = resolve))
  const hasty = exportTools({ exporter: h.exporter, saved: h.saved, sessionMode: () => mode, waitMs: 200 })
  const tool = hasty.find((one) => one.name === 'export')!
  const reply = await tool.run({ item: 'todo', export: 'words' }, h.project)
  expect(reply.content).toEqual([{ type: 'text', text: 'Words is still being made from todo: call mcp__molda__jobs for how it stands.' }])
  open()
  await expect.poll(() => h.jobs.running(h.project.id), { timeout: 8000 }).toEqual([])
})

test('with an item alone, or with nothing, it runs what is saved and reports each', async () => {
  h.build('todo', 'one')
  h.build('lid', 'two')
  expect(await call('export')).toEqual({ refused: true, words: 'No export is saved. The person saves one on the Export page; to make one set now, name an item and an export.' })
  await h.saved.save(h.project, { item: 'todo', export: 'words', pieces: 'all' })
  await h.saved.save(h.project, { item: 'lid', export: 'words', pieces: 'all' })
  expect(await call('export', { item: 'todo' })).toEqual({ refused: false, words: 'todo S1 (Words): Made 1. Written to exports/todo/: note.txt.' })
  expect(h.files('exports')).toEqual(['todo/note.txt'])
  expect((await call('export')).words.split('\n').sort()).toEqual(['lid S2 (Words): Made 1. Written to exports/lid/: note.txt.', 'todo S1 (Words): Made 1. Written to exports/todo/: note.txt.'])
})

test('a file MOLDA did not write is refused in the words the page uses, and the agent is told not to try again', async () => {
  h.build('todo', 'one')
  await h.saved.save(h.project, { item: 'todo', export: 'words', pieces: 'all' })
  mkdirSync(h.path('exports', 'todo'), { recursive: true })
  writeFileSync(h.path('exports', 'todo', 'note.txt'), 'mine')
  const reply = await call('export', { item: 'todo' })
  const page = (await h.saved.views(h.project, 'todo'))[0]!.problem!
  expect(page).toContain('exports/todo/note.txt was not written by MOLDA')
  expect(reply).toEqual({ refused: true, words: `todo S1 (Words): ${page}\nTell the person, and do not try again: only they can choose Replace it or Remove it, on the Export page.` })
  expect(h.text('exports', 'todo', 'note.txt')).toBe('mine')
})

test('keep_up_to_date switches a saved export on and off', async () => {
  h.build('todo', 'one')
  await h.saved.save(h.project, { item: 'todo', export: 'words', pieces: 'all' })
  expect(await call('export', { saved: 'S1', keep_up_to_date: true })).toEqual({ refused: false, words: 'S1 is kept up to date: it is exported after each good build.' })
  h.build('todo', 'two')
  await h.settle()
  expect(h.text('exports', 'todo', 'note.txt')).toBe('two')
  expect((await call('export', { saved: 'S1', keep_up_to_date: false })).words).toBe('S1 is not kept up to date any more. Its files in exports/todo/ stay as they are.')
})

test.each([
  [{ keep_up_to_date: true }, 'keep_up_to_date takes `saved`, the id of a saved export (the exports tool lists them), and nothing else.'],
  [{ saved: 'S1', keep_up_to_date: true, export: 'words' }, 'keep_up_to_date takes `saved`'],
  [{ export: 'words' }, 'A one-off export takes the item it is of.'],
  [{ item: 'todo', options: {} }, '`options` and `build` are of a one-off: name the export too.'],
  [{ saved: 'S9' }, 'There is no saved export "S9".'],
  [{ item: 'none' }, 'There is no item "none".'],
  [{ item: 'todo', export: 'none' }, 'todo has no export "none"']
])('%j is refused in words', async (input, words) => {
  h.build('todo', 'one')
  const reply = await call('export', input)
  expect(reply.refused).toBe(true)
  expect(reply.words).toContain(words)
})

test('in Plan first nothing is exported or switched, whoever let the call through', async () => {
  h.build('todo', 'one')
  mode = 'plan'
  expect(await call('export', { item: 'todo', export: 'words' })).toEqual({ refused: true, words: PLAN_EXPORTS_NOTHING })
  expect(h.made).toEqual([])
})

describe('exports', () => {
  test('lists what is saved and the sets, each with its folder, its files and whether it is kept', async () => {
    h.build('todo', 'one')
    expect((await call('exports')).words).toBe('Nothing has been exported, and no export is saved.')
    await h.saved.save(h.project, { item: 'todo', export: 'words', options: { letters: 'upper' }, pieces: 'all' })
    await call('export', { item: 'todo' })
    const id = setId(h.store.read(h.project.id).sets[0]!)
    await h.exporter.keep(h.project.id, id, true)
    expect((await call('exports', { item: 'todo' })).words).toBe(
      [
        'Saved: S1, Words of todo {"letters":"upper","count":false}, all pieces, from #1. Files in exports/todo/: note.txt.',
        `Set: Words of todo #1, in .molda/${id}: note.txt. Kept: never pruned.`
      ].join('\n')
    )
    expect((await call('exports', { item: 'lid' })).words).toBe('Nothing has been exported, and no export is saved.')
    expect((await call('exports', { item: 'none' })).refused).toBe(true)
  })
})
