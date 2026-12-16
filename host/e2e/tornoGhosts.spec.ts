// The ghost of a torno part in the real window (`pnpm build` first): its content brings lines of its own, which the
// ghost draws faint with its faces, and as they were when it is shown again. The part is built by torno's stand-in
// engine, whose cube has its edges as a `LINES` primitive beside its faces. No Python runs, the agent is never run, the
// window is never shown and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { needsToolkits, needsWebGL } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const TORNO_ENGINE = join(resolve(__dirname, '../../toolkits'), 'torno', 'test', 'fake-kernel.mjs')
const SLOW = 30_000

/** A torno part, and a note of the example's beside it. */
function project(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'bracket'))
  writeFileSync(join(dir, 'bracket', 'bracket.py'), '# stand-in: fine\n')
  writeFileSync(join(dir, 'bracket', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n')
  const items = [
    { id: 'bracket', toolkit: 'torno', kind: 'part', folder: 'bracket', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } },
    { id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [60, 0, 0], rotation: [0, 0, 0] } }
  ]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'example'], items, links: [] }))
  return dir
}

const report = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const ownLines = (page: Page) => page.evaluate(() => window.__moldaTest!.ownLines())

test("a ghost of a part with lines of its own draws them faint, and shown again, as they were", async () => {
  test.setTimeout(120_000)
  const dir = project()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TORNO_KERNEL: TORNO_ENGINE } })
  try {
    const built = (): string => {
      try {
        return readFileSync(join(dir, '.molda', 'builds', 'bracket.jsonl'), 'utf8').includes('"ok"') ? 'ok' : 'not yet'
      } catch {
        return 'not yet'
      }
    }
    await expect.poll(built, { timeout: SLOW }).toBe('ok')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await report(page))?.drawn.sort(), { timeout: SLOW }).toEqual(['bracket', 'todo'])
    needsWebGL((await report(page))!.problem)
    // The cube's own edges, at full ink.
    await expect.poll(async () => (await ownLines(page))?.bracket).toEqual([1])

    const items = page.getByRole('region', { name: 'Assembly' }).getByRole('region', { name: 'Items' })
    await items.getByRole('button', { name: 'Draw todo only', exact: true }).click()
    await expect.poll(async () => (await report(page))?.drawn).toEqual(['todo'])
    await expect.poll(async () => (await ownLines(page))?.bracket).toEqual([0.16])

    await items.getByRole('button', { name: 'Draw todo only', exact: true }).click()
    await expect.poll(async () => (await report(page))?.drawn.sort()).toEqual(['bracket', 'todo'])
    await expect.poll(async () => (await ownLines(page))?.bracket).toEqual([1])
  } finally {
    await app.close()
  }
})
