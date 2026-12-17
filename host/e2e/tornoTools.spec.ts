// torno's tools in the bar on a part's view, in the real window (`pnpm build` first): Measure and Section held and let
// go, each with its card, the Section handle switch, on from the start, with its key, and the Explode switch; none of
// them a panel any more; and a key another tool already has, which is dropped. The engine is its stand-in, so no Python
// runs; the agent is never run, the window is never shown, and no screenshot is taken.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const TORNO = resolve(__dirname, '../../toolkits/torno')
const STAND_IN = join(TORNO, 'test', 'fake-kernel.mjs')

/**
 * torno's UI after a tool of the same toolkit and kind that asks for the Section handle's key, and so has it first. (M,
 * S and E are the app's own view keys, which no toolkit's tool has.)
 */
const TAKEN = `
import { activate as torno } from './ui.js'

export function activate(host) {
  host.scene.tools.register('part', { id: 'first', name: 'First', icon: 'dist/icons/measure.svg', key: 'h', type: 'switch' })
  torno(host)
}
`

/** A folder of toolkits with torno alone, its UI under the lines above. */
function tornoWithKeyTaken(): string {
  const folder = tempFolder('toolkits')
  const copy = join(folder, 'torno')
  mkdirSync(copy)
  for (const part of ['toolkit.json', 'dist', 'skill', 'icons']) cpSync(join(TORNO, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
  // The engine's process starts in this folder; the stand-in reads nothing of it.
  mkdirSync(join(copy, 'engine'))
  const manifest = join(copy, 'toolkit.json')
  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), ui: 'dist/taken.js' }))
  writeFileSync(join(copy, 'dist', 'taken.js'), TAKEN)
  return folder
}

/** A part of two parts, drawn on its own page. */
async function twoParts(env: Record<string, string> = {}) {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const launched = await launch({ project: dir, env: { MOLDA_TORNO_KERNEL: STAND_IN, ...env } })
  const { app, page } = launched
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: moved\n')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
  } catch (e) {
    await app.close()
    throw e
  }
  return launched
}

const barOf = (page: Page) => page.getByRole('region', { name: 'Item box' }).getByRole('toolbar', { name: 'Tools of the view' })
const cardOf = (page: Page, name: string) => page.locator('.scene-tool-cards').getByRole('region', { name, exact: true })
/** The keys are heard with the focus in the view: on Select, which a press leaves as it is. */
const intoTheView = (page: Page) => barOf(page).getByRole('button', { name: 'Select', exact: true }).click()

