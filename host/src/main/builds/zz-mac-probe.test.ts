// TEMPORARY: measures how a folder's watch behaves on the macOS runner. It asserts nothing and is removed again.

import { existsSync, type FSWatcher, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, watch as fsWatch } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { watchSources } from './watch'

const say = (line: string): void => void process.stdout.write(`PROBE ${line}\n`)
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const fresh = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'molda probe-')))

/** What a watch of one folder has said, by name. */
function listen(dir: string): { heard: Set<string>; watcher: FSWatcher } {
  const heard = new Set<string>()
  return { heard, watcher: fsWatch(dir, (_event, name) => void heard.add(String(name))) }
}
async function within(ms: number, check: () => boolean): Promise<number | null> {
  const from = Date.now()
  while (!check()) {
    if (Date.now() - from > ms) return null
    await sleep(10)
  }
  return Date.now() - from
}

test('fs.watch alone: is a write in a watched folder heard when another folder watch starts or stops just after it?', async () => {
  const root = fresh()
  const other = join(root, 'other')
  mkdirSync(other)
  const { heard, watcher } = listen(other)
  await sleep(500)
  const N = 30
  for (const what of ['nothing', 'a folder watch starts', 'a folder watch stops', 'a file watch starts'] as const) {
    let lost = 0
    let slowest = 0
    for (let i = 0; i < N; i++) {
      const extra = join(root, `extra-${what.replace(/ /g, '-')}-${i}`)
      mkdirSync(extra)
      writeFileSync(join(extra, 'file'), '')
      const standing = what === 'a folder watch stops' ? fsWatch(extra, () => {}) : null
      await sleep(300)
      const name = `${what.replace(/ /g, '-')}-${i}`
      writeFileSync(join(other, name), 'x')
      let started: FSWatcher | null = null
      if (what === 'a folder watch starts') started = fsWatch(extra, () => {})
      if (what === 'a file watch starts') started = fsWatch(join(extra, 'file'), () => {})
      standing?.close()
      const after = await within(1500, () => heard.has(name))
      if (after === null) lost++
      else slowest = Math.max(slowest, after)
      started?.close()
    }
    say(`raw: write, then ${what}: lost ${lost}/${N}, slowest heard ${slowest} ms`)
  }
  for (const delay of [0, 1, 5, 20, 50, 100, 200, 500, 1000]) {
    let lost = 0
    for (let i = 0; i < 15; i++) {
      const extra = join(root, `arm-${delay}-${i}`)
      mkdirSync(extra)
      await sleep(200)
      const started = fsWatch(extra, () => {})
      await sleep(delay)
      const name = `arm-${delay}-${i}`
      writeFileSync(join(other, name), 'x')
      if ((await within(1500, () => heard.has(name))) === null) lost++
      started.close()
      await sleep(delay)
    }
    say(`raw: a folder watch starts, write ${delay} ms later: lost ${lost}/15`)
  }
  watcher.close()
  rmSync(root, { recursive: true, force: true })
}, 600_000)

test('watchSources: the burst of the failing case, over and over', async () => {
  for (const makesAFolder of [true, false]) {
    let lost = 0
    let lateWithin8s = 0
    let recovered = 0
    const N = 25
    for (let i = 0; i < N; i++) {
      const temp = fresh()
      const project = join(temp, 'lamp')
      mkdirSync(join(project, 'todo'), { recursive: true })
      mkdirSync(join(project, 'other'))
      if (!makesAFolder) mkdirSync(join(project, 'common'))
      const put = (path: string): void => {
        mkdirSync(dirname(join(project, path)), { recursive: true })
        writeFileSync(join(project, path), 'x')
      }
      const heard: string[] = []
      const watch = watchSources(project, (_item, path) => heard.push(path))
      const folder = (item: string, globs = ['**/*.md']) => ({ item, dir: join(project, item), globs })
      watch.set([folder('todo'), folder('other')])
      await watch.ready()
      await sleep(300)
      watch.set([{ ...folder('todo'), shared: ['**/*.py'] }, folder('other')], [join(project, 'todo'), join(project, 'other')])
      await sleep(300)
      heard.length = 0
      for (const path of ['common/readme.md', 'exports/a.py', '.molda/a.py', 'common/__pycache__/a.py', 'common/.hidden/a.py', 'other/a.py', 'todo/a.py', 'other/proof.md']) put(path)
      const proof = join(project, 'other/proof.md')
      if ((await within(3000, () => heard.includes(proof))) === null) {
        lost++
        if ((await within(5000, () => heard.includes(proof))) !== null) lateWithin8s++
        else {
          put('other/later.md')
          if ((await within(3000, () => heard.includes(proof))) !== null) recovered++
        }
      }
      await watch.close()
      rmSync(temp, { recursive: true, force: true })
    }
    say(`watchSources: burst that ${makesAFolder ? 'makes' : 'makes no'} new watched folder: not heard in 3 s ${lost}/${N}; of those, late within 8 s ${lateWithin8s}, heard only after a later write in the same folder ${recovered}`)
  }
}, 600_000)

test('which spellings this disk takes for one name', () => {
  const root = fresh()
  for (const [one, other] of [['a', 'A'], ['µ', 'μ'], ['ſ', 's'], ['ß', 'ss'], ['ẞ', 'ß'], ['ẞ', 'ss'], ['σ', 'ς'], ['ﬀ', 'ff'], ['İ', 'i̇'], ['K', 'k']]) {
    writeFileSync(join(root, `x${one}`), '')
    say(`disk: ${[one, other].map((s) => [...s!].map((c) => `U+${c.codePointAt(0)!.toString(16)}`).join(' ')).join(' / ')}: ${existsSync(join(root, `x${other}`)) ? 'one file' : 'two files'}`)
    rmSync(join(root, `x${one}`))
  }
  rmSync(root, { recursive: true, force: true })
})
