// `writeItemFiles`: Go back's write into an item's folder, all of it or none. A rename or a link is made to fail where a
// test says, as a file system does.

import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { ItemInfo } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'

/** Which rename fails, by the end of where it goes to; and whether hard links are refused, as some file systems do. */
const fails = vi.hoisted(() => ({
  renameTo: null as string | null,
  links: false,
  beforeLink: null as ((to: string) => void) | null,
  /** Every copy to a path that ends so fails, as on a full disk. */
  copyTo: null as string | null
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: (async (from: string, to: string) => {
      // The failure is of a new file on its way into place, or of one on its way out, never of one being put back.
      if (fails.renameTo !== null && (String(to).endsWith(fails.renameTo) || String(from).endsWith(fails.renameTo))) {
        fails.renameTo = null
        throw new Error('no space left')
      }
      return actual.rename(from, to)
    }) as typeof actual.rename,
    link: (async (from: string, to: string) => {
      // What happens in the moment before a link, such as an editor's save.
      fails.beforeLink?.(String(to))
      if (fails.links) throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
      return actual.link(from, to)
    }) as typeof actual.link,
    copyFile: (async (from: string, to: string, mode?: number) => {
      // A failed copy leaves nothing where it was going, as libuv removes what it began.
      if (fails.copyTo !== null && String(to).endsWith(fails.copyTo)) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
      return actual.copyFile(from, to, mode)
    }) as typeof actual.copyFile
  }
})

import { ChangedMeanwhile, writeItemFiles } from './own'

let temp: string
let project: ProjectInfo
let item: ItemInfo
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

const put = (path: string, text: string): void => {
  mkdirSync(join(item.dir, path, '..'), { recursive: true })
  writeFileSync(join(item.dir, path), text)
}
/** Every file and folder in the item's folder, with what each file holds. */
const tree = (dir = item.dir): Record<string, string> =>
  Object.fromEntries(
    (readdirSync(dir, { recursive: true }) as string[])
      .sort()
      .map((name) => [name, lstatSync(join(dir, name)).isFile() ? readFileSync(join(dir, name), 'utf8') : '(folder)'])
  )

beforeEach(() => {
  fails.renameTo = null
  fails.links = false
  fails.beforeLink = null
  fails.copyTo = null
  temp = mkdtempSync(join(realpathSync(tmpdir()), 'molda-items-write-'))
  project = { id: 'p0123456789ab', dir: join(temp, 'lid'), name: 'lid' }
  item = { id: 'box', toolkit: 'example', kind: 'note', dir: join(project.dir, 'box') }
  mkdirSync(item.dir, { recursive: true })
  put('a.md', 'a now')
  put('b.md', 'b now')
  put('gone.md', 'gone now')
  put('notes.txt', 'mine')
})
afterEach(() => rmSync(temp, { recursive: true, force: true }))

