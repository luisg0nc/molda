// The toolkits' scene tools in the real window (`pnpm build` first), with the example toolkit's three on a note: a hold
// taken up and let go by its button, its key and Escape; a switch the toolkit turns from its panel showing in the bar; a
// choice its card hears; no selection and no pin by a click while a tool is held, with the camera still the person's;
// and in the Assembly, the tools of the one selected item. The agent is never run, the window is never shown, and no
// screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { composer, needsWebGL, newSession } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

function project(): string {
  const dir = tempProject()
  const items = ['todo', 'ideas'].map((id, i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, 0, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const selected = (page: Page): Promise<string[]> => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)
const pins = (page: Page): Promise<number> => page.evaluate(async () => (await window.molda.marks.list(window.__moldaTest!.state().project!.id)).length)
const select = (page: Page, refs: string[]): Promise<unknown> =>
  page.evaluate((list) => window.molda.selection.set(window.__moldaTest!.state().project!.id, list, 'scene'), refs)
const drawn = (page: Page): Promise<string[]> => page.evaluate(() => window.__moldaTest?.scene()?.drawn ?? [])
/** Where the middle of a ref is on the screen, once the window has drawn it. */
async function on(page: Page, ref: string): Promise<{ x: number; y: number }> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const view = (await page.locator('.scene-view canvas').boundingBox())!
  const at = (await page.evaluate((one) => window.__moldaTest!.point(one), ref))!
  return { x: view.x + at.x, y: view.y + at.y }
}

test("the example's tools in the bar: held and let go, switched by the toolkit, a choice heard, and nothing selected while one is held", async () => {
  const { app, page } = await launch({ project: project(), agent: true, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newSession(page)
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(() => drawn(page)).toEqual(['todo'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)

    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const slot = bar.locator('[data-group="toolkits"]')
    const point = bar.getByRole('button', { name: 'Point', exact: true })
    const frame = bar.getByRole('button', { name: 'Frame', exact: true })
    const size = bar.getByRole('button', { name: 'Frame size', exact: true })
    /** The option the choice's button says is taken. */
    const taken = (name: string) => expect(size).toHaveAttribute('aria-description', name)
    const select_ = bar.getByRole('button', { name: 'Select', exact: true })
    const card = (name: string) => page.locator('.scene-tool-cards').getByRole('region', { name, exact: true })

    // The tools stand in the toolkits' place of the bar, in their order, each drawn with its icon, with its key beside it.
    await expect(slot.locator('button.view-tool')).toHaveCount(3)
    expect(await slot.locator('button.view-tool').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(['Point', 'Frame', 'Frame size'])
    await expect(slot.locator('.scene-tool-icon')).toHaveCount(3)
    expect(await slot.locator('.scene-tool-icon').first().evaluate((el) => getComputedStyle(el).maskImage)).toContain('data:image/svg+xml')
    await point.hover()
    await expect(point.locator('.view-tip')).toBeVisible()
    await expect(point.locator('.view-tip kbd')).toHaveText('T')
    await expect(frame.locator('.view-tip kbd')).toHaveCount(0)

    // Held by a press: its card stands, a click on the note selects nothing, and the card hears what is pointed at.
    await point.click()
    await expect(point).toHaveAttribute('aria-pressed', 'true')
    await expect(card('Point')).toContainText('Point at the note.')
    const title = await on(page, 'todo/title')
    await page.mouse.move(title.x, title.y)
    await expect(card('Point')).toContainText('todo/title')
    await page.mouse.click(title.x, title.y)
    // A drag still turns the view.
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    const before = await on(page, 'todo/title')
    await page.mouse.move(view.x + 80, view.y + 120)
    await page.mouse.down()
    await page.mouse.move(view.x + 160, view.y + 150, { steps: 4 })
    await page.mouse.up()
    await expect.poll(async () => JSON.stringify(await on(page, 'todo/title'))).not.toBe(JSON.stringify(before))
    expect(await selected(page)).toEqual([])
    expect(await pins(page)).toBe(0)

    // Escape lets go, and then the same click selects.
    await page.keyboard.press('Escape')
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    await expect(card('Point')).toHaveCount(0)
    const again = await on(page, 'todo/title')
    await page.mouse.click(again.x, again.y)
    await expect.poll(() => selected(page)).toEqual(['todo/title'])

    // The key, with the focus in the view, takes it up and puts it down.
    await page.keyboard.press('t')
    await expect(point).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('t')
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    // Typed in the composer, it is a letter, and Escape from there still lets go first.
    await composer(page).click()
    await page.keyboard.press('t')
    await expect(composer(page)).toHaveValue('t')
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    await point.click()
    await composer(page).click()
    await page.keyboard.press('Escape')
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    await expect(composer(page)).toBeFocused()
    // By a press of its button too. The pin and a toolkit's tool are never both in hand.
    await point.click()
    await point.click()
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    const pin = bar.getByRole('button', { name: 'Pin', exact: true })
    await point.click()
    await pin.click()
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    await expect(pin).toHaveAttribute('aria-pressed', 'true')
    await point.click()
    await expect(pin).toHaveAttribute('aria-pressed', 'false')
    // Select is not in hand while it is held, and taking Select, by its button or its key, lets go of it.
    await expect(select_).toHaveAttribute('aria-pressed', 'false')
    await select_.click()
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    await expect(select_).toHaveAttribute('aria-pressed', 'true')
    await point.click()
    await page.keyboard.press('v')
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    // The sheet of keys keeps its Escape: the tool stays in hand.
    await point.click()
    await bar.getByRole('button', { name: 'Keys', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Keys' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Keys' })).toHaveCount(0)
    await expect(point).toHaveAttribute('aria-pressed', 'true')
    await point.click()
    await expect(point).toHaveAttribute('aria-pressed', 'false')

    // The switch the toolkit turns from its panel shows in the bar, with its card.
    await expect(frame).toHaveAttribute('aria-pressed', 'false')
    const fromPanel = page.getByRole('complementary', { name: 'Panels' }).getByRole('button', { name: 'Frame the note' })
    await fromPanel.click()
    await expect(frame).toHaveAttribute('aria-pressed', 'true')
    await expect(fromPanel).toHaveAttribute('aria-pressed', 'true')
    await expect(card('Frame')).toContainText('A small frame.')
    // A choice is heard by the toolkit, and has no card of its own.
    await taken('Small')
    await size.click()
    const options = page.getByRole('menu', { name: 'Frame size' })
    await expect(options.getByRole('menuitem')).toHaveText(['Small', 'Large'])
    await options.getByRole('menuitem', { name: 'Large' }).click()
    await expect(options).toHaveCount(0)
    await taken('Large')
    await expect(card('Frame')).toContainText('A large frame.')
    // Neither the card nor the bar is under the other, or under the camera's controls.
    const boxes = await Promise.all([bar, card('Frame'), page.getByRole('group', { name: 'Camera' }).locator('.view-cube')].map(async (one) => (await one.boundingBox())!))
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
    }
    await expect(page.locator('.scene-tool-card')).toHaveCount(1)
    await frame.click()
    await expect(card('Frame')).toHaveCount(0)
    await expect(fromPanel).toHaveAttribute('aria-pressed', 'false')

    // Another view of the item, which the toolkit draws itself, has no tools. They are as they were back in the scene.
    await frame.click()
    await page.getByRole('tab', { name: 'Text' }).click()
    await expect(slot.locator('button')).toHaveCount(0)
    await page.getByRole('tab', { name: '3D' }).click()
    await expect(frame).toHaveAttribute('aria-pressed', 'true')
    await taken('Large')

    // In the Assembly the tools are those of the selected item, when one is, and another selected lets go.
    await select(page, [])
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly' }).click()
    await expect.poll(async () => (await drawn(page)).sort()).toEqual(['ideas', 'todo'])
    await expect(slot.locator('button')).toHaveCount(0)
    await select(page, ['todo'])
    await expect(point).toBeVisible()
    await expect(frame).toHaveAttribute('aria-pressed', 'true')
    await point.click()
    await select(page, ['ideas'])
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    // Each item has its own state.
    await expect(frame).toHaveAttribute('aria-pressed', 'false')
    await taken('Small')
    await select(page, ['todo', 'ideas'])
    await expect(slot.locator('button')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
