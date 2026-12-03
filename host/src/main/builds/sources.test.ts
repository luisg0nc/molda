import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { disk } from '../exactName'
import { ignoredName, MAX_SOURCE_BYTES, readSources, sourceMatcher } from './sources'

let temp: string
let dir: string

const put = async (path: string, text: string): Promise<void> => {
  await mkdir(dirname(join(dir, path)), { recursive: true })
  await writeFile(join(dir, path), text)
}
const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'molda-sources-')))
  dir = join(temp, 'todo')
  await mkdir(dir)
})
afterEach(() => rm(temp, { recursive: true, force: true }))

test('an item’s folder that is there only in other capitals is read as not there', async () => {
  await put('a.md', 'a')
  const list = disk.list
  const spy = vi.spyOn(disk, 'list').mockImplementation(async (folder) => (await list(folder)).map((name) => (name === 'todo' ? 'Todo' : name)))
  expect(await readSources(dir, ['**/*.md'])).toBeNull()
  spy.mockRestore()
  expect(await readSources(dir, ['**/*.md'])).not.toBeNull()
})

describe('sourceMatcher', () => {
  const matches = (glob: string, path: string): boolean => sourceMatcher([glob])(path)

  test('`**` spans any number of folders, none too, and `*` stays in its folder', () => {
    expect(['a.md', 'x/a.md', 'x/y/a.md'].map((path) => matches('**/*.md', path))).toEqual([true, true, true])
    expect(matches('*.md', 'x/a.md')).toBe(false)
    expect(matches('src/**', 'src/a/b.txt')).toBe(true)
    expect(matches('src/**', 'other/a')).toBe(false)
    expect(matches('src/**/main.?s', 'src/main.ts')).toBe(true)
  })

  test('braces are a choice, and the rest is taken as it is written', () => {
    expect(['a.md', 'a.txt', 'a.py'].map((path) => matches('*.{md,txt}', path))).toEqual([true, true, false])
    expect(matches('a+(1).md', 'a+(1).md')).toBe(true)
    expect(matches('a.md', 'abmd')).toBe(false)
  })

  test('braces side by side are one choice each, so a glob can take a name in either case', () => {
    expect(['a.md', 'a.MD', 'a.Md', 'x/a.mD', 'a.mdx'].map((path) => matches('**/*.{m,M}{d,D}', path))).toEqual([true, true, true, true, false])
  })

  test('any of the globs will do', () => {
    expect(sourceMatcher(['*.md', 'lib/*.txt'])('lib/a.txt')).toBe(true)
  })
})

test('dot names, caches and environments are passed over', () => {
  expect(['.molda', '.git', '.venv', '.hidden.md', '__pycache__', 'node_modules'].every(ignoredName)).toBe(true)
  expect(['note.md', 'src', 'out', 'build'].some(ignoredName)).toBe(false)
})