describe('writeItemFiles', () => {
  it('writes the files, makes the folders they need, removes the others and leaves nothing of its own', async () => {
    await writeItemFiles(project, item, { 'a.md': bytes('a then'), 'lib/deep/c.md': bytes('c then') }, ['gone.md'])
    expect(tree()).toEqual({ 'a.md': 'a then', 'b.md': 'b now', lib: '(folder)', 'lib/deep': '(folder)', 'lib/deep/c.md': 'c then', 'notes.txt': 'mine' })
  })

  it('keeps the mode of a file it writes over', async () => {
    chmodSync(join(item.dir, 'a.md'), 0o755)
    await writeItemFiles(project, item, { 'a.md': bytes('a then') }, [])
    expect(statSync(join(item.dir, 'a.md')).mode & 0o777).toBe(0o755)
  })

  for (const [what, fail] of [
    ['the second file does not take its place', 'b.md'],
    ['a removal fails, after every write', 'gone.md']
  ] as const) {
    for (const links of [false, true]) {
      it(`puts every file back as it was when ${what}${links ? ', with no hard links' : ''}`, async () => {
        const before = tree()
        fails.links = links
        fails.renameTo = fail
        await expect(writeItemFiles(project, item, { 'a.md': bytes('a then'), 'lib/new.md': bytes('new'), 'b.md': bytes('b then') }, ['gone.md'])).rejects.toThrow('no space left')
        expect(tree()).toEqual(before)
      })
    }
  }

  it('writes nothing when a file cannot be staged', async () => {
    const before = tree()
    // The name is too long once it has the temporary one's tail.
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then'), [`${'x'.repeat(250)}.md`]: bytes('x') }, ['gone.md'])).rejects.toThrow()
    expect(tree()).toEqual(before)
  })

  it('follows no link: to a folder, to a file, or in the place of the item folder', async () => {
    const outside = join(temp, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'far.md'), 'far')
    symlinkSync(outside, join(item.dir, 'lib'))
    symlinkSync(join(outside, 'far.md'), join(item.dir, 'far.md'))
    const before = tree()
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then'), 'lib/c.md': bytes('c') }, [])).rejects.toThrow('lib is a link')
    await expect(writeItemFiles(project, item, { 'far.md': bytes('near') }, [])).rejects.toThrow('far.md is a link')
    await expect(writeItemFiles(project, item, {}, ['lib/far.md'])).rejects.toThrow('lib is a link')
    await expect(writeItemFiles(project, item, {}, ['far.md'])).rejects.toThrow('far.md is a link')
    expect(tree()).toEqual(before)
    expect(readFileSync(join(outside, 'far.md'), 'utf8')).toBe('far')
    expect(readdirSync(outside)).toEqual(['far.md'])

    rmSync(item.dir, { recursive: true })
    symlinkSync(outside, item.dir)
    await expect(writeItemFiles(project, item, { 'far.md': bytes('near') }, [])).rejects.toThrow('is not a folder')
    expect(readFileSync(join(outside, 'far.md'), 'utf8')).toBe('far')
  })

  it('writes nowhere but inside the item folder, and into nothing hidden', async () => {
    for (const path of ['../molda.json', '/etc/hosts', 'a/../../up.md', '', 'lib//c.md', './a.md', '.git/hooks/pre-commit', 'lib/.hidden']) {
      await expect(writeItemFiles(project, item, { [path]: bytes('x') }, []), path).rejects.toThrow('is not the path of a file in box')
      await expect(writeItemFiles(project, item, {}, [path]), path).rejects.toThrow('is not the path of a file in box')
    }
    await expect(writeItemFiles(project, { ...item, dir: temp }, { 'a.md': bytes('x') }, [])).rejects.toThrow('is not the folder of box')
    expect(existsSync(join(project.dir, 'molda.json'))).toBe(false)
    expect(relative(project.dir, item.dir)).toBe('box')
  })

  it('takes away what a write that never finished left, wherever in the item it stands', async () => {
    // As a crash leaves them: a file on its way in, and the second name of an old one.
    put('.a.md.molda-back-0a1b2c', 'a half writ')
    put('lib/deep/.c.md.molda-back-ffffff', 'c before')
    await writeItemFiles(project, item, {}, [])
    expect(tree()).toEqual({ 'a.md': 'a now', 'b.md': 'b now', 'gone.md': 'gone now', lib: '(folder)', 'lib/deep': '(folder)', 'notes.txt': 'mine' })
  })

  it('takes away nothing else: no other name, no folder, nothing through a link, nothing in a hidden folder', async () => {
    const outside = join(temp, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, '.far.md.molda-back-0a1b2c'), 'far')
    symlinkSync(outside, join(item.dir, 'linked'))
    symlinkSync(join(outside, '.far.md.molda-back-0a1b2c'), join(item.dir, '.link.md.molda-back-0a1b2c'))
    for (const path of [
      '.env',
      'a.md.molda-back-0a1b2c',
      '.a.md.molda-back-0a1b2',
      '.a.md.molda-back-0a1b2c7',
      '.a.md.molda-back-0A1B2C',
      '.a.md.molda-back-zzzzzz',
      '..molda-back-0a1b2c',
      '.git/.a.md.molda-back-0a1b2c',
      'node_modules/pkg/.a.md.molda-back-0a1b2c',
      '.folder.molda-back-0a1b2c/kept.md'
    ]) put(path, 'mine')
    const before = readdirSync(item.dir, { recursive: true }).sort()
    await writeItemFiles(project, item, {}, [])
    expect(readdirSync(item.dir, { recursive: true }).sort()).toEqual(before)
    expect(readdirSync(outside)).toEqual(['.far.md.molda-back-0a1b2c'])
  })

  it('does not make an item folder that is gone', async () => {
    rmSync(item.dir, { recursive: true })
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a') }, [])).rejects.toThrow('is not a folder')
    expect(existsSync(item.dir)).toBe(false)
  })
})

