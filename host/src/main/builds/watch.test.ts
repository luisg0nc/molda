// The watcher on real folders, with real time: chokidar is what is under test as much as our rules for it.

import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type SourceWatch, watchSources } from './watch'

let temp: string
let project: string
let watch: SourceWatch
let heard: string[]

const put = (path: string, text = 'x'): void => {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), text)
}
const folder = (item: string, globs = ['**/*.md']) => ({ item, dir: join(project, item), globs })
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 300))
/** The items heard of since the last time this was asked, once each. */
const take = (): string[] => [...new Set(heard.splice(0))].sort()
const hears = (item: string): Promise<void> => vi.waitFor(() => expect(heard).toContain(item), { timeout: 3000, interval: 20 })

/** Does `act`, and says which items were heard of: after a write that must be heard, so that silence means something. */
async function after(act: () => void): Promise<string[]> {
  await settle()
  take()
  act()
  put('todo/proof.md', String(Math.random()))
  await hears('todo')
  await settle()
  return take()
}
/** As `after`, with the proof written in `other`, so that what is heard of `todo` is `act`'s alone. */
async function quietIn(act: () => void): Promise<boolean> {
  await settle()
  take()
  act()
  put('other/proof.md', String(Math.random()))
  await hears('other')
  await settle()
  return !take().includes('todo')
}

beforeEach(async () => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda-watch-')))
  project = join(temp, 'lamp')
  mkdirSync(join(project, 'todo'), { recursive: true })
  mkdirSync(join(project, 'other'))
  heard = []
  watch = watchSources(project, (item) => heard.push(item))
  watch.set([folder('todo'), folder('other')])
  await watch.ready()
  await settle()
})
afterEach(async () => {
  await watch.close()
  rmSync(temp, { recursive: true, force: true })
})

