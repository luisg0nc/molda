// The Shelf room keeps one shape: whatever place is chosen, the shelf or a toolkit's library, the rail, the list and the
// pane stand where they stood and are as wide, across the window's width, and nothing of theirs goes past its edge, at
// the smallest window and at a wide one. The libraries are the example's, torno's and pino's, the engines' processes
// their stand-ins; the agent is never run, the window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, needsToolkits, openFolder, type ToolResult } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno', 'pino')

const TOOLKITS = resolve(__dirname, '../../toolkits')
const STAND_INS = {
  MOLDA_TORNO_KERNEL: join(TOOLKITS, 'torno/test/fake-kernel.mjs'),
  MOLDA_PINO_KERNEL: join(TOOLKITS, 'pino/test/fake-engine.mjs')
}
const said = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('')

/** Words with no place to break, as an address or a part number is. */
const UNBROKEN = 'x'.repeat(160)

/** One entry on the shelf, with a long name and a long line, and no project left open. */
async function shelved(page: Page, app: Parameters<typeof calls>[0]): Promise<void> {
  const dir = tempProject()
  await openFolder(page, dir)
  const tool = await calls(app, page)
  const made = await tool('item_new', { toolkit: 'example', kind: 'note', id: 'a' })
  expect(made.isError, said(made)).toBeFalsy()
  mkdirSync(join(dir, 'a', 'long'))
  writeFileSync(join(dir, 'a', 'long', 'snippet.md'), `# Long\n\nhttp://example.invalid/${UNBROKEN} ${'and it goes on, '.repeat(110)}\n`)
  // A drawing far larger than the frame it is shown in.
  writeFileSync(join(dir, 'a', 'long', 'snippet.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><rect width="1600" height="1000" fill="#c00"/></svg>')
  const put = await tool('shelf_put', { item: 'a', folder: 'long', id: 'long', name: `A snippet named ${'y'.repeat(60)}` })
  expect(put.isError, said(put)).toBeFalsy()
  await page.getByRole('button', { name: 'Close project', exact: true }).click()
  await goToRoom(page, 'Shelf')
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The boxes of the room's three columns, once they are held to the window: they fill it from side to side, no column
 * scrolls sideways, nothing in the rail or the pane reaches past its column, and the page itself never scrolls.
 */
async function columns(page: Page, where: string): Promise<{ rail: Box; list: Box; pane: Box }> {
  const found = await page.evaluate(() => {
    const parts = { rail: '.shelf-rail', list: '.shelf-middle', pane: '.shelf-pane' }
    const boxes: Record<string, Box> = {}
    const past: string[] = []
    for (const [name, selector] of Object.entries(parts)) {
      const column = document.querySelector<HTMLElement>(selector)!
      const { left, top, width, height, right } = column.getBoundingClientRect()
      boxes[name] = { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) }
      const scrolls = name === 'list' ? column.querySelector<HTMLElement>('.shelf-scroll')! : column
      if (scrolls.scrollWidth > scrolls.clientWidth) past.push(`${name} scrolls sideways: ${scrolls.scrollWidth} in ${scrolls.clientWidth}`)
      if (name === 'list') continue
      for (const one of column.querySelectorAll<HTMLElement>('*')) {
        const to = one.getBoundingClientRect().right
        if (to > right + 0.5) past.push(`${name}: ${one.tagName.toLowerCase()}.${one.className} reaches ${Math.round(to)}, past ${Math.round(right)}`)
      }
    }
    for (const picture of document.querySelectorAll<HTMLImageElement>('.shelf-room img.shelf-preview-img')) {
      const own = picture.getBoundingClientRect()
      const held = picture.parentElement!.getBoundingClientRect()
      if (own.left < held.left - 0.5 || own.top < held.top - 0.5 || own.right > held.right + 0.5 || own.bottom > held.bottom + 0.5) past.push(`a picture of ${Math.round(own.width)}x${Math.round(own.height)} leaves its frame of ${Math.round(held.width)}x${Math.round(held.height)}`)
    }
    const pageWide = document.documentElement.scrollWidth
    const room = document.querySelector<HTMLElement>('main.room')!
    if (pageWide > window.innerWidth) past.push(`the page is ${pageWide} wide`)
    if (room.scrollWidth > room.clientWidth || room.scrollHeight > room.clientHeight) past.push('the room itself scrolls')
    return { boxes: boxes as { rail: Box; list: Box; pane: Box }, past, window: { width: window.innerWidth, height: window.innerHeight } }
  })
  expect(found.past, where).toEqual([])
  const { rail, list, pane } = found.boxes
  expect(rail.left, `${where}: the rail is at the window's left edge`).toBe(0)
  expect(list.left, where).toBe(rail.width)
  expect(pane.left, where).toBe(list.left + list.width)
  expect(pane.left + pane.width, `${where}: the pane ends at the window's right edge`).toBe(found.window.width)
  for (const [name, box] of Object.entries(found.boxes)) expect(box.top + box.height, `${where}: the ${name} ends at the window's foot`).toBe(found.window.height)
  return found.boxes
}

// The wide size stays safely under a 1920x1080 screen, the one CI's E2E job runs on under xvfb: a window as large as the
// screen comes out a pixel short each way there.
for (const size of ['1120x700', '1900x1060']) {
  test(`at ${size} the rail, the list and the pane are where they were whatever place is chosen, and nothing goes past the window`, async () => {
    test.setTimeout(120_000)
    const { app, page } = await launch({
      env: { ...STAND_INS, MOLDA_TEST_SIZE: size, MOLDA_TEST_SHELF: tempFolder('shelf'), MOLDA_EXAMPLE_LIBRARY_LONG: '1' }
    })
    try {
      await shelved(page, app)
      expect(await page.evaluate(() => `${window.innerWidth}x${window.innerHeight}`)).toBe(size)
      const room = page.getByRole('main', { name: 'Shelf' })
      const pane = room.getByRole('complementary', { name: 'Chosen entry' })
      await expect(pane.getByRole('heading', { name: /^A snippet named / })).toBeVisible()
      await expect(pane.locator('img.shelf-preview-img')).toBeVisible({ timeout: 30_000 })
      const shelf = await columns(page, 'the shelf')

      for (const name of ['Stock of Example', 'KiCad libraries of pino', 'Standard parts of torno']) {
        await room.getByRole('tab', { name }).click()
        const library = room.getByRole('region', { name: `Library ${name}` })
        await expect(library.getByRole('button', { name: 'Open the list from its start' })).toBeVisible({ timeout: 60_000 })
        expect(await columns(page, `${name}, not searched`)).toEqual(shelf)
        await library.getByRole('button', { name: 'Open the list from its start' }).click()
        await library.locator('[data-library-entry]').first().click()
        await expect(pane.locator('.library-words')).toBeVisible({ timeout: 60_000 })
        expect(await columns(page, `${name}, an entry chosen`)).toEqual(shelf)
      }

      // A long "How to use it" is read by scrolling the pane, and nothing else moves.
      await room.getByRole('tab', { name: 'Stock of Example' }).click()
      await expect(pane.locator('.library-words')).toContainText('The last line of the long words.')
      const scrolled = await pane.evaluate((one) => {
        one.scrollTop = one.scrollHeight
        const words = one.querySelector('.library-words')!.getBoundingClientRect()
        return { by: one.scrollTop, wordsEnd: words.bottom, paneEnd: one.getBoundingClientRect().bottom, page: document.documentElement.scrollTop }
      })
      expect(scrolled.by).toBeGreaterThan(0)
      expect(scrolled.wordsEnd).toBeLessThanOrEqual(scrolled.paneEnd)
      expect(scrolled.page).toBe(0)
      expect(await columns(page, 'the long words, scrolled to their end')).toEqual(shelf)
    } finally {
      await app.close()
    }
  })
}
