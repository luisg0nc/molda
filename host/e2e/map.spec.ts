// The Map with many things on it, in the real app with the example toolkit (`pnpm build` first): the board's zoom and
// pan, its short form far out, the keys, and what a project keeps of its zoom. The window is never shown, and no
// screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { launch, tempProject } from './launch'
import { misplaced, smallWords } from './mapHelpers'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

/** Ten notes, one of a toolkit that is not here, and links that make four columns with two joined to nothing. */
function largeProject(): string {
  const dir = tempProject()
  const ids = ['base', 'plate', 'motor', 'gear', 'cover', 'knob', 'sensor', 'bracket', 'spare-a', 'spare-b']
  for (const id of ids) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ids.map((id) => ({ id, toolkit: id === 'spare-b' ? 'nothere' : 'example', kind: 'note', folder: id, frame: ORIGIN }))
  const links = [
    ['plate', 'base', 'sits on'],
    ['motor', 'plate', 'bolts to'],
    ['gear', 'motor', 'turns on'],
    ['cover', 'plate', 'tops'],
    ['knob', 'gear', 'drives'],
    ['sensor', 'base', 'is held by'],
    ['bracket', 'base', 'stiffens']
  ].map(([a, b, says], n) => ({ id: `link-${n}`, a, b, says }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links }))
  return dir
}

const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const boardOf = (page: Page): Locator => mapOf(page).getByRole('group', { name: /^The board\./ })
const zoomOf = (page: Page): Locator => mapOf(page).getByRole('group', { name: 'Zoom' })
const percent = async (page: Page): Promise<number> => parseInt(await zoomOf(page).locator('output').innerText(), 10)
/** Where a card is on the screen. */
const at = async (page: Page, id: string): Promise<{ x: number; y: number; width: number }> => (await mapOf(page).locator(`li[data-item="${id}"]`).boundingBox())!
/** Where every card and tag is on the board itself, whatever the view. */
const places = (page: Page): Promise<string[]> =>
  mapOf(page).locator('li.map-item, .map-link').evaluateAll((all) => all.map((one) => `${(one as HTMLElement).style.left} ${(one as HTMLElement).style.top}`))

/** Whether a box is wholly inside the board's. */
const inSight = async (page: Page, one: Locator): Promise<boolean> => {
  const [inner, outer] = [(await one.boundingBox())!, (await boardOf(page).boundingBox())!]
  return inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1
}

/** A point of the board's ground, with no card or tag under it. */
const ground = (page: Page): Promise<{ x: number; y: number }> =>
  boardOf(page).evaluate((board) => {
    const box = board.getBoundingClientRect()
    for (let y = box.top + 8; y < box.bottom - 60; y += 20) {
      for (let x = box.left + 8; x < box.right - 8; x += 20) {
        const under = document.elementFromPoint(x, y)
        if (under === board) return { x, y }
      }
    }
    throw new Error('the board has no ground in sight')
  })

test('with nothing joined the cards lie in rows as wide as the board, and a link brings the side column and its heading', async () => {
  const dir = largeProject()
  const file = join(dir, 'molda.json')
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as object), links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    const map = mapOf(page)
    await expect(map.locator('li.map-item')).toHaveCount(10)
    const heading = map.getByRole('heading', { name: 'Not joined to anything' })
    await expect(heading).toHaveCount(0)
    /** How many cards stand in the first row, and how many more the board has room for. */
    const firstRow = () =>
      boardOf(page).evaluate((board) => {
        const boxes = Array.from(board.querySelectorAll('li.map-item'), (card) => card.getBoundingClientRect())
        const top = Math.min(...boxes.map((box) => box.top))
        const row = boxes.filter((box) => Math.abs(box.top - top) < 2)
        const whole = board.getBoundingClientRect()
        const inside = row.every((box) => box.left >= whole.left && box.right <= whole.right)
        // A card and the room beside it are 312 px, and 48 px are kept round the rows.
        return { cards: row.length, inside, most: Math.floor(board.clientWidth / 312) }
      })
    await expect.poll(async () => (await firstRow()).cards).toBeGreaterThan(1)
    const row = await firstRow()
    expect(row).toEqual({ cards: row.most, inside: true, most: row.most })

    const id = await page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
    await page.evaluate((project) => window.molda.links.add(project, { a: 'plate', b: 'base', says: 'sits on' }), id)
    await expect(heading).toBeAttached()
    await expect.poll(() => misplaced(map)).toEqual([])
  } finally {
    await app.close()
  }
})

