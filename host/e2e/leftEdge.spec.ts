// At an ordinary window width nothing of the project's page is cut off on the left: the row at its top on the Map, the
// Assembly and an item's page each begins inside the window.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launch, tempProject } from './launch'

/** Where the first thing in a row begins, and what has been scrolled sideways above it, which would hide its start. */
const startOf = (page: Page, row: string) =>
  page.evaluate((selector) => {
    const first = document.querySelector(selector)!.firstElementChild!
    const scrolled: string[] = []
    for (let at: Element | null = first; at; at = at.parentElement) {
      if (at.scrollLeft !== 0) scrolled.push(`${at.tagName}.${at.className} ${at.scrollLeft}`)
    }
    return { left: Math.round(first.getBoundingClientRect().left), scrolled }
  }, row)

async function inside(page: Page, row: string): Promise<void> {
  await expect.poll(() => page.locator(row).count(), { message: row }).toBe(1)
  const { left, scrolled } = await startOf(page, row)
  expect(scrolled, row).toEqual([])
  expect(left, row).toBeGreaterThanOrEqual(0)
}

test('at 1280x800 the row at the top begins inside the window, on every page of a project', async () => {
  const project = tempProject()
  writeFileSync(
    join(project, 'molda.json'),
    JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example', 'torno', 'pino'], items: [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo' }], links: [] })
  )
  const { app, page } = await launch({ project, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    expect(await page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([1280, 800])
    const bar = page.getByRole('navigation', { name: 'Project' })

    await inside(page, '.map-top')

    await bar.getByRole('link', { name: 'Assembly' }).click()
    await inside(page, '.item-page-head')
    await inside(page, '.unplaced')

    await bar.getByRole('link', { name: 'todo' }).click()
    await inside(page, '.item-page-head')
  } finally {
    await app.close()
  }
})