describe('writeItemFiles held to the bytes a file has as it is replaced', () => {
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
  const ours = (): string[] => (readdirSync(item.dir, { recursive: true }) as string[]).filter((name) => name.includes('molda-back'))

  it('writes the file whole when it still has them, and leaves nothing of its own', async () => {
    await writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': sha('a now') })
    expect(tree()).toMatchObject({ 'a.md': 'a then', 'b.md': 'b now' })
    expect(ours()).toEqual([])
  })

  it('refuses, writing nothing, when it has others or is not there', async () => {
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': sha('a before') })).rejects.toThrow(ChangedMeanwhile)
    await expect(writeItemFiles(project, item, { 'new.md': bytes('n') }, [], { 'new.md': sha('') })).rejects.toThrow(ChangedMeanwhile)
    expect(tree()).toEqual({ 'a.md': 'a now', 'b.md': 'b now', 'gone.md': 'gone now', 'notes.txt': 'mine' })
  })

  it('a save that lands after the file was judged stays where it landed, and nothing is written', async () => {
    // Between the file's going aside and the new one's link: the new one would write over it, and is refused.
    fails.beforeLink = (to) => {
      if (to.endsWith('/a.md')) writeFileSync(join(item.dir, 'a.md'), 'a saved')
      fails.beforeLink = null
    }
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': sha('a now') })).rejects.toThrow(
      'a.md changed while it was being written: nothing is written. These could not be put back'
    )
    expect(readFileSync(join(item.dir, 'a.md'), 'utf8')).toBe('a saved')
    // What stood there before the save is kept beside it, and named, rather than lost.
    expect(ours().map((name) => readFileSync(join(item.dir, name), 'utf8'))).toEqual(['a now'])
  })

  it('a save that landed just before the file went aside is put back, and nothing is written', async () => {
    // Saved after the caller looked and before the write: what goes aside is the save, which is judged and put back.
    const looked = sha('a now')
    writeFileSync(join(item.dir, 'a.md'), 'a saved')
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': looked })).rejects.toThrow(ChangedMeanwhile)
    expect(readFileSync(join(item.dir, 'a.md'), 'utf8')).toBe('a saved')
    expect(ours()).toEqual([])
  })

  it('on a full file system with no hard links, where the new file cannot be copied into place, renames the file back', async () => {
    fails.links = true
    fails.copyTo = '/a.md'
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': sha('a now') })).rejects.toThrow('no space left on device')
    expect(tree()).toEqual({ 'a.md': 'a now', 'b.md': 'b now', 'gone.md': 'gone now', 'notes.txt': 'mine' })
    expect(ours()).toEqual([])
  })

  it('puts the file back where a later file of the same write fails, and on a file system with no hard links', async () => {
    fails.links = true
    fails.renameTo = '/b.md'
    await expect(writeItemFiles(project, item, { 'a.md': bytes('a then'), 'b.md': bytes('b then') }, [], { 'a.md': sha('a now') })).rejects.toThrow('no space left')
    expect(tree()).toEqual({ 'a.md': 'a now', 'b.md': 'b now', 'gone.md': 'gone now', 'notes.txt': 'mine' })
    fails.links = true
    await writeItemFiles(project, item, { 'a.md': bytes('a then') }, [], { 'a.md': sha('a now') })
    expect(readFileSync(join(item.dir, 'a.md'), 'utf8')).toBe('a then')
    expect(ours()).toEqual([])
  })
})
