import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MAX_SHELF_ENTRY_BYTES } from '../../shared/shelf'
import { fingerprint, removeWhole, stage, walkDown } from './copy'

let root: string
let from: string
let into: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-copy-')))
  from = join(root, 'from')
  into = join(root, 'into')
  mkdirSync(join(from, 'deep'), { recursive: true })
  mkdirSync(into)
  writeFileSync(join(from, 'a.txt'), 'a')
  writeFileSync(join(from, 'deep', 'b.txt'), 'b')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const tree = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()

describe('a copy of a whole folder', () => {
  test('is made beside its place under a hidden name, and is there only once it is committed', async () => {
    const staged = await stage(from, into)
    expect(readdirSync(into)).toEqual([expect.stringMatching(/^\.adding-/)])
    await staged.write('extra.json', '{}')
    await staged.commit(join(into, 'made'))
    await staged.drop()
    expect(readdirSync(into)).toEqual(['made'])
    expect(tree(join(into, 'made'))).toEqual(['a.txt', 'deep', 'deep/b.txt', 'extra.json'])
    expect(readFileSync(join(into, 'made', 'deep', 'b.txt'), 'utf8')).toBe('b')
  })

  test('can put the files in a folder of their own, with what is added beside it', async () => {
    const staged = await stage(from, into, { under: 'files' })
    await staged.write('shelf.json', '{}')
    await staged.commit(join(into, 'made'))
    expect(tree(join(into, 'made'))).toEqual(['files', 'files/a.txt', 'files/deep', 'files/deep/b.txt', 'shelf.json'])
  })

  test('leaves out version control, installed packages, what is skipped at the top, and links that stay inside', async () => {
    mkdirSync(join(from, '.git'))
    writeFileSync(join(from, '.git', 'config'), 'x')
    mkdirSync(join(from, 'node_modules'))
    writeFileSync(join(from, '.shelf.json'), 'old')
    writeFileSync(join(from, 'deep', '.shelf.json'), 'kept')
    symlinkSync('a.txt', join(from, 'same.txt'))
    const staged = await stage(from, into, { skip: ['.shelf.json'] })
    await staged.commit(join(into, 'made'))
    expect(tree(join(into, 'made'))).toEqual(['a.txt', 'deep', 'deep/.shelf.json', 'deep/b.txt'])
  })

  test('is refused for a link that leads out of the folder, and leaves nothing', async () => {
    writeFileSync(join(root, 'secret'), 'x')
    symlinkSync(join(root, 'secret'), join(from, 'deep', 'out'))
    await expect(stage(from, into)).rejects.toThrow('deep/out is a link that leads out of the folder')
    expect(readdirSync(into)).toEqual([])
  })

  test('is refused for 65 MiB, and leaves nothing', async () => {
    writeFileSync(join(from, 'big'), '')
    truncateSync(join(from, 'big'), MAX_SHELF_ENTRY_BYTES + 1024 * 1024)
    await expect(stage(from, into)).rejects.toThrow('more than 64 MB')
    expect(readdirSync(into)).toEqual([])
  })

  test('is not put over what is there, unless it is said to replace it, which it then does whole', async () => {
    mkdirSync(join(into, 'made'))
    writeFileSync(join(into, 'made', 'mine.txt'), 'mine')
    const first = await stage(from, into)
    await expect(first.commit(join(into, 'made'))).rejects.toThrow('there already')
    await first.drop()
    expect(tree(join(into, 'made'))).toEqual(['mine.txt'])
    const second = await stage(from, into)
    await second.commit(join(into, 'made'), { replace: true })
    expect(tree(join(into, 'made'))).toEqual(['a.txt', 'deep', 'deep/b.txt'])
    expect(readdirSync(into)).toEqual(['made'])
  })

  test('dropped, is gone', async () => {
    const staged = await stage(from, into)
    await staged.drop()
    expect(readdirSync(into)).toEqual([])
  })

  test('never writes a file of its own outside the copy', async () => {
    const staged = await stage(from, into)
    await expect(staged.write('../out', 'x')).rejects.toThrow()
    await staged.drop()
  })
})

describe('a folder that is taken away', () => {
  test('goes whole', async () => {
    await removeWhole(from)
    expect(readdirSync(root)).toEqual(['into'])
  })

  test('that is a link leaves what it leads to', async () => {
    symlinkSync(from, join(into, 'link'))
    await removeWhole(join(into, 'link'))
    expect(existsSync(join(into, 'link'))).toBe(false)
    expect(existsSync(join(from, 'a.txt'))).toBe(true)
  })
})

describe('the way down to a folder inside another', () => {
  test('answers the folder when each step is a real one', async () => {
    expect(await walkDown(from, ['deep'])).toEqual({ path: join(from, 'deep'), there: true, made: [] })
  })

  test('says that it is not there, making nothing', async () => {
    expect(await walkDown(from, ['x', 'y'])).toEqual({ path: join(from, 'x', 'y'), there: false, made: [] })
    expect(existsSync(join(from, 'x'))).toBe(false)
  })

  test('makes what is not there when asked, and says what it made', async () => {
    expect(await walkDown(from, ['x', 'y'], true)).toEqual({ path: join(from, 'x', 'y'), there: true, made: [join(from, 'x'), join(from, 'x', 'y')] })
  })

  test('goes through no link and no file', async () => {
    symlinkSync(into, join(from, 'link'))
    await expect(walkDown(from, ['link', 'y'], true)).rejects.toThrow('link is a link')
    await expect(walkDown(from, ['a.txt'])).rejects.toThrow('a.txt is a file')
    expect(readdirSync(into)).toEqual([])
  })
})

describe("Finder's own files", () => {
  const strew = (): void => {
    for (const path of ['.DS_Store', '._a.txt', 'deep/.DS_Store', 'deep/._b.txt']) writeFileSync(join(from, path), 'Finder')
  }

  test('are not copied, at any depth', async () => {
    strew()
    const staged = await stage(from, into)
    await staged.commit(join(into, 'made'))
    expect(tree(join(into, 'made'))).toEqual(['a.txt', 'deep', 'deep/b.txt'])
  })

  test('are no part of a fingerprint', async () => {
    const before = await fingerprint(from)
    strew()
    expect(await fingerprint(from)).toBe(before)
  })
})
