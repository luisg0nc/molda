// The watch that looks, on real folders, with the system's watch stood in for: an event is said, or lost, by the test.

import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Listen, lookWatch, type LookWatch, type PassedOver } from './lookWatch'

let temp: string
let root: string
let watch: LookWatch
let told: string[]
/** Says an event of the system's watch, by the path it names; null for one that names none. */
let say: (path: string | null) => void
let opened: number
let shut: number
/** What the watch passes over from its next look on. */
let passed: PassedOver

const put = (path: string, text = 'x'): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
const listen: Listen = (_root, onEvent) => {
  opened++
  say = onEvent
  return () => void shut++
}
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 150))
/** What was told of since the last time this was asked, by paths from the root, once a look has had its time. */
async function take(): Promise<string[]> {
  await pause()
  return told.splice(0).map((path) => relative(root, path).split(sep).join('/')).sort()
}
const start = async (): Promise<void> => {
  watch = lookWatch(root, () => passed, (path) => told.push(path), () => {}, listen)
  await watch.ready()
}

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda-look-')))
  root = join(temp, 'lamp')
  mkdirSync(join(root, 'todo'), { recursive: true })
  told = []
  opened = 0
  shut = 0
  passed = (names) => names.includes('.molda')
})
afterEach(async () => {
  await watch.close()
  rmSync(temp, { recursive: true, force: true })
})

describe('the watch that looks', () => {
  test('tells nothing of what was there when it began', async () => {
    put('todo/a.md')
    await start()
    say(null)
    expect(await take()).toEqual([])
  })

  test('after an event, tells of each file that was added, changed, moved or removed', async () => {
    await start()
    put('todo/parts/a.md')
    say('todo/parts')
    expect(await take()).toEqual(['todo/parts/a.md'])
    put('todo/parts/a.md', 'changed')
    say('todo/parts/a.md')
    expect(await take()).toEqual(['todo/parts/a.md'])
    renameSync(join(root, 'todo/parts'), join(root, 'todo/moved'))
    say('todo/parts')
    expect(await take()).toEqual(['todo/moved/a.md', 'todo/parts/a.md'])
    rmSync(join(root, 'todo/moved'), { recursive: true })
    say('todo/moved')
    expect(await take()).toEqual(['todo/moved/a.md'])
  })

  test('a file written again with as many bytes is a change', async () => {
    put('todo/a.md', 'one')
    utimesSync(join(root, 'todo/a.md'), 1000, 1000)
    await start()
    put('todo/a.md', 'two')
    say('todo/a.md')
    expect(await take()).toEqual(['todo/a.md'])
  })

  test('a change whose event was lost is told with the next event, wherever that one is', async () => {
    await start()
    put('other/proof.md')
    put('todo/a.md')
    say('todo/a.md')
    expect(await take()).toEqual(['other/proof.md', 'todo/a.md'])
  })

  test('an event that names nothing is looked into', async () => {
    await start()
    put('todo/a.md')
    say(null)
    expect(await take()).toEqual(['todo/a.md'])
  })

  test('what is passed over is not told of, and an event there makes no look', async () => {
    await start()
    put('todo/a.md')
    put('.molda/builds/a.md')
    say('.molda/builds/a.md')
    expect(await take()).toEqual([])
    say('todo')
    expect(await take()).toEqual(['todo/a.md'])
  })

  test('a link is told of as itself, and what it leads to is never read', async () => {
    mkdirSync(join(temp, 'outside'))
    writeFileSync(join(temp, 'outside/a.md'), 'one')
    await start()
    symlinkSync(join(temp, 'outside'), join(root, 'todo/folder'))
    say('todo/folder')
    expect(await take()).toEqual(['todo/folder'])
    writeFileSync(join(temp, 'outside/a.md'), 'two, and longer')
    writeFileSync(join(temp, 'outside/new.md'), 'new')
    say(null)
    expect(await take()).toEqual([])
  })

  test('what comes into sight when less is passed over is not told of, and what changed in sight meanwhile is', async () => {
    put('common/a.py')
    passed = (names) => names[0] === 'common'
    await start()
    put('todo/a.md')
    passed = () => false
    watch.look()
    expect(await take()).toEqual(['todo/a.md'])
    put('common/a.py', 'changed')
    say('common/a.py')
    expect(await take()).toEqual(['common/a.py'])
  })

  test('what goes out of sight when more is passed over is not told of as removed', async () => {
    put('todo/a.md')
    await start()
    passed = (names) => names[0] === 'todo'
    watch.look()
    expect(await take()).toEqual([])
  })

  // The system's watch of macOS drops what it has not yet told of whenever any watch of a folder starts or stops.
  test('opens one watch of the system, however much comes and goes', async () => {
    await start()
    for (const path of ['a/b/c.md', 'd/e.md']) {
      put(path)
      say(path)
      await vi.waitFor(() => expect(told).toContain(join(root, path)))
    }
    watch.look()
    await pause()
    expect([opened, shut]).toEqual([1, 0])
    await watch.close()
    expect([opened, shut]).toEqual([1, 1])
  })

  test('tells nothing once it is closed', async () => {
    await start()
    put('todo/a.md')
    say('todo/a.md')
    await watch.close()
    expect(await take()).toEqual([])
  })

  test('a watch that the system refuses is logged, and nothing is thrown', async () => {
    const logged: string[] = []
    watch = lookWatch(root, () => passed, () => {}, (line) => logged.push(line), () => {
      throw new Error('no more watches')
    })
    await watch.ready()
    expect(logged).toEqual([`changes in ${root} may not be seen: Error: no more watches`])
  })
})
