// The app's Section, Measure and Explode on a part of torno's, in the real window (`pnpm build` first): torno has none of
// its own, and the person's cut and Explode and the cut Claude shows through torno each take the other's place. The
// engine is its stand-in, so no Python runs; the agent is never run, the window is never shown, and no screenshot is
// taken.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

/** The stand-in's part, a cube of 20 mm, drawn on its own page. */
async function cube() {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const launched = await launch({ project: dir, env: { MOLDA_TORNO_KERNEL: STAND_IN } })
  const { app, page } = launched
  const call = await calls(app, page)
  try {
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
  } catch (e) {
    await app.close()
    throw e
  }
  return { ...launched, call }
}

const barOf = (page: Page) => page.getByRole('region', { name: 'Item box' }).getByRole('toolbar', { name: 'Tools of the view' })
const benchOf = (page: Page) => page.getByRole('region', { name: 'Bench' })
const controls = (page: Page) => page.evaluate(() => window.__moldaTest!.controlsOf('box'))

test("torno brings no Section, Measure or Explode, and the app's work on its part", async () => {
  test.setTimeout(120_000)
  const { app, page } = await cube()
  try {
    const tool = (name: string) => barOf(page).getByRole('button', { name, exact: true })
    for (const name of ['Section', 'Measure', 'Explode']) await expect(tool(name)).toHaveCount(1)
    // Layout is not here: a part with one layout has no choice to offer (tornoLayout.spec.ts).
    await expect(barOf(page).locator('[data-group="toolkits"] button.view-tool')).toHaveCount(0)

    // Section has a bar for the model's part, named as torno names it.
    await page.keyboard.press('s')
    const section = benchOf(page).getByRole('group', { name: 'Section', exact: true })
    await expect(section).toContainText('placeholder')

    // A cut set as Claude's `torno_view` sets it takes the place of the person's, and theirs of it.
    await page.evaluate(() => window.__moldaTest!.clip('box', { at: [0, 0, 0], normal: [1, 0, 0] }))
    await expect(tool('Section')).toHaveAttribute('aria-pressed', 'false')
    const chip = page.getByRole('list', { name: 'Scene controls' }).locator('[data-chip="clip:box"]')
    await expect(chip).toHaveText('CutClear')
    await tool('Section').click()
    await expect(chip).toHaveCount(0)
    expect((await controls(page))?.clip ?? null).toBeNull()
    await tool('Section').click()

    // Explode takes a cut of Claude's away too, says that one part has nothing to move from, and goes off at the next cut.
    await page.evaluate(() => window.__moldaTest!.clip('box', { at: [0, 0, 0], normal: [1, 0, 0] }))
    await tool('Explode').click()
    await expect(chip).toHaveCount(0)
    await expect(benchOf(page).getByRole('group', { name: 'Explode', exact: true })).toContainText('One part: nothing to move apart')
    await page.evaluate(() => window.__moldaTest!.clip('box', { at: [0, 0, 0], normal: [1, 0, 0] }))
    await expect(tool('Explode')).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})