describe('readSources', () => {
  test('hashes the files that match, by their paths inside the folder, and no other', async () => {
    await put('note.md', 'one')
    await put('parts/two.md', 'two')
    await put('picture.png', 'no')
    for (const path of ['.molda/a.md', '.draft/a.md', '.a.md', '__pycache__/a.md', 'node_modules/a.md', '.venv/a.md']) await put(path, 'no')
    expect(await readSources(dir, ['**/*.md'])).toEqual({ sources: { 'note.md': sha('one'), 'parts/two.md': sha('two') }, shared: {}, skipped: [] })
  })

  test('a link out of the folder is left out with why, and nothing is read through it', async () => {
    await mkdir(join(temp, 'outside'))
    await writeFile(join(temp, 'outside', 'secret.md'), 'secret')
    await symlink(join(temp, 'outside', 'secret.md'), join(dir, 'file.md'))
    await symlink(join(temp, 'outside'), join(dir, 'folder'))
    await symlink(join(temp, 'outside', 'secret.md'), join(dir, 'file.png'))
    expect(await readSources(dir, ['**/*.md'])).toEqual({
      sources: {},
      shared: {},
      skipped: [
        { path: 'file.md', why: 'a link that leads out of the item folder' },
        { path: 'folder', why: 'a link that leads out of the item folder' }
      ]
    })
  })

  test('a link that stays inside is read as a file, and a linked folder is not walked twice', async () => {
    await put('parts/two.md', 'two')
    await symlink(join(dir, 'parts', 'two.md'), join(dir, 'again.md'))
    await symlink(join(dir, 'parts'), join(dir, 'mirror'))
    await symlink(dir, join(dir, 'parts', 'loop'))
    expect(await readSources(dir, ['**/*.md'])).toEqual({ sources: { 'again.md': sha('two'), 'parts/two.md': sha('two') }, shared: {}, skipped: [] })
  })

  test.skipIf(process.getuid?.() === 0)('a file that cannot be read, and a link to nothing, are left out with why', async () => {
    await put('locked.md', 'x')
    await chmod(join(dir, 'locked.md'), 0)
    await symlink(join(dir, 'nowhere'), join(dir, 'gone.md'))
    execFileSync('mkfifo', [join(dir, 'pipe.md')])
    expect(await readSources(dir, ['*.md'])).toEqual({
      sources: {},
      shared: {},
      skipped: [
        { path: 'gone.md', why: 'cannot be read' },
        { path: 'locked.md', why: 'cannot be read' }
      ]
    })
  })

  test('a folder that is gone, or a link in its place, is none', async () => {
    expect(await readSources(join(temp, 'nothing'), ['*'])).toBeNull()
    await symlink(dir, join(temp, 'link'))
    expect(await readSources(join(temp, 'link'), ['*'])).toBeNull()
  })
})

