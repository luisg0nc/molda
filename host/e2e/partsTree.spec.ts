// The tree of parts in the left column, in the real window, with the example toolkit's content (`pnpm build` first). In
// the Assembly: each item a group over its parts, with its switch and "only"; folding; a row that selects; and the way
// back when nothing is drawn. On an item's page: the first panel, folded and as wide as this computer keeps it. No
// screenshot is taken: what is read is what the window says it draws, and each control is found by its name.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { composer, newSession } from './helpers'
import { launch, tempProject } from './launch'

/** A project with two notes, `todo` at the origin and `ideas` beside it. */
function projectOfNotes(): string {
  const dir = tempProject()
  const items = [
    ['todo', [0, 0, 0]],
    ['ideas', [90, 0, 0]]
  ].map(([id, position]) => {
    mkdirSync(join(dir, id as string))
    writeFileSync(join(dir, id as string, 'note.md'), `# ${id as string}\nmilk\neggs\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position, rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const drawn = (page: Page) => expect.poll(async () => (await scene(page))?.drawn.sort())

test('the Assembly has its items as a tree over their parts: switched, shown alone, folded, selected and seen through', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const toAssembly = () => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await toAssembly()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    // The one panel of the left column, open from the start: it is how an item is left out.
    const panel = assembly.getByRole('complementary', { name: 'Panels' }).getByRole('region', { name: 'Items' })
    await expect(assembly.getByRole('complementary', { name: 'Panels' }).locator('.item-panel')).toHaveCount(1)
    const tree = panel.getByRole('region', { name: 'What is drawn' })
    await expect(assembly.getByRole('button', { name: 'Parts', exact: true })).toHaveCount(0)
    await drawn(page).toEqual(['ideas', 'todo'])
    const draw = (id: string) => tree.getByRole('switch', { name: `Draw ${id}`, exact: true })
    const show = (ref: string) => tree.getByRole('switch', { name: `Show ${ref}`, exact: true })
    const select = (ref: string) => tree.getByRole('button', { name: `Select ${ref}`, exact: true })
    const showAll = tree.getByRole('button', { name: 'Show all', exact: true })
    const group = (id: string) => tree.locator(`li[data-item="${id}"]`)

    // Each item's parts, as the example's content names them, are under it.
    for (const id of ['todo', 'ideas']) {
      await expect(group(id).getByRole('switch')).toHaveCount(3)
      await expect(group(id).getByRole('switch', { name: `Show ${id}/body`, exact: true })).toBeChecked()
      await expect(group(id).getByRole('switch', { name: `Show ${id}/title`, exact: true })).toBeChecked()
    }
    await expect(showAll).toHaveCount(0)

    // Folded, an item's parts are out of the way; its switch stays.
    await tree.getByRole('button', { name: 'Fold todo', exact: true }).click()
    await expect(show('todo/body')).toHaveCount(0)
    await expect(draw('todo')).toBeChecked()
    await tree.getByRole('button', { name: 'Unfold todo', exact: true }).click()

    // A press on a row selects what it is of, an item or a part of it.
    await select('ideas').click()
    await expect.poll(async () => (await scene(page))!.highlighted.length).toBeGreaterThan(0)
    await expect(tree.locator('.parts-row[data-selected]')).toHaveAttribute('data-item', 'ideas')
    await select('todo/title').click()
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['todo/title'])
    await expect(tree.locator('.parts-row[data-selected]')).toHaveAttribute('data-ref', 'todo/title')
    await tree.getByRole('slider', { name: 'Opacity of todo/title', exact: true }).fill('0.5')
    await expect.poll(async () => (await scene(page))!.faded).toEqual({ 'todo/title': 0.5 })

    // A part hidden, then an item left out: its parts go with it, and the other item's stay.
    await show('ideas/title').click()
    await expect(show('ideas/title')).not.toBeChecked()
    await draw('todo').uncheck()
    await drawn(page).toEqual(['ideas'])
    await expect(show('todo/body')).toHaveCount(0)
    await expect(show('ideas/body')).toBeChecked()

    // With nothing drawn the view says so, and the tree is there to draw it again.
    await draw('ideas').uncheck()
    await expect(assembly.getByRole('status').filter({ hasText: 'Every placed item is switched off.' })).toBeVisible()
    await expect(assembly.getByRole('group', { name: 'Camera' })).toHaveCount(0)
    await draw('todo').check()
    await drawn(page).toEqual(['todo'])
    // What was chosen of a part is still as it was.
    await expect.poll(async () => (await scene(page))!.faded).toEqual({ 'todo/title': 0.5 })

    await tree.getByRole('button', { name: 'Draw ideas only', exact: true }).click()
    await drawn(page).toEqual(['ideas'])
    await expect(draw('todo')).not.toBeChecked()
    await expect(show('ideas/title')).not.toBeChecked()

    // "Show all" draws every item again and shows what is hidden of them.
    await showAll.click()
    await drawn(page).toEqual(['ideas', 'todo'])
    await expect(show('ideas/title')).toBeChecked()
    await expect(showAll).toHaveCount(0)

    // Folded by its name, it stays folded; its name opens it again.
    const toggle = panel.getByRole('button', { name: 'Items', exact: true })
    await toggle.click()
    await expect(tree).toBeHidden()
    await assembly.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await toAssembly()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(draw('todo')).toBeChecked()
  } finally {
    await app.close()
  }
})

test("an item's page has the tree as the first panel of its column, folded and as wide as this computer keeps it, the Assembly too", async () => {
  const env = { MOLDA_TEST_SIZE: '1440x900' }
  const project = projectOfNotes()
  const openTodo = (page: Page) => page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
  const toAssembly = (page: Page) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
  const columnOf = (page: Page) => page.getByRole('complementary', { name: 'Panels' })
  const names = (page: Page) => columnOf(page).locator('.item-panel').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
  const width = async (page: Page) => Math.round((await columnOf(page).boundingBox())!.width)
  const kept = (config: string) => JSON.parse(readFileSync(config, 'utf8')) as { foldedPanels?: string[]; panelsWidth?: number }

  const first = await launch({ agent: true, project, env })
  const { config } = first
  try {
    const { page } = first
    await newSession(page)
    await openTodo(page)
    const item = page.getByRole('region', { name: 'Item todo' })
    await expect.poll(() => names(page)).toEqual(['Parts', 'Lines'])
    const parts = columnOf(page).getByRole('region', { name: 'Parts' })
    await expect(parts.getByRole('switch', { name: 'Show body', exact: true })).toBeChecked()
    await expect(item.getByRole('button', { name: 'Parts', exact: true })).toHaveCount(1)

    // A row of it acts on the scene beside it: it hides, it selects, and twice it brings into view.
    await parts.getByRole('switch', { name: 'Show title', exact: true }).click()
    await expect(item.getByRole('list', { name: 'Scene controls' })).toContainText('Hidden')
    await parts.getByRole('button', { name: 'Show all', exact: true }).click()
    await parts.getByRole('button', { name: 'Select title', exact: true }).click()
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['todo/title'])

    // A view of the toolkit's own has no tree, and the app's has it again.
    await item.getByRole('tab', { name: 'Text', exact: true }).click()
    await expect.poll(() => names(page)).toEqual(['Lines'])
    await item.getByRole('tab', { name: '3D', exact: true }).click()
    await expect.poll(() => names(page)).toEqual(['Parts', 'Lines'])

    await page.getByRole('separator', { name: 'Panels width' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => width(page)).toBe(252)
    // L folds it and opens it, from the column too, and is the field's own while something is typed.
    const press = parts.getByRole('button', { name: 'Parts', exact: true })
    await press.focus()
    await page.keyboard.press('l')
    await expect(press).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('l')
    await expect(press).toHaveAttribute('aria-expanded', 'true')
    await composer(page).click()
    await page.keyboard.press('l')
    await expect(composer(page)).toHaveValue('l')
    await expect(press).toHaveAttribute('aria-expanded', 'true')
    await press.focus()
    await page.keyboard.press('l')
    await expect(parts.getByRole('switch', { name: 'Show body', exact: true })).toBeHidden()
    await expect.poll(() => kept(config).foldedPanels).toEqual(['molda/example.note/parts'])
    await expect.poll(() => kept(config).panelsWidth).toBe(252)

    // The one width is the Assembly's too, whose own panel is not folded by the item's.
    await item.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await toAssembly(page)
    await expect.poll(() => width(page)).toBe(252)
    const items = columnOf(page).getByRole('region', { name: 'Items' })
    await expect(items.getByRole('region', { name: 'What is drawn' })).toBeVisible()
    await items.getByRole('button', { name: 'Items', exact: true }).click()
    await expect.poll(() => kept(config).foldedPanels).toEqual(['molda/example.note/parts', 'molda/assembly/items'])
  } finally {
    await first.app.close()
  }

  const next = await launch({ project, config, env })
  try {
    const { page } = next
    await openTodo(page)
    await expect(columnOf(page).getByRole('region', { name: 'Parts' }).getByRole('button', { name: 'Parts', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(() => width(page)).toBe(252)
    await page.getByRole('region', { name: 'Item todo' }).getByRole('button', { name: 'Back to the map', exact: true }).click()
    await toAssembly(page)
    await expect(columnOf(page).getByRole('button', { name: 'Items', exact: true })).toHaveAttribute('aria-expanded', 'false')
  } finally {
    await next.app.close()
  }
})
