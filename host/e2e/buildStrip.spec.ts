// The strip of builds at the foot of an item's page, in the real window: one line until it is pressed, with a sentence
// about the newest build and a bar for each of the last; open, a table of every build with who made it and what changed,
// the newest in sight at the top, reached by the keys, its Compare and Go back, and whether it is open kept for this
// computer. With the fixture toolkit whose items build by copying a file (`pnpm build`
// first) and the stand-in agent: never the real claude. The window is never shown, and no screenshot is taken.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/copy')

/** The numbers of `box`'s builds on disk. */
function numbers(dir: string): number[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as { number: number }).number)
  } catch {
    return []
  }
}

const itemPage = (page: Page): Locator => page.getByRole('region', { name: 'Item box' })
const strip = (page: Page): Locator => itemPage(page).getByRole('region', { name: 'Build history of box' })
const toggle = (page: Page): Locator => strip(page).getByRole('button', { name: 'Build history of box' })
const table = (page: Page): Locator => strip(page).getByRole('table', { name: 'The history of box, newest first' })
/** A row for each build, the newest first. */
const builds = (page: Page): Locator => table(page).locator('tr.build-row')
const bars = (page: Page): Locator => strip(page).locator('.build-trail-bar')
const openBox = (page: Page): Promise<void> => page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'box', exact: true }).click()
/** How far the table is scrolled down, whether it has more than it shows, and how far it runs past its sides. */
const scrolled = (page: Page): Promise<{ down: number; over: boolean; aside: number }> =>
  strip(page)
    .locator('.build-strip-body')
    .evaluate((el) => ({ down: Math.round(el.scrollTop), over: el.scrollHeight > el.clientHeight, aside: el.scrollWidth - el.clientWidth }))

