// The bar's row of items with 30 of them, in the real window with the example toolkit (`pnpm build` first): the row
// never scrolls, what does not fit is behind one button with one dot, and the picker goes to any of them. The window
// is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { composer, newSession } from './helpers'
import { launch, tempProject } from './launch'

const IDS = Array.from({ length: 30 }, (_, i) => `item-${i + 1}`)

/** A project of notes in this order. Those `lost` are listed with no folder, which is a failure the bar shows. */
function projectOfNotes(ids: string[], lost: string[] = []): string {
  const dir = tempProject()
  for (const id of ids.filter((one) => !lost.includes(one))) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ids.map((id, n) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [n * 100, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const pages = (page: Page): Locator => page.getByRole('navigation', { name: 'Project' })
const more = (page: Page): Locator => pages(page).getByRole('button', { name: /^\d+ more/ })
const picker = (page: Page): Locator => page.getByRole('dialog', { name: 'Go to an item' })
const field = (page: Page): Locator => picker(page).getByRole('combobox', { name: 'Find an item' })

/** The ids of the items in the row, in the order they stand. */
const inRow = (page: Page): Promise<string[]> => pages(page).locator('.bar-page-item .num').allTextContents()

/** What is wrong with the row as it is laid out: it scrolls, or something of it is cut or past the window. */
const cut = (page: Page): Promise<string[]> =>
  pages(page).evaluate((nav) => {
    const wrong: string[] = []
    if (nav.scrollWidth > nav.clientWidth) wrong.push('the row scrolls')
    const room = nav.parentElement!.getBoundingClientRect()
    for (const one of Array.from(nav.querySelectorAll('a, button'))) {
      const box = one.getBoundingClientRect()
      if (box.left < room.left - 9 || box.right > room.right + 1) wrong.push(`${one.textContent} is cut`)
    }
    if (document.documentElement.scrollWidth > innerWidth) wrong.push('the window scrolls sideways')
    return wrong
  })

test('with 30 items the row holds those that fit, in their order, and one button for the rest with the worst of their states', async () => {
  const { app, page } = await launch({ project: projectOfNotes(IDS, ['item-28']), env: { MOLDA_TEST_SIZE: '1440x800' } })
  try {
    await expect(more(page)).toBeVisible()
    const row = await inRow(page)
    expect(row.length).toBeGreaterThanOrEqual(3)
    expect(row).toEqual(IDS.slice(0, row.length))
    await expect(more(page)).toContainText(`${IDS.length - row.length} more`)
    for (const name of ['Brief', 'Map', 'Assembly', 'Export']) await expect(pages(page).getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 })
    await expect.poll(() => cut(page)).toEqual([])
    // A failure behind the button is on it, in a shape and in words.
    await expect(more(page).locator('.bar-dot')).toHaveCount(1)
    await expect(more(page).locator('.bar-dot')).toHaveAttribute('data-tone', 'failed')
    await expect(more(page)).toHaveAccessibleName(`${IDS.length - row.length} more, 1 failed`)
  } finally {
    await app.close()
  }
})

test('the button and Ctrl+P open one picker, which goes to any of 30 items and leaves the one on show in the row', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes(IDS), env: { MOLDA_TEST_SIZE: '1440x800' } })
  try {
    await expect(more(page)).toBeVisible()
    const first = await inRow(page)

    await more(page).click()
    await expect(field(page)).toBeFocused()
    // All of them, each an option under the name and the words it has in the row; those behind the button first.
    const options = picker(page).getByRole('listbox', { name: 'Items' }).getByRole('option')
    await expect(options).toHaveCount(IDS.length)
    await expect(options.first()).toHaveAccessibleName(`Example ${IDS[first.length]}`)
    await expect(options.first()).toHaveAttribute('aria-selected', 'true')
    await expect(picker(page).getByRole('option', { name: 'Example item-1', exact: true })).toHaveAttribute('title', /^Note/)
    // It opens over the title bar, which drags the window: it must not.
    expect(await picker(page).evaluate((card) => getComputedStyle(card).getPropertyValue('-webkit-app-region'))).toBe('no-drag')
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect(more(page)).toBeFocused()

    await page.keyboard.press('ControlOrMeta+p')
    await field(page).fill('item-3')
    await expect(options).toHaveCount(2)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(picker(page)).toHaveCount(0)
    const on = pages(page).getByRole('link', { name: 'Example item-30', exact: true })
    await expect(on).toHaveAttribute('aria-current', 'page')
    await expect(on).toBeInViewport({ ratio: 0.9 })
    // It has the last place before the button, and the others are still the first ones, in order.
    const row = await inRow(page)
    expect(row.at(-1)).toBe('item-30')
    expect(row.slice(0, -1)).toEqual(IDS.slice(0, row.length - 1))
    await expect.poll(() => cut(page)).toEqual([])

    // Not while a prompt is written, nor in another field.
    await newSession(page)
    await composer(page).focus()
    await page.keyboard.press('ControlOrMeta+p')
    await expect(composer(page)).toBeFocused()
    await expect(picker(page)).toHaveCount(0)
    // From elsewhere in the project, and the same keys put it away.
    await composer(page).blur()
    await page.keyboard.press('ControlOrMeta+p')
    await expect(field(page)).toBeFocused()
    await page.keyboard.press('ControlOrMeta+p')
    await expect(picker(page)).toHaveCount(0)
    // A press beside it puts it away.
    await more(page).click()
    await page.locator('[data-region="status"]').click()
    await expect(picker(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('where fewer than three items fit, the row has the one on show and the button', async () => {
  const long = Array.from({ length: 5 }, (_, i) => `a-very-long-name-of-an-item-numbered-${i + 1}`)
  const { app, page } = await launch({ project: projectOfNotes(long), env: { MOLDA_TEST_SIZE: '1120x700' } })
  try {
    await expect(more(page)).toContainText('5 more')
    expect(await inRow(page)).toEqual([])
    await more(page).click()
    await picker(page).getByRole('option', { name: `Example ${long[3]}`, exact: true }).click()
    await expect.poll(() => inRow(page)).toEqual([long[3]])
    await expect(more(page)).toContainText('4 more')
    await expect.poll(() => cut(page)).toEqual([])
  } finally {
    await app.close()
  }
})
