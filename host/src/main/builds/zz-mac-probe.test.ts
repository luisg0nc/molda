// TEMPORARY: runs the burst that lost events on the macOS runner many times over, and is removed again.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, test } from 'vitest'
import { watchSources } from './watch'

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

test('the burst that makes a new folder is heard every time', async () => {
  let lost = 0
  let slowest = 0
  const N = 150
  for (let i = 0; i < N; i++) {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda probe-')))
    const project = join(temp, 'lamp')
    mkdirSync(join(project, 'todo'), { recursive: true })
    mkdirSync(join(project, 'other'))
    const put = (path: string): void => {
      mkdirSync(dirname(join(project, path)), { recursive: true })
      writeFileSync(join(project, path), 'x')
    }
    const heard: string[] = []
    const watch = watchSources(project, (_item, path) => heard.push(path))
    const folder = (item: string, globs = ['**/*.md']) => ({ item, dir: join(project, item), globs })
    watch.set([folder('todo'), folder('other')])
    await watch.ready()
    await sleep(100)
    watch.set([{ ...folder('todo'), shared: ['**/*.py'] }, folder('other')], [join(project, 'todo'), join(project, 'other')])
    await sleep(100)
    heard.length = 0
    const from = Date.now()
    for (const path of ['common/readme.md', 'exports/a.py', '.molda/a.py', 'common/__pycache__/a.py', 'common/.hidden/a.py', 'other/a.py', 'todo/a.py', 'other/proof.md']) put(path)
    const proof = join(project, 'other/proof.md')
    while (!heard.includes(proof) && Date.now() - from < 3000) await sleep(10)
    if (!heard.includes(proof)) lost++
    else slowest = Math.max(slowest, Date.now() - from)
    await watch.close()
    rmSync(temp, { recursive: true, force: true })
  }
  process.stdout.write(`PROBE burst through watchSources: not heard in 3 s ${lost}/${N}, slowest heard ${slowest} ms\n`)
  expect(lost).toBe(0)
}, 600_000)
