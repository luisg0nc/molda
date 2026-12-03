// Making and joining on the Map, in the real app with the example toolkit (`pnpm build` first): the ghost card "New
// item", a link dragged from a card's handle or made with "Link to…", its words typed on the new tag, and a card's menu.
// The window is never shown, and no screenshot is taken.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newItemForm } from './helpers'
import { launch, tempProject } from './launch'
import { dragLink, holdLink, misplaced, smallWords } from './mapHelpers'

const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const boardOf = (page: Page): Locator => mapOf(page).getByRole('group', { name: /^The board\./ })
const card = (page: Page, id: string): Locator => mapOf(page).locator(`li[data-item="${id}"]`)
const nameOf = (page: Page, id: string): Locator => card(page, id).getByRole('button', { name: id, exact: true })
const ghost = (page: Page): Locator => mapOf(page).getByRole('button', { name: 'New item', exact: true })

function projectOfNotes(ids: string[]): string {
  const dir = tempProject()
  for (const id of ids) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ids.map((id, n) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [n * 100, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

interface Kept {
  items: Array<{ id: string }>
  links?: Array<{ a: string; b: string; says: string }>
}
const kept = (dir: string): Kept => JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as Kept
const links = (dir: string): string[][] => (kept(dir).links ?? []).map(({ a, b, says }) => [a, b, says])
const builds = (dir: string, id: string): number => {
  const file = join(dir, '.molda', 'builds', `${id}.jsonl`)
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').length : 0
}

test('the ghost card makes an item by the keys alone, and keeps what was typed while its form is put away', async () => {
  const dir = projectOfNotes([])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    await expect(ghost(page)).toBeVisible()
    await boardOf(page).focus()
    await page.keyboard.press('n')
    const form = page.getByRole('dialog', { name: 'New item' })
    await expect(form.getByRole('radio', { name: 'Note (Example)', exact: true })).toBeFocused()
    await page.keyboard.press('Tab')
    const id = form.getByRole('textbox', { name: 'Id of the new item' })
    await expect(id).toBeFocused()
    // A letter of the board's keys, typed in the field, is a letter.
    await page.keyboard.type('plan')
    await expect(id).toHaveValue('plan')
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await expect(ghost(page)).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(id).toHaveValue('plan')
    await id.press('Enter')
    await expect(card(page, 'plan')).toHaveAttribute('data-state', 'ready')
    await expect(form).toHaveCount(0)
    // The ghost card has moved on to the next place, over no card, and has the keys back.
    await expect(ghost(page)).toBeFocused()
    const [made, next] = [(await card(page, 'plan').boundingBox())!, (await ghost(page).boundingBox())!]
    expect(next.x >= made.x + made.width || next.y >= made.y + made.height).toBe(true)

    // A press outside it puts the form away too.
    await newItemForm(page)
    await mapOf(page).getByRole('article', { name: 'The project’s words' }).click({ position: { x: 8, y: 8 } })
    await expect(form).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('a cable dragged from a card’s handle makes a link where it is dropped on a card, and nothing elsewhere or after Escape', async () => {
  const dir = projectOfNotes(['a', 'b', 'c'])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const map = mapOf(page)
    await expect(map.locator('li.map-item')).toHaveCount(3)
    const said = map.getByRole('status').filter({ hasText: 'cancels' })
    const places = (): Promise<string[]> => map.locator('li.map-item').evaluateAll((all) => all.map((one) => (one as HTMLElement).style.cssText))
    const before = await places()

    await holdLink(page, map, 'a', 'b')
    await expect(card(page, 'a')).toHaveAttribute('data-drop', 'source')
    await expect(card(page, 'b')).toHaveAttribute('data-drop', 'target')
    await expect(said).toHaveText('Drop on b to link a to it. Esc or a drop on bare board cancels.')
    await expect(map.locator('.map-live')).toHaveCount(1)
    // No card moves for it.
    expect(await places()).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(map.locator('[data-drop], .map-live')).toHaveCount(0)
    await page.mouse.up()
    expect(links(dir)).toEqual([])

    await holdLink(page, map, 'a', 'b')
    const board = (await boardOf(page).boundingBox())!
    await page.mouse.move(board.x + 20, board.y + board.height - 20, { steps: 5 })
    await expect(said).toHaveText('Drop on another card to link a to it. Esc or a drop on bare board cancels.')
    await page.mouse.up()
    await expect(map.locator('[data-drop], .map-live')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(links(dir)).toEqual([])

    // A drop on a card hangs a tag with a field. Nothing is written yet, and Escape takes it all away again.
    await dragLink(page, map, 'a', 'b')
    const field = map.getByRole('textbox', { name: 'What a does to b' })
    await expect(field).toBeFocused()
    await expect(map.locator('.map-link-naming')).toContainText('Escape cancels the link')
    await expect.poll(() => misplaced(map)).toEqual([])
    expect(links(dir)).toEqual([])
    await field.fill('under')
    await field.press('Escape')
    await expect(map.locator('.map-link, .molda-wire, .map-link-naming')).toHaveCount(0)
    await expect(nameOf(page, 'a')).toBeFocused()
    expect(await places()).toEqual(before)

    // Enter with nothing typed drops it too, and so does leaving the field empty.
    await dragLink(page, map, 'a', 'b')
    await field.press('Enter')
    await expect(field).toHaveCount(0)
    await dragLink(page, map, 'a', 'b')
    await expect(field).toBeFocused()
    await mapOf(page).getByRole('article', { name: 'The project’s words' }).click({ position: { x: 8, y: 8 } })
    await expect(field).toHaveCount(0)
    expect(links(dir)).toEqual([])
    expect(await places()).toEqual(before)

    // Enter with words makes the link.
    await dragLink(page, map, 'a', 'b')
    await field.fill('sits under')
    await field.press('Enter')
    await expect(map.getByRole('button', { name: /^a sits under b/ })).toBeFocused()
    expect(links(dir)).toEqual([['a', 'b', 'sits under']])
    await expect.poll(() => misplaced(map)).toEqual([])

    // Leaving the field keeps what was typed. Both cards have to be in sight for a drag: the board is not panned by one.
    await map.getByRole('button', { name: 'Fit all', exact: true }).click()
    await dragLink(page, map, 'c', 'b')
    await map.getByRole('textbox', { name: 'What c does to b' }).fill('holds')
    await mapOf(page).getByRole('article', { name: 'The project’s words' }).click({ position: { x: 8, y: 8 } })
    await expect(map.getByRole('button', { name: /^c holds b/ })).toBeVisible()
    expect(links(dir)).toEqual([['a', 'b', 'sits under'], ['c', 'b', 'holds']])

    // A press on a handle leaves the field too: what was typed is kept, and the next drag hangs a tag of its own.
    await map.getByRole('button', { name: 'Fit all', exact: true }).click()
    await dragLink(page, map, 'a', 'c')
    await map.getByRole('textbox', { name: 'What a does to c' }).fill('beside')
    await dragLink(page, map, 'b', 'c')
    await expect(map.getByRole('textbox', { name: 'What b does to c' })).toBeFocused()
    await expect.poll(() => links(dir).at(-1)).toEqual(['a', 'c', 'beside'])
    await page.keyboard.press('Escape')
    await expect(map.locator('.map-link-naming')).toHaveCount(0)
    expect(links(dir)).toHaveLength(3)
    await expect.poll(() => misplaced(map)).toEqual([])
    expect(await smallWords(map)).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('"Link to…" links a card by the keys: L, part of a name, Enter, the words, Enter', async () => {
  const dir = projectOfNotes(['lever', 'board', 'bracket'])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    const map = mapOf(page)
    await nameOf(page, 'lever').focus()
    await page.keyboard.press('l')
    const finder = page.getByRole('dialog', { name: 'Link lever to…' })
    const typed = finder.getByRole('combobox', { name: 'Link lever to' })
    await expect(typed).toBeFocused()
    await expect(finder.getByRole('option')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(finder).toHaveCount(0)
    await expect(nameOf(page, 'lever')).toBeFocused()

    await page.keyboard.press('l')
    await page.keyboard.type('brack')
    await expect(finder.getByRole('option')).toHaveCount(1)
    await expect(finder).toContainText('1 of 2 items match')
    await page.keyboard.press('Enter')
    await expect(finder).toHaveCount(0)
    const field = map.getByRole('textbox', { name: 'What lever does to bracket' })
    await expect(field).toBeFocused()
    await page.keyboard.type('turns on')
    await page.keyboard.press('Enter')
    await expect(map.getByRole('button', { name: /^lever turns on bracket/ })).toBeFocused()
    expect(links(dir)).toEqual([['lever', 'bracket', 'turns on']])

    // A press on the handle with no drag opens the same list.
    await card(page, 'board').locator('.map-pic').hover()
    await map.getByRole('button', { name: 'Link board to another item', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Link board to…' })).toBeVisible()
    await page.getByRole('option', { name: /lever/ }).click()
    const words = map.getByRole('textbox', { name: 'What board does to lever' })
    await expect(words).toBeFocused()
    expect(links(dir)).toHaveLength(1)
    await words.fill('holds')
    await words.press('Enter')
    await expect.poll(() => links(dir)).toEqual([['lever', 'bracket', 'turns on'], ['board', 'lever', 'holds']])
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('a link’s words are edited on its tag, by F2, by its menu key and by its menu', async () => {
  const dir = projectOfNotes(['a', 'b'])
  const project = JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ ...project, links: [{ id: 'a-b', a: 'a', b: 'b', says: 'sits under' }] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    const map = mapOf(page)
    const tag = (says: string): Locator => map.getByRole('button', { name: new RegExp(`^a ${says} b`) })
    const field = map.getByRole('textbox', { name: 'What a does to b' })
    const menu = (says: string): Locator => page.getByRole('menu', { name: `Menu of a ${says} b` })

    await tag('sits under').focus()
    await page.keyboard.press('F2')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('sits under')
    await page.keyboard.type('holds')
    await page.keyboard.press('Escape')
    await expect(tag('sits under')).toBeFocused()
    expect(links(dir)).toEqual([['a', 'b', 'sits under']])

    await page.keyboard.press('Shift+F10')
    await expect(menu('sits under').getByRole('menuitem')).toHaveText([/^Open/, /^Edit words/])
    await menu('sits under').getByRole('menuitem', { name: 'Edit words' }).click()
    await page.keyboard.type('holds')
    await page.keyboard.press('Enter')
    await expect(tag('holds')).toBeFocused()
    expect(links(dir)).toEqual([['a', 'b', 'holds']])

    // A link keeps words: emptied, it is as it was.
    await tag('holds').click({ button: 'right' })
    await menu('holds').getByRole('menuitem', { name: 'Edit words' }).click()
    await field.fill('')
    await field.press('Enter')
    await expect(tag('holds')).toBeVisible()
    expect(links(dir)).toEqual([['a', 'b', 'holds']])

    await tag('holds').hover()
    await map.getByRole('button', { name: 'Menu of a holds b', exact: true }).click()
    await menu('holds').getByRole('menuitem', { name: 'Edit words' }).click()
    await field.fill('turns')
    await mapOf(page).getByRole('article', { name: 'The project’s words' }).click({ position: { x: 8, y: 8 } })
    await expect(tag('turns')).toBeVisible()
    expect(links(dir)).toEqual([['a', 'b', 'turns']])
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('N, L and R are heard with the focus on the board or a card alone, and L folds the parts on an item’s page', async () => {
  const dir = projectOfNotes(['a', 'b'])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1440x900' } })
  try {
    await expect.poll(() => [builds(dir, 'a'), builds(dir, 'b')]).toEqual([1, 1])
    await expect(card(page, 'a').locator('[data-status="ok"]')).toBeVisible()
    await mapOf(page).getByRole('button', { name: 'Zoom in', exact: true }).focus()
    for (const key of ['n', 'l', 'r']) await page.keyboard.press(key)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // In a field they are letters.
    await ghost(page).focus()
    await page.keyboard.press('n')
    const id = page.getByRole('textbox', { name: 'Id of the new item' })
    await id.focus()
    await page.keyboard.type('rnl')
    await expect(id).toHaveValue('rnl')
    await page.keyboard.press('Escape')

    // R is for the card in focus alone.
    await nameOf(page, 'b').focus()
    await page.keyboard.press('r')
    await expect.poll(() => builds(dir, 'b')).toBe(2)
    expect(builds(dir, 'a')).toBe(1)

    // On the Map, L on a card lists what to link it to.
    await nameOf(page, 'a').focus()
    await page.keyboard.press('l')
    await expect(page.getByRole('dialog', { name: 'Link a to…' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(nameOf(page, 'a')).toBeFocused()

    // On the item's page it folds the tree of parts, and nothing is linked.
    await page.keyboard.press('Enter')
    const parts = page.getByRole('complementary', { name: 'Panels' }).getByRole('region', { name: 'Parts' })
    const fold = parts.getByRole('button', { name: 'Parts', exact: true })
    await fold.focus()
    await page.keyboard.press('l')
    await expect(fold).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('a card’s menu opens by its button and by Shift+F10, rebuilds, and removes after the question', async () => {
  const dir = projectOfNotes(['a', 'b'])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    await expect.poll(() => builds(dir, 'a')).toBe(1)
    await expect(card(page, 'a').locator('[data-status="ok"]')).toBeVisible()
    await nameOf(page, 'a').focus()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByRole('menu', { name: 'Menu of a' })
    await expect(menu.getByRole('menuitem')).toHaveText([/^Open/, /^Link to…/, /^Rebuild/, /^Remove item/])
    await expect(menu.getByRole('menuitem', { name: 'Open' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)

    await nameOf(page, 'a').focus()
    await page.keyboard.press('r')
    await expect.poll(() => builds(dir, 'a')).toBe(2)

    await card(page, 'a').locator('.map-pic').hover()
    await mapOf(page).getByRole('button', { name: 'Menu of a', exact: true }).click()
    await menu.getByRole('menuitem', { name: 'Remove item' }).click()
    // The question of the item page's "Remove item", with its yes and its words.
    const question = page.getByRole('alertdialog', { name: 'Remove the item a?', exact: true })
    await expect(question.locator('p')).toHaveText('Its folder and files stay as they are. It is taken out of molda.json. Nothing else goes with it.')
    await question.getByRole('button', { name: 'Keep it', exact: true }).click()
    expect(kept(dir).items.map((one) => one.id)).toEqual(['a', 'b'])

    await card(page, 'a').click({ button: 'right', position: { x: 10, y: 10 } })
    await menu.getByRole('menuitem', { name: 'Remove item' }).click()
    await question.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(card(page, 'a')).toHaveCount(0)
    await expect(boardOf(page)).toBeFocused()
    expect(kept(dir).items.map((one) => one.id)).toEqual(['b'])
    expect(existsSync(join(dir, 'a', 'note.md'))).toBe(true)
    // With one item there is nothing to link it to.
    await expect(mapOf(page).locator('.map-handle')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
