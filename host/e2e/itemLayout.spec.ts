// The workspace pages at the sizes the layout was drawn for: at 1280x800 the Map, an item's page and the Assembly do not
// scroll and "Applies here" is a rail; wider, it is a column. And the scene's ground follows the theme. `pnpm build`
// first. The window is never shown, and no screenshot is taken: the specs ask the page for its sizes.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, tempProject } from './launch'

function projectOfNotes(): string {
  const dir = tempProject()
  for (const id of ['todo', 'ideas']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
  }
  const items = ['todo', 'ideas'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const width = async (of: Locator): Promise<number> => Math.round((await of.boundingBox())!.width)

/** What of the window, the project's page and the page that is open has more in it than it shows, by name. */
const scrolling = (open: Locator): Promise<string[]> =>
  open.evaluate((el) => {
    const looked: Array<[string, Element | null]> = [
      ['window', document.scrollingElement],
      ['project screen', document.querySelector('.project-screen')],
      ['project page', document.querySelector('.project-page')],
      ['open page', el],
      ['item body', el.querySelector('.item-page-body')]
    ]
    return looked.flatMap(([name, one]) => (one && (one.scrollHeight > one.clientHeight || one.scrollWidth > one.clientWidth) ? [name] : []))
  })

const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })

test('at 1280x800 the workspace pages do not scroll, and "Applies here" is a 56 px rail that opens to 248 px', async () => {
  const { app, page } = await launch({ project: projectOfNotes(), env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([1280, 800])
    await expect(mapOf(page).getByRole('button', { name: 'todo', exact: true })).toBeVisible()
    expect(await scrolling(mapOf(page))).toEqual([])
    expect(await width(page.locator('.project-chat'))).toBe(330)

    await mapOf(page).getByRole('button', { name: 'todo', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item todo' })
    const applies = item.getByRole('complementary', { name: /^Applies to / })
    await expect(item.getByRole('complementary', { name: 'Panels' })).toBeVisible()
    expect(await width(applies)).toBe(56)
    expect(await width(item.getByRole('complementary', { name: 'Panels' }))).toBe(208)
    expect(await scrolling(item)).toEqual([])
    await expect(applies.getByRole('heading', { name: /^Applies to / })).toHaveCount(0)

    // An icon of the rail opens it, and it stays open from item to item until the button by its heading folds it.
    await applies.getByRole('button', { name: /^Open what applies to / }).click()
    await expect(applies.getByRole('heading', { name: /^Applies to / })).toBeVisible()
    expect(await width(applies)).toBe(248)
    expect(await scrolling(item)).toEqual([])
    await item.getByRole('button', { name: 'Back to the map' }).click()
    await mapOf(page).getByRole('button', { name: 'ideas', exact: true }).click()
    const other = page.getByRole('region', { name: 'Item ideas' }).getByRole('complementary', { name: /^Applies to / })
    expect(await width(other)).toBe(248)
    await other.getByRole('button', { name: /^Fold what applies to / }).click()
    expect(await width(other)).toBe(56)

    await page.getByRole('button', { name: 'Back to the map' }).click()
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    expect(await scrolling(page.getByRole('region', { name: 'Assembly' }))).toEqual([])
  } finally {
    await app.close()
  }
})

test('at 1440x900 with the chat at its default, "Applies here" is a column, which a wider chat folds', async () => {
  const { app, page } = await launch({ project: projectOfNotes(), env: { MOLDA_TEST_SIZE: '1440x900' } })
  try {
    await mapOf(page).getByRole('button', { name: 'todo', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item todo' })
    const applies = item.getByRole('complementary', { name: /^Applies to / })
    await expect(applies.getByRole('heading', { name: /^Applies to / })).toBeVisible()
    expect(await width(applies)).toBe(276)
    expect(await width(item.getByRole('complementary', { name: 'Panels' }))).toBe(236)
    expect(await width(page.locator('.project-chat'))).toBe(372)
    await expect(applies.getByRole('button', { name: /^Fold what applies to / })).toHaveCount(1)
    expect(await scrolling(item)).toEqual([])

    // The window stays: the chat made wider takes the room, and the column folds.
    const handle = page.getByRole('separator', { name: 'Chat width' })
    await handle.focus()
    for (let n = 0; n < 3; n++) await page.keyboard.press('Shift+ArrowLeft')
    expect(await width(page.locator('.project-chat'))).toBe(564)
    expect(await width(applies)).toBe(56)
    expect(await scrolling(item)).toEqual([])
    await page.keyboard.press('Home')
    expect(await width(applies)).toBe(276)
  } finally {
    await app.close()
  }
})

test("the scene's ground is the theme's, and follows it as it changes", async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    // The driver otherwise holds the page's `prefers-color-scheme` at light.
    await page.emulateMedia({ colorScheme: null })
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect(page.locator('.scene-view')).toBeVisible()
    /** The scene's ground, and what --sunk is now, both as the page computes a colour. */
    const grounds = (): Promise<string[]> =>
      page.evaluate(() => {
        const probe = document.createElement('div')
        probe.style.background = 'var(--sunk)'
        document.body.append(probe)
        const token = getComputedStyle(probe).backgroundColor
        probe.remove()
        return [getComputedStyle(document.querySelector('.scene-view')!).backgroundColor, token]
      })
    const seen: string[] = []
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((one) => window.molda.theme.set(one), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      const [ground, token] = await grounds()
      expect(ground).toBe(token)
      seen.push(ground!)
    }
    expect(new Set(seen).size).toBe(2)
  } finally {
    await app.close()
  }
})