test('a project opens at the zoom kept for it on this computer, which is not in the project', async () => {
  const dir = largeProject()
  const first = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  const kept = (): number | undefined => (JSON.parse(readFileSync(first.config, 'utf8')) as { projects: Array<{ dir: string; zoom?: number }> }).projects.find((one) => one.dir === dir)?.zoom
  try {
    await expect(mapOf(first.page).locator('li.map-item')).toHaveCount(10)
    expect(await percent(first.page)).toBe(100)
    await zoomOf(first.page).getByRole('button', { name: 'Zoom out' }).click()
    await zoomOf(first.page).getByRole('button', { name: 'Zoom out' }).click()
    await expect.poll(kept).toBeCloseTo(1 / 1.44, 6)
    expect(readFileSync(join(dir, 'molda.json'), 'utf8')).not.toContain('zoom')
  } finally {
    await first.app.close()
  }
  const again = await launch({ project: dir, config: first.config, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    // It opens at the zoom left, in the short form that zoom takes, with every card where a measured one stands.
    await expect.poll(() => percent(again.page)).toBe(69)
    await expect(boardOf(again.page)).toHaveAttribute('data-far', 'true')
    await expect.poll(() => misplaced(mapOf(again.page))).toEqual([])
    await zoomOf(again.page).getByRole('button', { name: '100 %' }).click()
    await expect.poll(kept).toBeUndefined()
  } finally {
    await again.app.close()
  }
})

test('the board zooms and pans by the pointer and the keys, takes its short form far out with no word under 10 px, and brings what the keys go to into sight', async () => {
  const { app, page } = await launch({ project: largeProject(), env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const map = mapOf(page)
    const board = boardOf(page)
    await expect(map.locator('li.map-item')).toHaveCount(10)
    await expect(map.locator('.map-link')).toHaveCount(7)
    await expect(map.getByRole('heading', { name: 'Not joined to anything' })).toBeAttached()
    await expect.poll(() => misplaced(map)).toEqual([])
    // It opens at 100 %, in the full form, and nothing of a card is cut off.
    expect(await percent(page)).toBe(100)
    await expect(board).not.toHaveAttribute('data-far')
    expect(await smallWords(map)).toEqual([])
    expect(await map.locator('li.map-item').evaluateAll((all) => all.filter((one) => one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1).length)).toBe(0)
    const places100 = await places(page)

    // A drag on the ground pans, and what is under the pointer goes with it.
    const before = await at(page, 'base')
    const from = await ground(page)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 60, from.y + 30, { steps: 4 })
    await page.mouse.up()
    expect(await at(page, 'base')).toMatchObject({ x: before.x + 60, y: before.y + 30 })

    // A scroll moves the board; with Ctrl, as a pinch comes, it zooms at the pointer.
    await page.mouse.wheel(0, 40)
    await expect.poll(async () => Math.round((await at(page, 'base')).y)).toBe(Math.round(before.y + 30 - 40))
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -100)
    await expect.poll(() => percent(page)).toBeGreaterThan(100)
    await page.mouse.wheel(0, 2000)
    await page.mouse.wheel(0, 2000)
    await page.mouse.wheel(0, 2000)
    await page.mouse.wheel(0, 2000)
    await page.mouse.wheel(0, 2000)
    await expect.poll(() => percent(page)).toBe(20)
    await page.keyboard.up('Control')

    // At its least it is in the short form: each card keeps its name, kind, light and picture, and drops its rows.
    await expect(board).toHaveAttribute('data-far', 'true')
    const card = map.locator('li[data-item="plate"]')
    for (const kept of ['.map-item-name', '.molda-chip', '.map-state', '.map-pic']) await expect(card.locator(kept)).toBeVisible()
    await expect(card.locator('.map-facts')).toBeHidden()
    expect((await card.locator('.map-pic').boundingBox())!.height).toBeGreaterThan(0)
    expect(await smallWords(map)).toEqual([])
    // A tag's name is the same far as near, and nothing moved on the board.
    await expect(map.getByRole('button', { name: 'plate sits on base No checks on this link yet. Not checked yet' })).toBeVisible()
    expect(await places(page)).toEqual(places100)
    await expect.poll(() => misplaced(map)).toEqual([])

    // The corner's buttons.
    await zoomOf(page).getByRole('button', { name: '100 %' }).click()
    expect(await percent(page)).toBe(100)
    await zoomOf(page).getByRole('button', { name: 'Zoom out' }).click()
    // One step out is the last of the full form, its smallest words at 10 px; the next is the short one.
    expect(await percent(page)).toBe(83)
    await expect(board).not.toHaveAttribute('data-far')
    expect(await smallWords(map)).toEqual([])
    await zoomOf(page).getByRole('button', { name: 'Zoom out' }).click()
    expect(await percent(page)).toBe(69)
    await expect(board).toHaveAttribute('data-far', 'true')
    expect(await smallWords(map)).toEqual([])
    await zoomOf(page).getByRole('button', { name: 'Zoom in' }).click()
    await zoomOf(page).getByRole('button', { name: 'Zoom in' }).click()
    await expect(board).not.toHaveAttribute('data-far')
    await expect(zoomOf(page).getByRole('button', { name: '100 %' })).toHaveAttribute('aria-pressed', 'true')
    await zoomOf(page).getByRole('button', { name: 'Fit all' }).click()
    expect(await percent(page)).toBeLessThan(100)
    for (const id of ['base', 'knob', 'spare-b']) expect(await inSight(page, map.locator(`li[data-item="${id}"]`))).toBe(true)
    expect(await smallWords(map)).toEqual([])

    // The keys, with the focus on the board.
    await board.focus()
    await page.keyboard.press('0')
    expect(await percent(page)).toBe(100)
    await page.keyboard.press('-')
    expect(await percent(page)).toBe(83)
    await page.keyboard.press('Shift+Equal')
    expect(await percent(page)).toBe(100)
    const still = await at(page, 'base')
    await page.keyboard.press('ArrowRight')
    expect((await at(page, 'base')).x).toBeLessThan(still.x)
    await page.keyboard.press('ArrowLeft')
    expect((await at(page, 'base')).x).toBe(still.x)
    await page.keyboard.press('1')
    expect(await percent(page)).toBeLessThan(100)
    await page.keyboard.press('0')

    // A card pointed at lights its cables and what they reach, by weight and in ink; the rest goes quiet.
    const jackets = (lit: boolean) => map.locator(`.molda-cable${lit ? '[data-lit]' : ':not([data-lit])'} .molda-cable-jacket`).first().evaluate((one) => [getComputedStyle(one).strokeWidth, getComputedStyle(one.parentElement!).opacity])
    await zoomOf(page).getByRole('button', { name: 'Fit all' }).click()
    await map.locator('li[data-item="motor"] .map-pic').hover()
    await expect(map.locator('li.map-item[data-lit]')).toHaveCount(3)
    await expect(map.locator('li.map-item[data-lit="source"]')).toHaveAttribute('data-item', 'motor')
    await expect(map.locator('.map-link[data-lit]')).toHaveCount(2)
    await expect(map.locator('.molda-cable[data-lit]')).toHaveCount(4)
    // Not checked: its thin dashed run is thicker lit.
    await expect.poll(() => jackets(true)).toEqual(['7px', '1'])
    await expect.poll(() => jackets(false)).toEqual(['5px', '0.16'])
    await expect.poll(() => map.locator('li[data-item="base"]').evaluate((one) => getComputedStyle(one).opacity)).toBe('0.34')
    // A tag pointed at lights its two cables and its two cards.
    await map.locator('.map-link[data-link="link-0"]').hover()
    await expect(map.locator('li.map-item[data-lit]')).toHaveCount(2)
    await expect(map.locator('.molda-cable[data-lit]')).toHaveCount(2)
    const on = await ground(page)
    await page.mouse.move(on.x, on.y)
    await expect(map.locator('[data-lit]')).toHaveCount(0)
    // The same with the keys, and a click lights nothing that stays.
    await board.focus()
    await page.keyboard.press('Tab')
    await expect(map.locator('li.map-item[data-lit="source"]')).toHaveCount(1)
    await board.focus()
    await expect(map.locator('[data-lit]')).toHaveCount(0)
    await page.keyboard.press('0')

    // Tab goes through every card, by column then down, then the ghost card and every tag, and each comes into sight.
    await board.focus()
    const reached: string[] = []
    for (let n = 0; n < 80; n++) {
      await page.keyboard.press('Tab')
      const where = await page.evaluate(() => {
        const box = document.activeElement?.closest<HTMLElement>('.map-item, .map-link, .map-ghost')
        return box ? (box.dataset.item ?? box.dataset.link ?? 'the ghost card') : null
      })
      if (where === null) break
      if (reached.at(-1) !== where) reached.push(where)
      await expect.poll(() => inSight(page, page.locator(':focus')), { message: `focus in ${where}` }).toBe(true)
    }
    const order = await map.locator('li.map-item, .map-link, .map-ghost').evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.item ?? (one as HTMLElement).dataset.link ?? 'the ghost card'))
    expect(reached).toEqual(order)
    expect(reached[(await map.locator('li.map-item').count())]).toBe('the ghost card')
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})
