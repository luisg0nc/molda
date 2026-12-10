// The history of sources, on real files in a temporary folder.

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ItemInfo, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { keepBytes, keepSources, readSource } from './history'
import { Builds } from './index'
import { MAX_HASHED_BYTES, MAX_SOURCE_BYTES, MOST_SOURCE_FILES, readSources } from './sources'

let temp: string
let project: ProjectInfo
let item: ItemInfo

const sha = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')
const put = async (path: string, data: string | Uint8Array): Promise<void> => {
  await mkdir(dirname(join(item.dir, path)), { recursive: true })
  await writeFile(join(item.dir, path), data)
}
const files = (): string => join(project.dir, '.molda', 'history', 'files')
const placeOf = (hash: string): string => join(files(), hash.slice(0, 2), hash)

/** The hashes the history holds, each at its own place. */
async function held(): Promise<string[]> {
  const paths = await readdir(files(), { recursive: true }).catch(() => [] as string[])
  const found = paths.filter((path) => path.includes('/'))
  for (const path of found) expect(path).toMatch(/^([0-9a-f]{2})\/\1[0-9a-f]{62}$/)
  return found.map((path) => path.slice(3)).sort()
}

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'molda-history-')))
  project = { id: 'p0', dir: join(temp, 'lamp'), name: 'lamp' }
  item = { id: 'todo', toolkit: 'kit', kind: 'note', dir: join(project.dir, 'todo') }
  await mkdir(item.dir, { recursive: true })
})
afterEach(() => rm(temp, { recursive: true, force: true }))