test("torno's tools in the bar: held with their cards and let go, switched, and each by its key", async () => {
  test.setTimeout(120_000)
  const { app, page } = await twoParts()
  try {
    // None of them is a panel.
    const panels = page.getByRole('complementary', { name: 'Panels' })
    await expect(panels.getByRole('region', { name: 'Checks', exact: true })).toBeVisible()
    for (const name of ['Section', 'Explode']) await expect(panels.getByRole('region', { name, exact: true })).toHaveCount(0)
    await expect(panels.getByRole('button', { name: 'Measure', exact: true })).toHaveCount(0)

    const bar = barOf(page)
    const slot = bar.locator('[data-group="toolkits"]')
    // torno's own, among the toolkits' tools: the app has a Measure, a Section and an Explode of its own.
    const tool = (name: string) => slot.getByRole('button', { name, exact: true })
    const pressed = async (name: string, on: boolean) => expect(tool(name), name).toHaveAttribute('aria-pressed', String(on))
    // Layout is not here: a part with one layout has no choice to offer (tornoLayout.spec.ts).
    await expect(slot.locator('button.view-tool')).toHaveCount(4)
    // M, S and E are the app's view keys, so torno's tools that ask for them have none.
    expect(await slot.locator('button.view-tool').evaluateAll((all) => all.map((el) => [el.getAttribute('aria-label'), el.getAttribute('aria-keyshortcuts')]))).toEqual([
      ['Measure', null],
      ['Section', null],
      ['Section handle', 'H'],
      ['Explode', null]
    ])
    // Each drawn with its own icon.
    await expect(slot.locator('.scene-tool-icon')).toHaveCount(4)
    for (const name of ['Measure', 'Section', 'Explode']) await pressed(name, false)
    await pressed('Section handle', true)

    // Measure, held by its button: its card has the kind and what to click. Escape lets go.
    await tool('Measure').click()
    await pressed('Measure', true)
    await expect(cardOf(page, 'Measure')).toContainText('Click a face on the part.')
    await expect(cardOf(page, 'Measure').getByRole('combobox')).toHaveValue('distance')
    await page.keyboard.press('Escape')
    await pressed('Measure', false)
    await expect(cardOf(page, 'Measure')).toHaveCount(0)

    // Each by its button (M, S and E are the app's), the handle by its key. A hold taken up lets go of the other, and
    // Section cuts as it is taken up.
    await tool('Measure').click()
    await pressed('Measure', true)
    await tool('Section').click()
    await pressed('Section', true)
    await pressed('Measure', false)
    const section = cardOf(page, 'Section')
    await expect(section.getByRole('textbox')).toBeVisible({ timeout: 30_000 })
    await expect(section.getByRole('button', { name: 'Flip', exact: true })).toBeVisible()
    await page.keyboard.press('h')
    await pressed('Section handle', false)
    await page.keyboard.press('h')
    await pressed('Section handle', true)
    await tool('Section').click()
    await pressed('Section', false)
    await expect(section).toHaveCount(0)

    // Turned on over a cut, Explode says why nothing moves; turned off, it takes its card with it.
    await tool('Explode').click()
    await pressed('Explode', true)
    await expect(cardOf(page, 'Explode').getByRole('status')).toHaveText('Take the section away to draw the parts apart')
    await tool('Explode').click()
    await pressed('Explode', false)
    await expect(cardOf(page, 'Explode')).toHaveCount(0)

    // The cut stayed when the tool was let go: "Off" in its card takes it away. Escape lets go of the hold first, and
    // leaves the switch as it was.
    await tool('Section').click()
    await section.getByRole('button', { name: 'Off', exact: true }).click()
    await tool('Explode').click()
    const explode = cardOf(page, 'Explode')
    await expect(explode.getByRole('status')).toHaveText('For display only.')
    await expect(explode.getByRole('slider')).toHaveValue('50')
    await tool('Measure').click()
    await page.keyboard.press('Escape')
    await pressed('Measure', false)
    await pressed('Explode', true)
    await expect(explode.getByRole('slider')).toHaveValue('50')

    // A cut puts the parts together, and the switch says so.
    await tool('Section').click()
    await pressed('Explode', false)
    await expect(explode).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a key another tool already has is dropped for the tool that asks after it', async () => {
  test.setTimeout(120_000)
  const { app, page } = await twoParts({ MOLDA_TOOLKITS: tornoWithKeyTaken() })
  try {
    // torno's own, among the toolkits' tools; the app's view keys (M, S, E) are no toolkit tool's.
    const tool = (name: string) => barOf(page).locator('[data-group="toolkits"]').getByRole('button', { name, exact: true })
    await expect(tool('First')).toHaveAttribute('aria-keyshortcuts', 'H')
    await expect(tool('Section handle')).not.toHaveAttribute('aria-keyshortcuts')
    await tool('Section handle').hover()
    await expect(tool('Section handle').locator('.view-tip')).toBeVisible()
    await expect(tool('Section handle').locator('.view-tip kbd')).toHaveCount(0)
    await intoTheView(page)
    await page.keyboard.press('h')
    await expect(tool('First')).toHaveAttribute('aria-pressed', 'true')
    // The handle is on from the start, and the key left it so.
    await expect(tool('Section handle')).toHaveAttribute('aria-pressed', 'true')
    // The app's keys are the app's.
    await page.keyboard.press('s')
    await expect(barOf(page).locator('[data-group="view"]').getByRole('button', { name: 'Section', exact: true })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await app.close()
  }
})
