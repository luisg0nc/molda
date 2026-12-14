// A toolkit's library, with the example's stock: a section in the Shelf room with a search field, "N more, narrow the
// search" where it matched beyond what it lists, a picture of an entry, and how to use one; over a project, "Use in
// <item>" puts the host's sentence in the chat's box and writes nothing; and the agent's read-only `library` tool.
// With the stand-in agent: never the real claude.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, composer, goToRoom, newItem, newSession, screen, type ToolResult } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const said = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('')

const stock = (page: Page) => page.getByRole('region', { name: 'Library Stock of Example' })

/**
 * Every file of the project outside `.molda/`, with its size: what a "Use in" must leave as it is. The app's own folder
 * is left out, since a build that is still on its way writes there by itself.
 */
function tree(dir: string, under = ''): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((one) => {
    if (one.name === '.molda') return []
    const path = join(under, one.name)
    return one.isDirectory() ? tree(dir, path) : [`${path} ${statSync(join(dir, path)).size}`]
  })
}

test('the Shelf room has a place for the example\'s library: searched, with "N more, narrow the search", a picture and how to use an entry', async () => {
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_EXAMPLE_LIBRARY_ENTRIES: '60' } })
  try {
    await goToRoom(page, 'Shelf')
    const room = page.getByRole('main', { name: 'Shelf' })
    // The shelf and the library are places apart: neither is under the other.
    await expect(room.getByRole('tab', { name: /^Shelf/ })).toHaveAttribute('aria-selected', 'true')
    await expect(stock(page)).toHaveCount(0)
    await room.getByRole('tab', { name: 'Stock of Example' }).click()
    const library = stock(page)
    const pane = room.getByRole('complementary', { name: 'Chosen entry' })
    // Little but its search field until something is typed or it is opened.
    await expect(library.getByRole('searchbox', { name: 'Search Stock of Example' })).toBeVisible()
    await expect(library.locator('[data-library-entry]')).toHaveCount(0)
    await library.getByRole('button', { name: 'Open the list from its start' }).click()
    // What the library lists first: 50 of the 61 entries, and the rest said as a count, with no paging.
    await expect(library.locator('[data-library-entry]')).toHaveCount(50)
    await expect(library.getByText('11 more, narrow the search')).toBeVisible()
    await expect(library.getByRole('button', { name: /next|more results/i })).toHaveCount(0)

    // Narrowed, it lists what matches, and says nothing of more.
    const search = library.getByRole('searchbox', { name: 'Search Stock of Example' })
    await search.fill('flat')
    await expect(library.locator('[data-library-entry]')).toHaveCount(1)
    await expect(library.getByText('narrow the search')).toHaveCount(0)
    const sheet = library.locator('[data-library-entry="sheet"]')
    await expect(sheet.getByText('Sheet', { exact: true })).toBeVisible()

    // Its picture is the toolkit's drawing, an <img> and never inline.
    const picture = sheet.locator('img.shelf-preview-img')
    await expect(picture).toBeVisible()
    expect(await picture.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)

    // How to use it, in the pane once the entry is chosen: the words, with the parameters; no project is open, so it
    // cannot be used in an item.
    await sheet.click()
    await expect(pane.getByText('width, in millimetres, 10 to 500')).toBeVisible()
    await expect(pane.getByText('Open a project to use it in one of its items.')).toBeVisible()
    await expect(pane.getByRole('button', { name: /^Use in / })).toHaveCount(0)

    await search.fill('no such thing')
    await expect(library.getByText('No entry matches "no such thing".')).toBeVisible()

    // The rail runs downwards, and Ctrl with a number goes to a place from anywhere.
    await room.getByRole('tab', { name: 'Stock of Example' }).focus()
    await page.keyboard.press('ArrowUp')
    await expect(room.getByRole('tab', { name: /^Shelf/ })).toBeFocused()
    await expect(stock(page)).toHaveCount(0)
    await page.keyboard.press('ControlOrMeta+2')
    await expect(search).toBeFocused()
    // Its words are still there.
    await expect(search).toHaveValue('no such thing')
  } finally {
    await app.close()
  }
})

test('"Use in <item>" puts the host\'s sentence in the chat\'s box, and sends and writes nothing; the agent reads the library with its tool', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_EXAMPLE_LIBRARY_ENTRIES: '60' } })
  try {
    await newItem(page, 'todo')
    await expect(page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true })).toBeVisible()
    await newSession(page)

    await page.getByRole('button', { name: 'Shelf', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Shelf', exact: true })
    await drawer.getByRole('tab', { name: 'Stock of Example' }).click()
    const library = drawer.getByRole('region', { name: 'Library Stock of Example' })
    await library.getByRole('searchbox', { name: 'Search Stock of Example' }).fill('flat')
    const sheet = library.locator('[data-library-entry="sheet"]')
    await expect(sheet).toBeVisible()
    // The chosen row opens its leaf beside the drawer, to how it is used, and the items are its buttons.
    await sheet.locator('.shelf-row-choose').click()
    const leaf = drawer.locator('.shelf-leaf')
    await expect(leaf.getByText('width, in millimetres, 10 to 500')).toBeVisible()
    await expect(sheet.locator('.shelf-row-choose')).toHaveAttribute('aria-expanded', 'true')
    await expect(leaf.getByRole('group', { name: 'Use Sheet in' })).toBeVisible()

    const before = tree(dir)
    await leaf.getByRole('button', { name: 'Use in todo', exact: true }).click()
    // It wrote into the chat's box, which the drawer covered: the drawer is put away, and the keys are in the box.
    await expect(drawer).toHaveCount(0)
    await expect(composer(page)).toBeFocused()
    // The host's own sentence first, then the toolkit's `use`, in the box, with nothing sent.
    const box = composer(page)
    await expect(box).toHaveValue(/^In todo, use "Sheet" \(sheet\) from the Stock library of Example\. Make a sheet of the library at the width and height asked/)
    expect((await box.inputValue()).length).toBeLessThanOrEqual(2000)
    await expect(screen(page).locator('.chat-user')).toHaveCount(0)
    expect(tree(dir)).toEqual(before)
    expect(readFileSync(join(dir, 'todo', 'note.md'), 'utf8')).toBe('# todo\n')

    // The agent's tool: lists, searches with the same limit, and describes.
    const tool = await calls(app, page)
    expect(said(await tool('library', {}))).toContain('- example/stock: Stock, of Example. Ready.')
    const found = await tool('library', { toolkit: 'example', query: 'strip' })
    expect(found.isError).toBeFalsy()
    expect(said(found).split('\n').filter((line) => line.startsWith('- '))).toHaveLength(50)
    expect(said(found)).toMatch(/10 more, narrow the search\.$/)
    const narrowed = await tool('library', { toolkit: 'example', library: 'stock', query: 'flat' })
    expect(said(narrowed)).toMatch(/^- sheet: Sheet \[Stock\]\. A flat rectangle/)
    const described = await tool('library', { toolkit: 'example', entry: 'sheet' })
    expect(said(described)).toContain('width, in millimetres, 10 to 500')
    expect(said(described)).toContain('How to use it: Make a sheet of the library')
    const gone = await tool('library', { toolkit: 'example', entry: 'nothing' })
    expect(gone.isError).toBe(true)
    expect(said(await tool('library', { toolkit: 'nobody', query: 'a' }))).toContain('nobody has no library')
  } finally {
    await app.close()
  }
})
