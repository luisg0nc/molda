// The watch that looks, on real folders, with the system's watch stood in for: an event is said, or lost, by the test.

import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Disk, type Listen, lookWatch, type LookWatch, ofTheDisk, type PassedOver } from './lookWatch'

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
  watch = lookWatch(root, () => passed, (path) => told.push(path), () => {}, { listen })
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

  test('a change whose event was lost is told with the next event in its folder', async () => {
    await start()
    put('todo/proof.md')
    put('todo/a.md')
    say('todo/a.md')
    expect(await take()).toEqual(['todo/a.md', 'todo/proof.md'])
  })

  test('a change whose event was lost, with none in its folder after it, is found by the next whole look', async () => {
    watch = lookWatch(root, () => passed, (path) => told.push(path), () => {}, { listen, sweepMs: 300 })
    await watch.ready()
    put('other/proof.md')
    await vi.waitFor(() => expect(told).toEqual([join(root, 'other/proof.md')]), { timeout: 3000 })
  })

  test('an event in a folder that has gone since, or in one not yet looked at, is told', async () => {
    put('todo/parts/a.md')
    await start()
    rmSync(join(root, 'todo/parts'), { recursive: true })
    say('todo/parts/a.md')
    expect(await take()).toEqual(['todo/parts/a.md'])
    put('todo/new/deep/b.md')
    say('todo/new/deep/b.md')
    expect(await take()).toEqual(['todo/new/deep/b.md'])
  })

  // What the system's watch names for an event on the root itself, as when it says all below has to be looked at.
  test("an event that names the root by its own folder's name looks at all", async () => {
    passed = (names) => names[0] !== undefined && names[0] !== 'todo' && names[0] !== 'other'
    await start()
    put('other/deep/a.md')
    say('lamp')
    expect(await take()).toEqual(['other/deep/a.md'])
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
    watch = lookWatch(root, () => passed, () => {}, (line) => logged.push(line), {
      listen: () => {
        throw new Error('no more watches')
      }
    })
    await watch.ready()
    expect(logged).toEqual([`changes in ${root} may not be seen: Error: no more watches`])
  })

  test('a look that takes long is logged, once', async () => {
    const logged: string[] = []
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 4000))
    try {
      watch = lookWatch(root, () => passed, () => {}, (line) => logged.push(line), { listen })
      await watch.ready()
      say(null)
      await pause()
      expect(logged).toEqual([`looking for changes in ${root} took 4000 ms: changes there may be told late`])
    } finally {
      clock.mockRestore()
    }
  })
})

describe('what a look reads', () => {
  /** The folders listed and the files asked about since the last `clear`, by paths from the root. */
  let listed: string[]
  let asked: string[]
  const from = (path: string): string => relative(root, path).split(sep).join('/')
  const disk: Disk = {
    readdir: (path) => (listed.push(from(path)), ofTheDisk.readdir(path)),
    lstat: (path) => (asked.push(from(path)), ofTheDisk.lstat(path))
  }
  const clear = (): void => {
    listed.length = 0
    asked.length = 0
  }
  const read = (): { listed: string[]; asked: string[] } => ({ listed: [...listed].sort(), asked: [...asked].sort() })

  beforeEach(async () => {
    listed = []
    asked = []
    for (const path of ['top.md', 'todo/a.md', 'todo/parts/b.md', 'build/deep/c.o', 'build/d.o']) put(path)
    watch = lookWatch(root, () => passed, (path) => told.push(path), () => {}, { listen, disk })
    await watch.ready()
    clear()
  })

  test('an event under one item looks at the folder it is in, and no other', async () => {
    put('todo/a.md', 'changed')
    say('todo/a.md')
    expect(await take()).toEqual(['todo/a.md'])
    expect(read()).toEqual({ listed: ['todo'], asked: ['todo/a.md'] })
  })

  test('many events in one folder make one look at it', async () => {
    for (const name of ['e.md', 'f.md', 'g.md']) {
      put(`todo/parts/${name}`)
      say(`todo/parts/${name}`)
    }
    expect(await take()).toEqual(['todo/parts/e.md', 'todo/parts/f.md', 'todo/parts/g.md'])
    expect(listed).toEqual(['todo/parts'])
  })

  test('a file at the root written again and again reads nothing of the folders there', async () => {
    put('top.md', 'changed')
    say('top.md')
    expect(await take()).toEqual(['top.md'])
    expect(read()).toEqual({ listed: [''], asked: ['top.md'] })
  })

  test('an event that names a folder looks at all below it', async () => {
    put('todo/parts/b.md', 'changed')
    say('todo/parts')
    expect(await take()).toEqual(['todo/parts/b.md'])
    expect(read()).toEqual({ listed: ['todo', 'todo/parts'], asked: ['todo/a.md', 'todo/parts/b.md'] })
  })

  const all = { listed: ['', 'build', 'build/deep', 'todo', 'todo/parts'], asked: ['build/d.o', 'build/deep/c.o', 'todo/a.md', 'todo/parts/b.md', 'top.md'] }

  test('an event that names nothing looks at all', async () => {
    say(null)
    await pause()
    expect(read()).toEqual(all)
  })

  test('a new rule of what is passed over looks at all', async () => {
    watch.look()
    await pause()
    expect(read()).toEqual(all)
  })

  test('closed while an event waits for those that come with it, it reads nothing more', async () => {
    say(null)
    await watch.close()
    expect(read()).toEqual({ listed: [], asked: [] })
  })

  test('no whole look comes once it is closed', async () => {
    await watch.close()
    watch = lookWatch(root, () => passed, () => {}, () => {}, { listen, disk, sweepMs: 50 })
    await watch.ready()
    await watch.close()
    clear()
    await pause()
    expect(read()).toEqual({ listed: [], asked: [] })
  })
})
