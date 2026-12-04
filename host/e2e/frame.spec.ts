// The bar and the status line as they are laid out in the real window, measured: no picture is taken.
import { expect, test, type Page } from '@playwright/test'
import { goToRoom, openFolder, rooms } from './helpers'
import { launch, tempProject } from './launch'

const LONG = `a${'-very-long'.repeat(3)}-name-of-one`.slice(0, 40)
const IDS = [...Array.from({ length: 9 }, (_, i) => `item-number-${i + 1}`), LONG]

const bar = (page: Page) => page.locator('[data-region="title"]')
const pages = (page: Page) => page.getByRole('navigation', { name: 'Project' })

/** A Mac draws the window's controls itself, at the left, in the room the bar leaves them: the "traffic lights". */
const MAC = process.platform === 'darwin'
const LIGHTS_ROOM = 86

/** Whether the bar keeps its height, and everything at its right end is inside the window. */
async function fits(page: Page): Promise<void> {
  const box = (await bar(page).boundingBox())!
  expect(box.height).toBe(60)
  const width = await page.evaluate(() => innerWidth)
  for (const name of MAC ? [/^Theme: /] : [/^Theme: /, 'Close']) {
    const at = (await page.getByRole('button', { name, exact: true }).boundingBox())!
    expect(at.x + at.width).toBeLessThanOrEqual(width)
    expect(at.y + at.height).toBeLessThanOrEqual(box.height)
  }
  if (MAC) {
    for (const name of ['Minimize', 'Maximize', 'Restore', 'Close']) await expect(bar(page).getByRole('button', { name, exact: true })).toHaveCount(0)
    expect((await bar(page).locator('> :first-child').boundingBox())!.x).toBeGreaterThanOrEqual(LIGHTS_ROOM)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
}

test('the arrows go from room to room, the current one marked and focused', async () => {
  const { app, page } = await launch()
  try {
    await goToRoom(page, 'Projects')
    await rooms(page).first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.bar-room[aria-current="page"]')).toHaveText('Shelf')
    await expect(page.locator('.bar-room:focus')).toHaveText('Shelf')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.bar-room[aria-current="page"]')).toHaveText('Toolkits')
    await fits(page)
  } finally {
    await app.close()
  }
})

test('at 1280 by 800 ten items, one of 40 characters, stay in the bar’s row, the one on show in sight', async () => {
  const { app, page } = await launch({ env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([1280, 800])
    await openFolder(page, tempProject('a-project-with-a-long-name-of-its-own'))
    for (const id of IDS) {
      await page.evaluate(async (one) => window.molda.items.create((await window.molda.projects.current())!.id, { toolkit: 'example', kind: 'note', id: one }), id)
    }
    // The Map, the Assembly and Export stay, with the items there is room for; the last is behind the button.
    await expect(pages(page).getByRole('button', { name: /^\d+ more/ })).toBeVisible()
    const last = pages(page).getByRole('link', { name: `Example ${LONG}`, exact: true })
    await expect(last).toHaveCount(0)
    await fits(page)

    // An item's link is named by its toolkit too, whose logo stands beside the id. On show, it comes into the row.
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: LONG, exact: true }).click()
    await expect(last).toHaveAttribute('aria-current', 'page')
    await expect(pages(page).locator('[aria-current]')).toHaveCount(1)
    await expect(last).toBeInViewport({ ratio: 0.9 })
    await fits(page)

    await pages(page).getByRole('link', { name: 'Map', exact: true }).click()
    await expect(pages(page).getByRole('link', { name: 'Map', exact: true })).toBeInViewport({ ratio: 0.9 })
    expect((await page.locator('[data-region="status"]').boundingBox())!.height).toBe(34)
  } finally {
    await app.close()
  }
})
