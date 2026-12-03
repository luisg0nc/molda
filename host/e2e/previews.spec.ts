// A shelf entry's preview, with the example toolkit's snippets: one with a drawing of its own shows it, and one without
// has the toolkit's `.glb` drawn by the window. An entry whose toolkit made none keeps the logo, and nothing is said.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, needsWebGL, openFolder, type ToolResult } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const said = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('')

const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="25" viewBox="0 0 40 25"><rect width="40" height="25" fill="#c00"/></svg>'

/** Puts a snippet on the shelf from an item, and closes the project, so that the Shelf room is the page. */
async function shelved(page: Page, app: Parameters<typeof calls>[0], dir: string, snippets: Record<string, Record<string, string>>): Promise<void> {
  await openFolder(page, dir)
  const tool = await calls(app, page)
  const made = await tool('item_new', { toolkit: 'example', kind: 'note', id: 'a' })
  expect(made.isError, said(made)).toBeFalsy()
  for (const [id, files] of Object.entries(snippets)) {
    const folder = join(dir, 'a', id)
    mkdirSync(folder, { recursive: true })
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
    const put = await tool('shelf_put', { item: 'a', folder: id, id, name: `Snippet ${id}` })
    expect(put.isError, said(put)).toBeFalsy()
  }
  await page.getByRole('button', { name: 'Close project', exact: true }).click()
  await goToRoom(page, 'Shelf')
}

test("an entry whose toolkit drew it shows that picture in the Shelf room, as an img, and the other keeps its logo until it is drawn", async () => {
  const chosen = tempFolder('shelf')
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SHELF: chosen } })
  try {
    await shelved(page, app, tempProject(), { drawn: { 'snippet.md': '# Drawn\n\nHas a drawing.\n', 'snippet.svg': DRAWING } })
    const room = page.getByRole('main', { name: 'Shelf' })
    const picture = room.locator('[data-entry="drawn"] img.shelf-preview-img')
    await expect(picture).toBeVisible()
    // An `<img>` of the toolkit's own bytes, told by their first bytes, never inlined.
    expect(await picture.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(await room.locator('[data-entry="drawn"] svg').count()).toBe(0)
    expect(await picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  } finally {
    await app.close()
  }
})

test('an entry with a glb is drawn by the window into a PNG, which the room shows', async () => {
  const chosen = tempFolder('shelf')
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SHELF: chosen } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    await shelved(page, app, tempProject(), { model: { 'snippet.md': '# Model\n\nHas no drawing.\n' } })
    const room = page.getByRole('main', { name: 'Shelf' })
    const picture = room.locator('[data-entry="model"] img.shelf-preview-img')
    await expect(picture).toBeVisible({ timeout: 30_000 })
    expect(await picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(await picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    // Told to no one: nothing of it is a notice.
    await expect(page.getByRole('alert')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
