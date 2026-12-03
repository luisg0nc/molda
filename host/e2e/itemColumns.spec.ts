// What the person does to an item page's two columns, in the real window: a panel folded by its name, the panels' width
// by their handle, and "Applies here" by a press, each kept for this computer. `pnpm build` first. The window is never
// shown, and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, tempProject } from './launch'

function projectOfOneNote(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\n')
  const items = [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const itemPage = (page: Page): Locator => page.getByRole('region', { name: 'Item todo' })
const openTodo = (page: Page): Promise<void> => page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
const panels = (page: Page): Locator => itemPage(page).getByRole('complementary', { name: 'Panels' })
const applies = (page: Page): Locator => itemPage(page).getByRole('complementary', { name: /^Applies to / })
const handle = (page: Page): Locator => page.getByRole('separator', { name: 'Panels width' })
const width = async (of: Locator): Promise<number> => Math.round((await of.boundingBox())!.width)
const kept = (config: string): Record<string, unknown> => JSON.parse(readFileSync(config, 'utf8')) as Record<string, unknown>

test("an item's panels fold and are made wider, and what applies folds, each kept for this computer", async () => {
  const env = { MOLDA_TEST_SIZE: '1440x900' }
  const project = projectOfOneNote()
  const first = await launch({ project, env })
  const { page, config } = first
  try {
    await openTodo(page)
    const lines = panels(page).getByRole('region', { name: 'Lines' })
    const body = lines.locator('.item-panel-body')
    await expect(body).toBeVisible()
    await lines.getByRole('button', { name: 'Lines', exact: true }).click()
    await expect(body).toBeHidden()
    await expect(lines.getByRole('button', { name: 'Lines', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(() => kept(config).foldedPanels).toEqual(['example/note/lines'])

    expect(await width(panels(page))).toBe(236)
    await handle(page).focus()
    await page.keyboard.press('ArrowRight')
    expect(await width(panels(page))).toBe(252)
    // The pointer, further right is wider.
    const box = (await handle(page).boundingBox())!
    await page.mouse.move(box.x + 3, box.y + 100)
    await page.mouse.down()
    await page.mouse.move(box.x + 3 + 60, box.y + 100, { steps: 6 })
    await page.mouse.up()
    await expect.poll(() => width(panels(page))).toBe(312)
    await expect.poll(() => kept(config).panelsWidth).toBe(312)

    // A column here, with room to spare, and folded by a press all the same.
    expect(await width(applies(page))).toBe(276)
    await applies(page).getByRole('button', { name: /^Fold what applies to / }).click()
    await expect.poll(() => width(applies(page))).toBe(56)
    await expect.poll(() => kept(config).applies).toBe('folded')
  } finally {
    await first.app.close()
  }

  const next = await launch({ project, config, env })
  try {
    await openTodo(next.page)
    const linesBody = panels(next.page).getByRole('region', { name: 'Lines' }).locator('.item-panel-body')
    await expect(linesBody).toBeHidden()
    expect(await width(panels(next.page))).toBe(312)
    expect(await width(applies(next.page))).toBe(56)

    // Each goes back to the app's own, which the config then says nothing of.
    await panels(next.page).getByRole('button', { name: 'Lines', exact: true }).click()
    await expect(linesBody).toBeVisible()
    await handle(next.page).dblclick()
    await expect.poll(() => width(panels(next.page))).toBe(236)
    await applies(next.page).getByRole('button', { name: /^Open what applies to / }).first().click()
    await expect.poll(() => width(applies(next.page))).toBe(276)
    await expect.poll(() => ['foldedPanels', 'panelsWidth', 'applies'].filter((one) => one in kept(config))).toEqual([])
  } finally {
    await next.app.close()
  }
})