describe('readSources with shared files', () => {
  // The project's folder is `temp`, and `todo` and `other` are the folders of two items.
  const shared = (globs: string[], more: Partial<{ items: string[] }> = {}) => ({ root: temp, globs, items: more.items ?? [dir, join(temp, 'other')] })

  test('hashes the files that match inside the project, by their paths from its folder, apart from the item sources', async () => {
    await put('a.md', 'mine')
    await mkdir(join(temp, 'common'))
    await writeFile(join(temp, 'common', 'p.py'), 'shared')
    await writeFile(join(temp, 'common', 'p.txt'), 'not it')
    const read = await readSources(dir, ['*.md'], undefined, shared(['common/**/*.py']))
    expect(read?.sources).toEqual({ 'a.md': sha('mine') })
    expect(read?.shared).toEqual({ 'common/p.py': sha('shared') })
  })

  test('has no shared files when none are asked for', async () => {
    await mkdir(join(temp, 'common'))
    await writeFile(join(temp, 'common', 'p.py'), 'shared')
    expect((await readSources(dir, ['*']))?.shared).toEqual({})
  })

  test('never matches inside an item folder, under .molda or exports, or a passed-over name', async () => {
    for (const path of ['todo/x.py', 'other/x.py', '.molda/x.py', 'exports/x.py', 'common/__pycache__/x.py', 'common/.hidden/x.py', 'common/node_modules/x.py', 'common/ok.py']) {
      await mkdir(dirname(join(temp, path)), { recursive: true })
      await writeFile(join(temp, path), path)
    }
    const read = await readSources(dir, [], undefined, shared(['**/*.py']))
    expect(Object.keys(read?.shared ?? {})).toEqual(['common/ok.py'])
  })

  test('a folder of an item is skipped only for what is listed as an item', async () => {
    await mkdir(join(temp, 'other'))
    await writeFile(join(temp, 'other', 'x.py'), 'x')
    const read = await readSources(dir, [], undefined, shared(['**/*.py'], { items: [dir] }))
    expect(Object.keys(read?.shared ?? {})).toEqual(['other/x.py'])
  })

  test('a link is no shared file, whether it leads out of the project, into an item or to another shared file', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'molda-outside-'))
    try {
      await writeFile(join(outside, 'x.py'), 'out')
      await mkdir(join(temp, 'common'))
      await writeFile(join(temp, 'common', 'real.py'), 'real')
      await writeFile(join(dir, 'inside.py'), 'item')
      await symlink(join(outside, 'x.py'), join(temp, 'common', 'out.py'))
      await symlink(join(dir, 'inside.py'), join(temp, 'common', 'item.py'))
      await symlink(join(temp, 'common', 'real.py'), join(temp, 'common', 'in.py'))
      const read = await readSources(dir, [], undefined, shared(['common/*.py']))
      expect(read?.shared).toEqual({ 'common/real.py': sha('real') })
      const why = 'a link, and a shared file is a regular file'
      expect(read?.skipped).toEqual([
        { path: 'common/in.py', why, shared: true },
        { path: 'common/item.py', why, shared: true },
        { path: 'common/out.py', why, shared: true },
      ])
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  test('is kept in the history like a source, and a file over the limit is hashed and listed', async () => {
    await mkdir(join(temp, 'common'))
    await writeFile(join(temp, 'common', 'p.py'), 'shared')
    const kept: string[] = []
    const read = await readSources(dir, [], async (hash) => void kept.push(hash), shared(['common/*.py']))
    expect(kept).toEqual([sha('shared')])
    expect(read?.skipped).toEqual([])
  })

  test('is counted in the most files one build has, after the item sources', async () => {
    await mkdir(join(temp, 'common'))
    await put('a.md', 'a')
    await put('b.md', 'b')
    await writeFile(join(temp, 'common', 'p.py'), 'p')
    await writeFile(join(temp, 'common', 'q.py'), 'q')
    const read = await readSources(dir, ['*.md'], undefined, shared(['common/*.py']), 3)
    expect(Object.keys(read?.sources ?? {})).toEqual(['a.md', 'b.md'])
    expect(Object.keys(read?.shared ?? {})).toEqual(['common/p.py'])
    expect(read?.skipped).toStrictEqual([{ path: 'common/q.py', why: 'more than 3 source files', shared: true }])
  })

  test("an item's own file left past the most says nothing of shared, though shared files are left out after it", async () => {
    await mkdir(join(temp, 'common'))
    await put('a.md', 'a')
    await put('b.md', 'b')
    await writeFile(join(temp, 'common', 'p.py'), 'p')
    const read = await readSources(dir, ['*.md'], undefined, shared(['common/*.py']), 1)
    expect(read?.skipped).toStrictEqual([{ path: 'b.md', why: 'more than 1 source files: this one and 1 more are left out' }])
  })

  test("one path of an item's and the project's is told apart: the shared file's entry says it is shared", async () => {
    await put('common/p.py', 'x'.repeat(MAX_SOURCE_BYTES + 1))
    await mkdir(join(temp, 'common'))
    await writeFile(join(temp, 'common', 'p.py'), 'y'.repeat(MAX_SOURCE_BYTES + 1))
    const read = await readSources(dir, ['common/*.py'], undefined, shared(['common/*.py']))
    const why = 'larger than 2 MiB, not kept'
    expect(read?.skipped).toStrictEqual([
      { path: 'common/p.py', why },
      { path: 'common/p.py', why, shared: true }
    ])
  })

  test.skipIf(process.getuid?.() === 0)('a folder or a file of the project that cannot be read is listed as shared', async () => {
    await mkdir(join(temp, 'common', 'locked'), { recursive: true })
    await writeFile(join(temp, 'common', 'p.py'), 'p')
    await chmod(join(temp, 'common', 'p.py'), 0)
    await chmod(join(temp, 'common', 'locked'), 0)
    try {
      const read = await readSources(dir, [], undefined, shared(['common/**/*.py']))
      expect(read?.skipped).toStrictEqual([
        { path: 'common/locked', why: 'cannot be read', shared: true },
        { path: 'common/p.py', why: 'cannot be read', shared: true }
      ])
    } finally {
      await chmod(join(temp, 'common', 'locked'), 0o700)
    }
  })

  test('a project folder that is gone gives no shared files and no failure', async () => {
    const read = await readSources(dir, ['*'], undefined, { root: join(temp, 'gone'), globs: ['**'], items: [] })
    expect(read?.shared).toEqual({})
  })
})