describe('watchSources', () => {
  test('says which file was written, by its whole path', async () => {
    await watch.close()
    const paths: string[] = []
    watch = watchSources(project, (_item, path) => paths.push(path))
    watch.set([folder('todo')])
    await watch.ready()
    await settle()
    put('todo/a.md')
    await vi.waitFor(() => expect(paths).toContain(join(project, 'todo', 'a.md')), { timeout: 3000 })
  })

  test('says which item a source file was written, changed, moved or removed in', async () => {
    put('todo/parts/a.md')
    await hears('todo')
    await settle()
    expect(take()).toEqual(['todo'])
    for (const act of [
      () => put('todo/parts/a.md', 'changed'),
      () => renameSync(join(project, 'todo/parts/a.md'), join(project, 'todo/b.md')),
      () => rmSync(join(project, 'todo/b.md'))
    ]) {
      act()
      await hears('todo')
      await settle()
      expect(take()).toEqual(['todo'])
    }
  })

  test('a file that matches no source, and one outside every item, starts nothing', async () => {
    expect(
      await quietIn(() => {
        put('todo/picture.png')
        put('todo.md')
        put('unlisted/a.md')
        put('molda.json', '{}')
      })
    ).toBe(true)
  })

  test("a write in `.molda/`, a dot folder, a cache or an environment starts nothing, the item's or the project's", async () => {
    expect(
      await quietIn(() => {
        for (const path of ['.molda/builds/a.md', 'todo/.molda/a.md', 'todo/.draft/a.md', 'todo/.#a.md', 'todo/__pycache__/a.md', 'todo/node_modules/k/a.md', 'todo/.venv/a.md']) put(path)
      })
    ).toBe(true)
  })

  // Pinned for macOS, where Finder writes these: a name that starts with a dot is already passed over.
  test('a .DS_Store in an item does not start a build', async () => {
    expect(await quietIn(() => ['todo/.DS_Store', 'todo/._proof.md', 'todo/parts/._a.md'].forEach((path) => put(path)))).toBe(true)
  })

  test('a link out of the item is not followed', async () => {
    mkdirSync(join(temp, 'outside'))
    writeFileSync(join(temp, 'outside/a.md'), 'one')
    // The links themselves are changes in the item.
    expect(
      await after(() => {
        symlinkSync(join(temp, 'outside'), join(project, 'todo/folder'))
        symlinkSync(join(temp, 'outside/a.md'), join(project, 'todo/linked.md'))
      })
    ).toContain('todo')
    await watch.close()
    watch = watchSources(project, (item) => heard.push(item))
    watch.set([folder('todo'), folder('other')])
    await watch.ready()
    expect(
      await quietIn(() => {
        writeFileSync(join(temp, 'outside/a.md'), 'two, and longer')
        writeFileSync(join(temp, 'outside/new.md'), 'new')
      })
    ).toBe(true)
  })

  test('the folders may be others later: one added is heard, one taken away is not', async () => {
    mkdirSync(join(project, 'third'))
    watch.set([folder('todo'), folder('other'), folder('third')])
    await settle()
    put('third/a.md')
    await hears('third')
    watch.set([folder('other')])
    expect(await quietIn(() => put('todo/new.md'))).toBe(true)
    watch.set([folder('other'), folder('todo')])
    await settle()
    take()
    put('todo/again.md')
    await hears('todo')
  })

  test("an item's folder that is removed and made again is still watched", async () => {
    put('todo/a.md')
    await hears('todo')
    rmSync(join(project, 'todo'), { recursive: true })
    await settle()
    take()
    mkdirSync(join(project, 'todo'))
    await settle()
    put('todo/b.md')
    await hears('todo')
  })

  test("the globs are each item's own", async () => {
    watch.set([folder('todo', ['*.txt']), folder('other')])
    expect(await quietIn(() => put('todo/a.md'))).toBe(true)
    put('todo/a.txt')
    await hears('todo')
  })

  describe('shared files', () => {
    const sharing = (item: string, shared = ['common/**/*.py']) => ({ ...folder(item), shared })

    test('a write to one is heard as a change to every item whose kind says it shares it, by its whole path', async () => {
      const paths: Array<[string, string]> = []
      await watch.close()
      watch = watchSources(project, (item, path) => paths.push([item, path]))
      watch.set([sharing('todo'), sharing('other'), folder('plain')], [join(project, 'todo'), join(project, 'other'), join(project, 'plain')])
      await watch.ready()
      await settle()
      put('common/p1s.py')
      await vi.waitFor(() => expect(paths).toHaveLength(2), { timeout: 3000 })
      expect(paths.sort()).toEqual([
        ['other', join(project, 'common/p1s.py')],
        ['todo', join(project, 'common/p1s.py')]
      ])
    })

    test('changing, moving and removing one are heard as well', async () => {
      put('common/a.py')
      watch.set([sharing('todo'), folder('other')], [join(project, 'todo'), join(project, 'other')])
      await settle()
      take()
      for (const act of [() => put('common/a.py', 'changed'), () => renameSync(join(project, 'common/a.py'), join(project, 'common/b.py')), () => rmSync(join(project, 'common/b.py'))]) {
        act()
        await hears('todo')
        await settle()
        expect(take()).toEqual(['todo'])
      }
    })

    test('one that matches no glob, or is in an item, `exports`, `.molda` or a passed-over folder, starts nothing', async () => {
      watch.set([sharing('todo', ['**/*.py']), folder('other')], [join(project, 'todo'), join(project, 'other')])
      await settle()
      expect(
        await quietIn(() => {
          put('common/readme.md')
          put('exports/a.py')
          put('.molda/a.py')
          put('common/__pycache__/a.py')
          put('common/.hidden/a.py')
          put('other/a.py')
          put('todo/a.py')
        })
      ).toBe(true)
    })

    test('a folder of an item that builds no more is still an item\'s: nothing in it is shared', async () => {
      mkdirSync(join(project, 'quiet'))
      watch.set([sharing('todo', ['**/*.py']), folder('other')], [join(project, 'todo'), join(project, 'other'), join(project, 'quiet')])
      await settle()
      expect(await quietIn(() => put('quiet/a.py'))).toBe(true)
    })

    test('a kind that shares nothing hears nothing outside its items, and one that starts to is heard from then on', async () => {
      expect(await quietIn(() => put('common/a.py'))).toBe(true)
      watch.set([sharing('todo'), folder('other')], [join(project, 'todo'), join(project, 'other')])
      await settle()
      put('common/b.py')
      await hears('todo')
    })
  })

  // Each look anew is a watch of its own, and one that read the folder under older rules must not take over from a newer
  // one that was ready first: a large item makes the older look the slower.
  test('of two looks anew close together, the newer one stays, whichever was ready first', async () => {
    await watch.close()
    for (let i = 0; i < 2000; i++) put(`big/d${i}/e/f.md`)
    put('x/a.md')
    put('y/a.md')
    watch = watchSources(project, (item) => heard.push(item))
    watch.set([folder('todo'), folder('big')])
    await watch.ready()
    await settle()
    watch.set([folder('todo'), folder('big'), folder('x')])
    await new Promise((done) => setTimeout(done, 5))
    watch.set([folder('todo'), folder('x'), folder('y')])
    await new Promise((done) => setTimeout(done, 6000))
    take()
    put('y/b.md')
    await hears('y')
  }, 20000)

  // The system's watch of macOS drops what it has not yet told of when another watch of a folder starts or stops.
  test('on a Mac one watch of the system serves every item, and a source whose event was lost is heard with the next', async () => {
    await watch.close()
    let opened = 0
    let say: (path: string) => void = () => {}
    watch = watchSources(project, (item) => heard.push(item), () => {}, 'darwin', (_root, onEvent) => {
      opened++
      say = onEvent
      return () => {}
    })
    watch.set([folder('todo'), { ...folder('other'), shared: ['common/*.py'] }], [join(project, 'todo'), join(project, 'other')])
    await watch.ready()
    put('todo/parts/a.md')
    put('common/p1s.py')
    put('todo/a.py')
    await settle()
    expect(take()).toEqual([])
    say('common')
    await hears('other')
    await settle()
    expect(take()).toEqual(['other'])
    // Of the two in `todo`, one event comes: the other's folder is new there, and is looked at with it.
    say('todo/a.py')
    await hears('todo')
    await settle()
    expect(take()).toEqual(['todo'])
    watch.set([folder('other')], [join(project, 'todo'), join(project, 'other')])
    await settle()
    put('todo/b.md')
    put('other/b.md')
    say('other/b.md')
    await hears('other')
    expect(take()).toEqual(['other'])
    expect(opened).toBe(1)
  })

  test('nothing is heard once it is closed', async () => {
    await watch.close()
    put('todo/a.md')
    await settle()
    expect(heard).toEqual([])
  })
})