describe('keepSources', () => {
  test('stores each source by its hash, and one that is unchanged once over two builds', async () => {
    await put('note.md', 'one')
    await put('parts/two.md', 'two')
    expect(await keepSources(project, item, ['**/*.md'])).toEqual({
      sources: { 'note.md': sha('one'), 'parts/two.md': sha('two') },
      shared: {},
      skipped: []
    })
    expect(await readFile(placeOf(sha('one')), 'utf8')).toBe('one')
    const first = await stat(placeOf(sha('one')))

    await put('parts/two.md', 'changed')
    const second = await keepSources(project, item, ['**/*.md'])
    expect(second!.sources).toEqual({ 'note.md': sha('one'), 'parts/two.md': sha('changed') })
    expect(await held()).toEqual([sha('one'), sha('two'), sha('changed')].sort())
    // Not written again: it is the file the first build made.
    const after = await stat(placeOf(sha('one')))
    expect([after.ino, after.mtimeMs]).toEqual([first.ino, first.mtimeMs])
  })

  test('a shared file is stored by its hash like a source, with the same limit', async () => {
    await mkdir(join(project.dir, 'common'))
    await writeFile(join(project.dir, 'common', 'a.py'), 'shared')
    const over = new Uint8Array(MAX_SOURCE_BYTES + 1).fill(99)
    await writeFile(join(project.dir, 'common', 'big.py'), over)
    await put('note.md', 'one')
    const kept = await keepSources(project, item, ['*.md'], { root: project.dir, globs: ['common/*.py'], items: [item.dir] })
    expect(kept).toEqual({
      sources: { 'note.md': sha('one') },
      shared: { 'common/a.py': sha('shared'), 'common/big.py': sha(over) },
      skipped: [{ path: 'common/big.py', why: 'larger than 2 MiB, not kept', shared: true }]
    })
    expect(await held()).toEqual([sha('one'), sha('shared')].sort())
  })

  test('two files of one content are stored once', async () => {
    await put('a.md', 'same')
    await put('b.md', 'same')
    await keepSources(project, item, ['*.md'])
    expect(await held()).toEqual([sha('same')])
  })

  test('a file over 2 MiB is hashed and not stored, and says so; one of 2 MiB is kept', async () => {
    expect(MAX_SOURCE_BYTES).toBe(2 * 1024 * 1024)
    const most = new Uint8Array(MAX_SOURCE_BYTES).fill(97)
    await put('most.md', most)
    await put('over.md', new Uint8Array(MAX_SOURCE_BYTES + 1).fill(98))
    const kept = await keepSources(project, item, ['*.md'])
    const over = sha(new Uint8Array(MAX_SOURCE_BYTES + 1).fill(98))
    expect(kept).toEqual({ sources: { 'most.md': sha(most), 'over.md': over }, shared: {}, skipped: [{ path: 'over.md', why: 'larger than 2 MiB, not kept' }] })
    // The look at an item when its project opens reads the same, or it would build on every open.
    expect(await readSources(item.dir, ['*.md'])).toEqual(kept)
    expect(await held()).toEqual([sha(most)])
  })

  test('a file over 256 MiB is not read at all, and says so', async () => {
    expect(MAX_HASHED_BYTES).toBe(256 * 1024 * 1024)
    await put('huge.md', '')
    // As long as it says, with nothing written of it.
    await truncate(join(item.dir, 'huge.md'), MAX_HASHED_BYTES + 1)
    expect(await keepSources(project, item, ['*.md'])).toEqual({ sources: {}, shared: {}, skipped: [{ path: 'huge.md', why: 'larger than 256 MiB, not read' }] })
    expect(await held()).toEqual([])
  })

  test('a change to a file too large to keep builds when the project opens again', async () => {
    const large = new Uint8Array(MAX_SOURCE_BYTES + 1)
    await put('big.md', large)
    const built: number[] = []
    const kind: KindDef = {
      kind: 'note',
      name: 'Note',
      sources: ['*.md'],
      build: async (_item, { number }) => (built.push(number), { ok: true, verdict: 'made it' })
    }
    const builds = new Builds({
      items: { all: () => [item], builders: () => [{ item, kind }], withKinds: () => [{ item, kind }], whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
      toolkitName: () => 'Kit',
      watch: () => ({ set: () => {}, ready: async () => {}, close: async () => {} })
    })
    await builds.start(project)
    await vi.waitFor(() => expect(builds.latest('todo')).toHaveLength(1))
    await builds.stop()
    large[0] = 1
    await put('big.md', large)
    await builds.start(project)
    await vi.waitFor(() => expect(built).toEqual([1, 2]))
    await builds.stop()
  })

  test('files past the 2000th are left out, in one line that says how many', async () => {
    expect(MOST_SOURCE_FILES).toBe(2000)
    const name = (i: number): string => `n${String(i).padStart(4, '0')}.md`
    for (let i = 0; i < 2003; i++) await put(name(i), 'same')
    const kept = (await keepSources(project, item, ['*.md']))!
    expect(Object.keys(kept.sources)).toHaveLength(2000)
    expect(kept.sources[name(1999)]).toBe(sha('same'))
    expect(kept.skipped).toEqual([{ path: name(2000), why: 'more than 2000 source files: this one and 2 more are left out' }])
    expect(await readSources(item.dir, ['*.md'])).toEqual(kept)
  }, 60_000)

  test('one file past the 2000th is said by itself', async () => {
    for (let i = 0; i <= 2000; i++) await put(`n${String(i).padStart(4, '0')}.md`, 'same')
    expect((await readSources(item.dir, ['*.md']))!.skipped).toEqual([{ path: 'n2000.md', why: 'more than 2000 source files' }])
  }, 60_000)

  test('a link that leads out of the item folder is left out with why, and what it leads to is not stored', async () => {
    await writeFile(join(temp, 'secret.md'), 'secret')
    await symlink(join(temp, 'secret.md'), join(item.dir, 'out.md'))
    expect(await keepSources(project, item, ['*.md'])).toEqual({
      sources: {},
      shared: {},
      skipped: [{ path: 'out.md', why: 'a link that leads out of the item folder' }]
    })
    expect(await held()).toEqual([])
  })

  test.skipIf(process.getuid?.() === 0)('a file that cannot be read is left out with why', async () => {
    await put('locked.md', 'x')
    await chmod(join(item.dir, 'locked.md'), 0)
    expect(await keepSources(project, item, ['*.md'])).toEqual({
      sources: {},
      shared: {},
      skipped: [{ path: 'locked.md', why: 'cannot be read' }]
    })
  })

  test('a file inside .molda/ never matches', async () => {
    await put('.molda/history/files/ab/old.md', 'old')
    await put('parts/.molda/other.md', 'other')
    await put('note.md', 'one')
    expect(await keepSources(project, item, ['**/*', '.molda/**', '**/.molda/**'])).toEqual({
      sources: { 'note.md': sha('one') },
      shared: {},
      skipped: []
    })
    expect(await held()).toEqual([sha('one')])
  })

  test('a folder that is gone is none, and nothing is made for it', async () => {
    expect(await keepSources(project, { ...item, dir: join(project.dir, 'nothing') }, ['*'])).toBeNull()
    expect(existsSync(join(project.dir, '.molda'))).toBe(false)
  })

  test('with a link in the place of the history, nothing is written through it; the hashes stand, with why', async () => {
    await mkdir(join(temp, 'elsewhere'))
    await mkdir(join(project.dir, '.molda'))
    await symlink(join(temp, 'elsewhere'), join(project.dir, '.molda', 'history'))
    await put('note.md', 'one')
    // The hash is of what the build is made of, so it is recorded though no copy of the file is.
    expect(await keepSources(project, item, ['*.md'])).toEqual({
      sources: { 'note.md': sha('one') },
      shared: {},
      skipped: [{ path: 'note.md', why: 'could not be kept in the history' }]
    })
    expect(await readdir(join(temp, 'elsewhere'))).toEqual([])
  })
})

describe('keepBytes', () => {
  test('keeps the bytes under their hash, once, and answers the hash', async () => {
    expect(await keepBytes(project, Buffer.from('kept'))).toBe(sha('kept'))
    expect(await readFile(placeOf(sha('kept')), 'utf8')).toBe('kept')
    expect(await keepBytes(project, Buffer.from('kept'))).toBe(sha('kept'))
    expect(await held()).toEqual([sha('kept')])
  })

  test('rejects where the history cannot hold them', async () => {
    await mkdir(join(project.dir, '.molda'), { recursive: true })
    await writeFile(join(project.dir, '.molda', 'history'), 'a file')
    await expect(keepBytes(project, Buffer.from('kept'))).rejects.toThrow()
  })
})

describe('readSource', () => {
  beforeEach(async () => {
    await put('note.md', 'one')
    await keepSources(project, item, ['*.md'])
  })

  test('is the bytes kept under the hash', async () => {
    expect(Buffer.from((await readSource(project, sha('one')))!).toString()).toBe('one')
  })

  test('is null for a hash that is not kept, and for what is no hash', async () => {
    for (const hash of [sha('two'), '', 'ab', '../../../todo/note.md', sha('one').toUpperCase()]) {
      expect(await readSource(project, hash)).toBeNull()
    }
  })

  test('is null for a file whose bytes are no longer those of its name', async () => {
    await writeFile(placeOf(sha('one')), 'changed')
    expect(await readSource(project, sha('one'))).toBeNull()
  })

  test('follows no link, to a file or to a folder', async () => {
    await writeFile(join(temp, 'same.md'), 'one')
    await rm(placeOf(sha('one')))
    await symlink(join(temp, 'same.md'), placeOf(sha('one')))
    expect(await readSource(project, sha('one'))).toBeNull()

    await rm(join(project.dir, '.molda', 'history'), { recursive: true })
    await mkdir(join(temp, 'elsewhere', 'files', sha('one').slice(0, 2)), { recursive: true })
    await writeFile(join(temp, 'elsewhere', 'files', sha('one').slice(0, 2), sha('one')), 'one')
    await symlink(join(temp, 'elsewhere'), join(project.dir, '.molda', 'history'))
    expect(await readSource(project, sha('one'))).toBeNull()
  })
})

describe('a build', () => {
  const made: Builds[] = []
  afterEach(async () => {
    for (const builds of made.splice(0)) {
      await builds.stop()
    }
  })

  /** The builds of the project with one item, whose `build` says what the history held when it was called. */
  const open = async (heldAtBuild: string[][]): Promise<Builds> => {
    const kind: KindDef = {
      kind: 'note',
      name: 'Note',
      sources: ['*.md'],
      build: async () => {
        heldAtBuild.push(await held())
        return { ok: true, verdict: 'made it' }
      }
    }
    const builds = new Builds({
      items: { all: () => [item], builders: () => [{ item, kind }], withKinds: () => [{ item, kind }], whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
      toolkitName: () => 'Kit',
      watch: () => ({ set: () => {}, ready: async () => {}, close: async () => {} })
    })
    made.push(builds)
    await builds.start(project)
    return builds
  }

  test('has its sources kept before it runs, and its record carries their hashes', async () => {
    await put('note.md', 'one')
    const heldAtBuild: string[][] = []
    const builds = await open(heldAtBuild)
    await vi.waitFor(() => expect(builds.latest('todo')).toHaveLength(1))
    expect(heldAtBuild).toEqual([[sha('one')]])
    expect(builds.latest('todo')[0].sources).toEqual({ 'note.md': sha('one') })
  })

  test('that is not needed when the project opens stores nothing', async () => {
    await put('note.md', 'one')
    const first = await open([])
    await vi.waitFor(() => expect(first.latest('todo')).toHaveLength(1))
    await first.stop()
    await rm(join(project.dir, '.molda', 'history'), { recursive: true })

    const heldAtBuild: string[][] = []
    await open(heldAtBuild)
    expect(heldAtBuild).toEqual([])
    expect(existsSync(join(project.dir, '.molda', 'history'))).toBe(false)
  })
})
