import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ShelfKindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { KnownProject, ProjectInfo } from '../../shared/project'
import { type ShelfDeps, ShelfStore } from './store'

let root: string
let shelf: string
let kinds: Map<string, ShelfKindDef>
let store: ShelfStore

const snippet: ShelfKindDef = {
  kind: 'snippet',
  name: 'Snippet',
  into: ['note'],
  read: async () => ({ name: 'A snippet', line: 'one', problems: [] }),
  place: (entry) => `box/shelf/${entry.id}`
}

/** A project of the person's: its `molda.json` with these items, each a folder. */
function projectAt(name: string, items: Array<[id: string, kind?: string]>): KnownProject {
  const dir = join(root, name)
  for (const [id] of items) mkdirSync(join(dir, id), { recursive: true })
  mkdirSync(dir, { recursive: true })
  const listed = items.map(([id, kind = 'note']) => ({ id, toolkit: 'example', kind, folder: id }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name, toolkits: [], items: listed }))
  return { dir, name, openedAt: '2026-03-01T10:00:00.000Z', missing: false, archived: false }
}

/** A copy's marker, as `shelf_use` leaves it, at the place of `entry` in the item. */
function marker(project: KnownProject, item: string, entry: string, version: number, names = entry): string {
  const place = join(project.dir, item, 'box', 'shelf', names)
  mkdirSync(place, { recursive: true })
  writeFileSync(join(place, '.shelf.json'), JSON.stringify({ entry, version, copiedAt: '2026-03-01T10:00:00.000Z' }))
  return place
}

/** Every path under `dir`, to see that nothing was written. */
const everything = (dir: string): string[] => readdirSync(dir, { recursive: true }).map(String).sort()

async function putTwice(): Promise<void> {
  const from: ProjectInfo = { id: 'p000000000000', dir: join(root, 'source'), name: 'source' }
  mkdirSync(join(from.dir, 'a', 'mine'), { recursive: true })
  writeFileSync(join(from.dir, 'a', 'mine', 'snippet.md'), 'x')
  const spec = { item: 'a', folder: 'mine', id: 'hello', name: 'A greeting' }
  await store.put(from, spec)
  await store.put(from, { ...spec, replaces: 1 })
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda uses-')))
  shelf = join(root, 'shelf')
  kinds = new Map([['snippet', snippet]])
  const deps: ShelfDeps = {
    dir: () => shelf,
    items: {
      all: () => [],
      find: async (project, id) => ({ item: { id, toolkit: 'example', kind: 'note', dir: join(project.dir, id) }, kind: { kind: 'note', name: 'Note' } }),
      list: async () => []
    },
    kinds: (toolkit) => (toolkit === 'example' ? kinds : new Map()),
    toolkitName: () => 'Example',
    pickFolder: async () => null,
    keepFolder: () => {}
  }
  store = new ShelfStore(deps)
  await putTwice()
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('where the entries of the shelf are used', () => {
  test('names each known project and item that holds a copy, with the version it holds', async () => {
    const lamp = projectAt('lamp', [['box'], ['lid']])
    const desk = projectAt('desk', [['tray']])
    marker(lamp, 'box', 'hello', 2)
    marker(desk, 'tray', 'hello', 1)
    expect(await store.uses([lamp, desk])).toEqual({
      hello: [
        { dir: lamp.dir, project: 'lamp', item: 'box', version: 2 },
        { dir: desk.dir, project: 'desk', item: 'tray', version: 1 }
      ]
    })
  })

  test('finds the copy that using an entry makes', async () => {
    const lamp = projectAt('lamp', [['box']])
    await store.use({ id: 'p111111111111', dir: lamp.dir, name: 'lamp' }, { entry: 'hello', item: 'box' })
    expect((await store.uses([lamp])).hello).toEqual([{ dir: lamp.dir, project: 'lamp', item: 'box', version: 2 }])
  })

  test('says an entry that is nowhere is used nowhere, and writes nothing', async () => {
    const lamp = projectAt('lamp', [['box']])
    const before = [everything(lamp.dir), everything(shelf)]
    expect(await store.uses([lamp])).toEqual({ hello: [] })
    expect([everything(lamp.dir), everything(shelf)]).toEqual(before)
  })

  test('leaves out a folder that is missing, and one with no molda.json', async () => {
    const lamp = projectAt('lamp', [['box']])
    marker(lamp, 'box', 'hello', 2)
    const gone = { ...lamp, dir: join(root, 'gone'), missing: true }
    const bare = projectAt('bare', [['box']])
    marker(bare, 'box', 'hello', 2)
    rmSync(join(bare.dir, 'molda.json'))
    expect((await store.uses([gone, bare, { ...lamp, missing: true }])).hello).toEqual([])
  })

  test('passes over a copy of another entry, a marker it cannot read and an item of a kind the entry does not go into', async () => {
    const lamp = projectAt('lamp', [['box'], ['lid'], ['model', 'part']])
    marker(lamp, 'box', 'other', 1, 'hello')
    writeFileSync(join(marker(lamp, 'lid', 'hello', 1), '.shelf.json'), 'not json')
    marker(lamp, 'model', 'hello', 2)
    expect((await store.uses([lamp])).hello).toEqual([])
  })

  test.each([
    ['the project', 'lamp'],
    ["the item's folder", 'lamp/box'],
    ['a folder on the way', 'lamp/box/box'],
    ['the copy', 'lamp/box/box/shelf/hello'],
    ['the marker', 'lamp/box/box/shelf/hello/.shelf.json'],
    ['molda.json', 'lamp/molda.json']
  ])('follows no link: %s', async (_what, path) => {
    const lamp = projectAt('lamp', [['box']])
    marker(lamp, 'box', 'hello', 2)
    const elsewhere = join(root, 'elsewhere')
    renameSync(join(root, path), elsewhere)
    symlinkSync(elsewhere, join(root, path))
    expect((await store.uses([lamp])).hello).toEqual([])
  })

  test('does not wait on a pipe in a marker’s place', async () => {
    const lamp = projectAt('lamp', [['box'], ['lid']])
    const path = join(marker(lamp, 'box', 'hello', 2), '.shelf.json')
    rmSync(path)
    execFileSync('mkfifo', [path])
    marker(lamp, 'lid', 'hello', 2)
    expect((await store.uses([lamp])).hello.map((one) => one.item)).toEqual(['lid'])
    expect(readFileSync(join(lamp.dir, 'molda.json'), 'utf8')).toContain('lid')
  })

  test('says nothing of an entry whose kind is not here to say where its copies go', async () => {
    const lamp = projectAt('lamp', [['box']])
    marker(lamp, 'box', 'hello', 2)
    kinds = new Map()
    expect(await store.uses([lamp])).toEqual({})
  })
})
