// `.molda/exports.json`: read with care, written whole.
import { mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { exportsHarness, type Harness } from '../../test/exportsHarness'

let h: Harness
beforeEach(async () => {
  h = await exportsHarness()
})
afterEach(() => h.end())

const reopen = async (): Promise<void> => {
  h.store.keepOnly(null)
  await h.store.open(h.project)
}
const record = { item: 'todo', toolkit: 'example', export: 'words', build: 1, options: {}, pieces: [], files: ['note.txt'], verdict: 'Made', madeAt: '2026-03-01T10:00:00.000Z', kept: false }
const savedOne = { id: 'S1', item: 'todo', toolkit: 'example', export: 'words', options: {}, pieces: 'all', keepUpToDate: false }
const write = (value: unknown): void => {
  mkdirSync(h.path('.molda'), { recursive: true })
  writeFileSync(h.path('.molda', 'exports.json'), typeof value === 'string' ? value : JSON.stringify(value))
}

test('what is saved is read again', async () => {
  await h.store.change(h.project.id, (records) => {
    records.saved.push({ ...savedOne, pieces: 'all' })
  })
  expect(JSON.parse(h.text('.molda', 'exports.json'))).toEqual({ format: 1, sets: [], saved: [savedOne] })
  await reopen()
  expect(h.store.read(h.project.id).saved).toEqual([savedOne])
})

describe('a file that cannot be read is moved aside, with a notice, and the project starts with none', () => {
  test.each([
    ['not JSON', 'nonsense'],
    ['a newer format', { format: 2, sets: [], saved: [] }],
    ['a set whose toolkit leads out', { format: 1, sets: [{ ...record, toolkit: '..' }], saved: [] }],
    ['a set whose item leads out', { format: 1, sets: [{ ...record, item: '../..' }], saved: [] }],
    ['a set whose export is a path', { format: 1, sets: [{ ...record, export: 'a/b' }], saved: [] }],
    ['a set that names a file outside', { format: 1, sets: [{ ...record, files: ['../x'] }], saved: [] }],
    ['a saved export with a file outside', { format: 1, sets: [], saved: [{ ...savedOne, last: { build: 1, pieces: [], files: [{ name: '../molda.json', sha256: 'a'.repeat(64), build: 1 }] } }] }],
    ['an orphan outside', { format: 1, sets: [], saved: [], orphans: [{ item: 'todo', name: '/etc/x', sha256: 'a'.repeat(64) }] }]
  ])('%s', async (_what, value) => {
    write(value)
    await reopen()
    expect(h.store.read(h.project.id)).toEqual({ sets: [], saved: [], orphans: [] })
    expect(readdirSync(h.path('.molda')).filter((name) => name.startsWith('exports.json.bad-'))).toHaveLength(1)
    expect(h.notices.join('\n')).toMatch(/exports\.json cannot be read/)
  })
})

test('a link in its place is not read through and not written over', async () => {
  const outside = join(h.root, 'outside.json')
  writeFileSync(outside, JSON.stringify({ format: 1, sets: [], saved: [savedOne] }))
  mkdirSync(h.path('.molda'), { recursive: true })
  rmSync(h.path('.molda', 'exports.json'), { force: true })
  symlinkSync(outside, h.path('.molda', 'exports.json'))
  await reopen()
  expect(h.store.read(h.project.id).saved).toEqual([])
})

test('a change that cannot be written is not held', async () => {
  mkdirSync(h.path('.molda', 'exports.json'), { recursive: true })
  await expect(h.store.change(h.project.id, (records) => void records.saved.push({ ...savedOne, pieces: 'all' }))).rejects.toThrow()
  expect(h.store.read(h.project.id).saved).toEqual([])
})

test('nothing is changed of a project that is not open', async () => {
  h.store.keepOnly(null)
  await expect(h.store.change(h.project.id, () => {})).rejects.toThrow('not open')
})