test("an item's page has its builds at its foot: one line until pressed, then a table of them with who made each, what changed, Compare and Go back", async () => {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'copy'), { recursive: true })
  const dir = tempProject()
  const source = join(dir, 'box', 'source.txt')
  mkdirSync(join(dir, 'box'))
  writeFileSync(source, 'first')
  const item = { id: 'box', toolkit: 'copy', kind: 'copy', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['copy'], items: [item], links: [] }))
  const env = { MOLDA_TOOLKITS: toolkits, MOLDA_TEST_SIZE: '1280x800' }

  const first = await launch({ agent: true, project: dir, env })
  const { page, config } = first
  try {
    await expect.poll(() => numbers(dir)).toEqual([1])
    await openBox(page)

    // One line, which says the newest, and moves with the builds, its bars too.
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(table(page)).toHaveCount(0)
    await expect(strip(page)).toContainText('#1 ok')
    await expect(strip(page)).toContainText('when the project opened.')
    await expect(bars(page)).toHaveCount(1)
    expect((await strip(page).boundingBox())!.height).toBeLessThan(40)
    writeFileSync(source, 'second')
    await expect(strip(page)).toContainText('#2 ok')
    await expect(strip(page)).toContainText('a file changed outside. Changed source.txt.')
    await expect(bars(page)).toHaveCount(2)
    // The bars are at the right of the sentence.
    const [said, trail] = await Promise.all([strip(page).locator('.build-strip-newest').boundingBox(), strip(page).locator('.build-trail').boundingBox()])
    expect(trail!.x).toBeGreaterThanOrEqual(said!.x + said!.width)

    await newSession(page)
    for (let n = 3; n <= 7; n++) {
      await turn(page, `write box/source.txt text ${n}`)
      await expect.poll(() => numbers(dir)).toContain(n)
    }

    // Opened by the keys. The newest is at the top and in sight, with more than fits under it, and the line stays.
    await toggle(page).focus()
    await page.keyboard.press('Enter')
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true')
    await expect(strip(page).locator('.build-strip-head')).toHaveText('#7 ok')
    const rows = builds(page)
    await expect(rows).toHaveCount(7)
    await expect(bars(page)).toHaveCount(7)
    await expect(table(page).getByRole('rowheader', { name: 'Today' })).toBeVisible()
    await expect(rows.first()).toContainText('#7')
    await expect(rows.last()).toContainText('#1')
    await expect(rows.first()).toContainText('Claude, prompt 5: write box/source.txt text 7')
    await expect(rows.first().getByRole('cell').nth(3)).toHaveText('source.txt')
    await expect.poll(() => scrolled(page)).toEqual({ down: 0, over: true, aside: 0 })
    // At the foot, in a window of 800: the view keeps most of the page.
    const [pageBox, stripBox, viewBox] = await Promise.all([itemPage(page).boundingBox(), strip(page).boundingBox(), itemPage(page).getByRole('tabpanel').boundingBox()])
    expect(Math.round(stripBox!.y + stripBox!.height)).toBe(Math.round(pageBox!.y + pageBox!.height))
    expect(stripBox!.height).toBeLessThan(260)
    expect(viewBox!.height).toBeGreaterThan(350)

    // The newest row takes the focus after the line, then what it offers. The keys walk the rows and bring them into
    // sight.
    await page.keyboard.press('Tab')
    await expect(rows.first()).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(rows.first().getByRole('button', { name: 'Compare #7 with #6' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press('End')
    await expect(rows.last()).toBeFocused()
    await expect(rows.last()).toBeInViewport({ ratio: 0.9 })
    await expect.poll(async () => (await scrolled(page)).down).toBeGreaterThan(0)
    // G asks to go back to the row's build.
    await page.keyboard.press('g')
    await expect(page.getByRole('alertdialog', { name: 'Go back to #1' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await rows.last().focus()
    await page.keyboard.press('Home')
    await expect(rows.first()).toBeFocused()
    await expect(rows.first()).toBeInViewport({ ratio: 0.9 })

    // Escape folds it, with the focus back on its line, which opens it again.
    await page.keyboard.press('Escape')
    await expect(table(page)).toHaveCount(0)
    await expect(toggle(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(7)

    // A new build lands at the top and is brought into sight.
    await strip(page).locator('.build-strip-body').evaluate((el) => (el.scrollTop = el.scrollHeight))
    writeFileSync(source, 'eighth')
    await expect(rows).toHaveCount(8)
    await expect(rows.first()).toContainText('a file changed outside')
    await expect.poll(() => scrolled(page)).toEqual({ down: 0, over: true, aside: 0 })

    await expect.poll(() => (JSON.parse(readFileSync(config, 'utf8')) as { openStrips?: string[] }).openStrips).toEqual(['copy/copy'])

    // Go back from a row, after the same question as the Map's.
    await table(page).getByRole('button', { name: 'Go back to #1', exact: true }).click()
    const question = page.getByRole('alertdialog', { name: 'Go back to #1' })
    await expect(question.getByRole('list', { name: 'Files written back' })).toHaveText('source.txt')
    await question.getByRole('button', { name: 'Go back', exact: true }).click()
    await expect(question).toHaveCount(0)
    await expect(rows).toHaveCount(9)
    await expect(rows.first()).toContainText('went back to #1')

    // Compare of a row takes it and the good one before it, by its key too.
    await rows.first().focus()
    await page.keyboard.press('c')
    await expect(page.getByRole('region', { name: 'Compare box' }).getByRole('region', { name: 'Build #9' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Compare box' }).getByRole('region', { name: 'Build #8' })).toBeVisible()
  } finally {
    await first.app.close()
  }

  // Open still at the next start, and folded by a press, which the config then says nothing of. In the smallest window
  // with a wide chat the page is narrow, and each build folds back to a row of its own, with nothing past the sides.
  writeFileSync(config, JSON.stringify({ ...(JSON.parse(readFileSync(config, 'utf8')) as object), chatWidth: 480 }))
  const next = await launch({ project: dir, config, env: { ...env, MOLDA_TEST_SIZE: '1120x700' } })
  try {
    await openBox(next.page)
    await expect(toggle(next.page)).toHaveAttribute('aria-expanded', 'true')
    await expect(builds(next.page).first()).toContainText('went back to #1')
    await expect(table(next.page).locator('thead')).toBeHidden()
    expect((await scrolled(next.page)).aside).toBe(0)
    await toggle(next.page).click()
    await expect(table(next.page)).toHaveCount(0)
    await expect.poll(() => 'openStrips' in (JSON.parse(readFileSync(config, 'utf8')) as object)).toBe(false)
    // A folded row still has its own Compare.
    await toggle(next.page).click()
    await builds(next.page).nth(1).getByRole('button', { name: 'Compare #8 with #7' }).click()
    await expect(next.page.getByRole('region', { name: 'Compare box' }).getByRole('region', { name: 'Build #7' })).toBeVisible()
  } finally {
    await next.app.close()
  }
})
