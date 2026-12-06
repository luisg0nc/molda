// The shelf end to end, with the example toolkit's snippets: put and used by the agent's tools, put into items from the
// bar's overlay, and kept in the Shelf room.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, openFolder, type ToolResult } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const said = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('')
const overlay = (page: Page) => page.getByRole('dialog', { name: 'Shelf', exact: true })

const shelfButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Shelf', exact: true })

/** Presses an entry's "Put into…" in the drawer and then the item in its menu. */
async function putInto(page: Page, entry: string, what: string): Promise<void> {
  await overlay(page).locator(`[data-entry="${entry}"]`).getByRole('button', { name: 'Put into…', exact: true }).click()
  await page.getByRole('menuitem', { name: what, exact: true }).click()
}

test('a snippet is put, put again and used into items, and the shelf is kept in its room', async () => {
  const dir = tempProject()
  const chosen = tempFolder('shelf')
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SHELF: chosen } })
  try {
    await openFolder(page, dir)
    const tool = await calls(app, page)
    const ok = async (name: string, args: object): Promise<string> => {
      const result = await tool(name, args)
      expect(result.isError, said(result)).toBeFalsy()
      return said(result)
    }
    const refused = async (name: string, args: object): Promise<string> => {
      const result = await tool(name, args)
      expect(result.isError).toBe(true)
      return said(result)
    }
    for (const id of ['a', 'b']) await ok('item_new', { toolkit: 'example', kind: 'note', id })
    const mine = join(dir, 'a', 'mine')
    mkdirSync(mine)
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello.\n')
    const put = { item: 'a', folder: 'mine', id: 'hello', name: 'A greeting' }

    expect(await ok('shelf_put', put)).toBe('a/mine is on the shelf as hello v1, a Snippet.')
    expect(await ok('shelf_use', { entry: 'hello', item: 'a' })).toBe('hello v1 is in a/shelf/hello.')
    expect(JSON.parse(readFileSync(join(dir, 'a', 'shelf', 'hello', '.shelf.json'), 'utf8'))).toMatchObject({ entry: 'hello', version: 1 })
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello again.\n')
    expect(await refused('shelf_put', put)).toContain('hello is on the shelf already, as v1')
    expect(await ok('shelf_put', { ...put, replaces: 1 })).toBe('a/mine is on the shelf as hello v2, a Snippet. a/mine is now marked as a copy of v2.')
    expect(await ok('shelf', {})).toBe('- hello v2, "A greeting": Snippet of Example. Says hello again. Copies: a has v1.')

    // What is refused: a folder that is no copy, a link that leads out, and more than an entry may be.
    mkdirSync(join(dir, 'b', 'shelf', 'hello'), { recursive: true })
    writeFileSync(join(dir, 'b', 'shelf', 'hello', 'own.md'), 'mine')
    expect(await refused('shelf_use', { entry: 'hello', item: 'b' })).toBe('b/shelf/hello is there and is not a copy of hello')
    expect(readdirSync(join(dir, 'b', 'shelf', 'hello'))).toEqual(['own.md'])
    writeFileSync(join(dir, 'a', 'outside'), 'x')
    symlinkSync('../outside', join(mine, 'out'))
    expect(await refused('shelf_put', { ...put, id: 'linked' })).toContain('leads out of the folder')
    const big = join(dir, 'a', 'big')
    mkdirSync(big)
    writeFileSync(join(big, 'snippet.md'), '# Big\n')
    writeFileSync(join(big, 'data'), '')
    truncateSync(join(big, 'data'), 65 * 1024 * 1024)
    expect(await refused('shelf_put', { ...put, folder: 'big', id: 'big' })).toContain('more than 64 MB')

    // The drawer: b's folder is its own again, so the entry can be put there.
    rmSync(join(dir, 'b', 'shelf'), { recursive: true })
    await shelfButton(page).click()
    // It stands from under the bar to the window's foot, with the keys in its filter.
    expect(await overlay(page).evaluate((one) => [one.getBoundingClientRect().top, one.getBoundingClientRect().bottom - window.innerHeight])).toEqual([60, 0])
    await expect(overlay(page).getByRole('searchbox', { name: 'Filter the shelf by words' })).toBeFocused()
    const row = overlay(page).locator('[data-entry="hello"]')
    await expect(row).toContainText('A greeting')
    await expect(row).toContainText('v2 on the shelf, a has v1')
    await putInto(page, 'hello', 'Update a')
    await expect(overlay(page)).toContainText('Put hello v2 into a.')
    await expect(row.locator('.shelf-row-choose')).toContainText('a has v2')
    await expect(row).not.toContainText('on the shelf, a has')
    expect(readFileSync(join(dir, 'a', 'shelf', 'hello', 'snippet.md'), 'utf8')).toContain('again')
    await putInto(page, 'hello', 'Put into b')
    await expect(row.locator('.shelf-row-choose')).toContainText('a has v2; b has v2')
    expect(readdirSync(join(dir, 'b', 'shelf', 'hello')).sort()).toEqual(['.shelf.json', 'snippet.md'])
    // An item that has this version is said, and not pressed.
    await row.getByRole('button', { name: 'Put into…', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: 'a has v2 already' })).toBeDisabled()
    // Escape takes one step at a time: the menu, the filter's words, then the drawer. The chat and the view hear none.
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
    const filter = overlay(page).getByRole('searchbox', { name: 'Filter the shelf by words' })
    await filter.fill('nothing such')
    await expect(overlay(page)).toContainText('No entry matches.')
    await filter.press('Escape')
    await expect(filter).toHaveValue('')
    await filter.press('Escape')
    await expect(overlay(page)).toHaveCount(0)
    // Its key opens it and closes it, and by keys alone: Enter in the filter opens the chosen row's menu.
    await page.keyboard.press('ControlOrMeta+Shift+S')
    await expect(filter).toBeFocused()
    await filter.press('Enter')
    await expect(page.getByRole('menu', { name: 'Put A greeting into' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(overlay(page)).toBeVisible()
    await page.keyboard.press('ControlOrMeta+Shift+S')
    await expect(overlay(page)).toHaveCount(0)

    // A copy with changes of its own: pressing "Update" asks first. No changes nothing; yes replaces it.
    rmSync(join(mine, 'out'))
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello a third time.\n')
    expect(await ok('shelf_put', { ...put, replaces: 2 })).toContain('hello v3')
    const copy = join(dir, 'a', 'shelf', 'hello', 'snippet.md')
    writeFileSync(copy, '# Hello\n\nMy own words.\n')
    await shelfButton(page).click()
    await putInto(page, 'hello', 'Update a')
    const replace = page.getByRole('alertdialog', { name: 'Replace a/shelf/hello?' })
    await expect(replace).toContainText('The copy in a/shelf/hello has changes of its own. They will be lost, and the copy will become v3.')
    await replace.getByRole('button', { name: 'Keep my changes', exact: true }).click()
    await expect(replace).toHaveCount(0)
    await expect(overlay(page).getByRole('alert')).toHaveCount(0)
    expect(readFileSync(copy, 'utf8')).toBe('# Hello\n\nMy own words.\n')
    await putInto(page, 'hello', 'Update a')
    // The question keeps its keys: a number for a place does not take the shelf away from under it.
    await expect(replace.getByRole('button', { name: 'Keep my changes', exact: true })).toBeFocused()
    const places = overlay(page).getByRole('tab')
    expect(await places.count()).toBeGreaterThan(1)
    await page.keyboard.press('ControlOrMeta+2')
    await expect(places.first()).toHaveAttribute('aria-selected', 'true')
    await expect(replace).toBeVisible()
    // The shelf moves on while the question waits: its yes was to v3, so nothing is written.
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello a fourth time.\n')
    expect(await ok('shelf_put', { ...put, replaces: 3 })).toContain('hello v4')
    await replace.getByRole('button', { name: 'Replace', exact: true }).click()
    await expect(overlay(page).getByRole('alert')).toContainText('The shelf has hello v4 now, not the v3 you were asked about. Nothing was written.')
    expect(readFileSync(copy, 'utf8')).toBe('# Hello\n\nMy own words.\n')
    await putInto(page, 'hello', 'Update a')
    await expect(replace).toContainText('the copy will become v4.')
    await replace.getByRole('button', { name: 'Replace', exact: true }).click()
    await expect(overlay(page)).toContainText('Put hello v4 into a.')
    expect(readFileSync(copy, 'utf8')).toContain('a fourth time')
    await overlay(page).getByRole('button', { name: 'Close', exact: true }).click()

    // A second entry, to be removed from the room.
    writeFileSync(join(big, 'data'), 'small now')
    // Its line is far more than three lines hold, and than the agent is told.
    const long = `${'A long line about it. '.repeat(60)}The end.`
    writeFileSync(join(big, 'snippet.md'), `# Big\n\n${long}\n`)
    await ok('shelf_put', { ...put, folder: 'big', id: 'other', name: 'Another' })
    expect(await ok('shelf', {})).not.toContain('The end.')
    expect(await ok('shelf', { entry: 'other' })).toContain('The end.')

    // In the drawer a row holds its line to one line, and opening it in place shows the whole.
    await shelfButton(page).click()
    const offered = overlay(page).locator('[data-entry="other"]')
    const short = offered.locator('.shelf-row-line')
    await expect(short).toBeVisible()
    expect(await short.evaluate((one) => one.scrollWidth > one.clientWidth)).toBe(true)
    await offered.locator('.shelf-row-choose').click()
    const whole = offered.locator('.shelf-open .shelf-line')
    await expect(whole).toContainText('The end.')
    expect(await whole.evaluate((one) => one.scrollHeight > one.clientHeight + 1)).toBe(false)
    // The drawer has its own height, and its list scrolls inside it.
    expect(await overlay(page).locator('.shelf-scroll').evaluate((one) => [getComputedStyle(one).overflowY, one.getBoundingClientRect().bottom <= window.innerHeight])).toEqual(['auto', true])
    await overlay(page).getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await goToRoom(page, 'Shelf')
    const room = page.getByRole('main', { name: 'Shelf' })
    await expect(room.locator('[data-entry]')).toHaveCount(2)
    await expect(room.locator('[data-entry="hello"]')).toContainText('v4')
    await expect(room.locator('[data-entry="hello"]')).toContainText('Snippet of Example')
    await expect(room.locator('[data-entry="hello"]')).toContainText('Says hello a fourth time.')
    // The first by name is chosen, and the long things stand in the pane beside the list.
    const pane = room.getByRole('complementary', { name: 'Chosen entry' })
    await expect(room.locator('[data-entry="hello"]')).toHaveAttribute('aria-selected', 'true')
    // Where it is used: the project that is closed now, with both its copies, b one behind.
    await expect(pane.locator('.shelf-use')).toHaveText(['lamp a v4', 'lamp b v2 newer on the shelf'])
    const was = (await page.evaluate(() => window.molda.shelf.list(null))).dir

    // The room uses the window's width: rail, list and pane stand side by side, edge to edge.
    const box = async (selector: string) => (await room.locator(selector).boundingBox())!
    const [rail, middle, side] = [await box('.shelf-rail'), await box('.shelf-middle'), await box('.shelf-pane')]
    expect(rail.x).toBe(0)
    expect(middle.x).toBeCloseTo(rail.x + rail.width, 0)
    expect(side.x + side.width).toBeCloseTo(await page.evaluate(() => window.innerWidth), 0)

    // A row holds its line to one line; the pane shows it whole. By keys: / to the filter, Down, Delete asks.
    const line = room.locator('[data-entry="other"] .shelf-row-line')
    expect(await line.evaluate((one) => one.scrollWidth > one.clientWidth)).toBe(true)
    await page.keyboard.press('/')
    const words = room.getByRole('searchbox', { name: 'Filter the shelf by words' })
    await expect(words).toBeFocused()
    await words.fill('long line')
    await expect(room.locator('[data-entry]')).toHaveCount(1)
    await words.press('Escape')
    await expect(room.locator('[data-entry]')).toHaveCount(2)
    await words.press('ArrowDown')
    await expect(room.locator('[data-entry="other"]')).toHaveAttribute('aria-selected', 'true')
    await words.press('ArrowUp')
    await expect(room.locator('[data-entry="hello"]')).toHaveAttribute('aria-selected', 'true')
    await words.press('ArrowDown')
    await expect(words).toBeFocused()
    await expect(pane.locator('.shelf-line')).toContainText('The end.')
    await expect(pane).toContainText('No copy in the projects MOLDA knows.')
    // Enter goes into the pane, and Escape back to the row, where Delete asks to remove it.
    await words.press('Enter')
    await expect(pane).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(room.locator('[data-entry="other"]')).toBeFocused()
    await page.keyboard.press('Delete')
    const question = page.getByRole('alertdialog', { name: 'Remove Another from the shelf?' })
    await expect(question).toContainText('Copies in projects stay.')
    await page.keyboard.press('Escape')
    await expect(question).toHaveCount(0)
    await pane.getByRole('button', { name: 'Remove from the shelf' }).click()
    await question.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(room.locator('[data-entry]')).toHaveCount(1)
    expect(readdirSync(was)).toEqual(['hello'])

    // "Change folder" moves where entries are read, and copies none.
    await room.getByRole('button', { name: 'Change folder', exact: true }).click()
    await expect(room).toContainText('Nothing is on the shelf yet.')
    await expect(room).toContainText(chosen)
    expect(readdirSync(chosen)).toEqual([])
    expect(readdirSync(was)).toEqual(['hello'])
    expect(existsSync(join(dir, 'a', 'shelf', 'hello', 'snippet.md'))).toBe(true)
  } finally {
    await app.close()
  }
})
