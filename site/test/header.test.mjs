// The header is in one place on every page of the site: measured in a headless Chromium, every page against the home
// page. With scrollbars drawn (`browser.mjs`), one that came and went with a page's length would move it too.
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { launch, open } from './browser.mjs'
import { stayed } from './pages.mjs'

const WIDTHS = [
  [390, 844],
  [1280, 800],
  [1440, 900],
  [1670, 940],
  [1920, 1080],
  // Taller than the shortest pages, which then have nothing to scroll.
  [1920, 2400]
]
/** The frame's content, and the gutters of a wide and of a narrow window, as `styles/base.css` has them. */
const FRAME = 1520
const gutterAt = (width, page) => (width > 920 ? Math.min(72, Math.max(44, page * 0.04)) : 16)

const { browser, skip } = await launch()

describe('the header', { skip }, () => {
  after(() => browser?.close())

  async function measure(url, width, height) {
    const page = await open(browser, url, { width, height, reducedMotion: 'reduce' })
    const found = await page.evaluate(() => {
      const box = (node) => {
        const { top, left, right, width, height } = node.getBoundingClientRect()
        return { top, left, right, width, height }
      }
      const header = document.querySelector('body > header')
      const style = getComputedStyle(header)
      const shown = [...header.querySelectorAll('nav a')].filter((link) => link.getClientRects().length > 0)
      return {
        page: document.documentElement.clientWidth,
        boxes: { header: box(header), logo: box(header.querySelector('.brand')), 'last link': box(shown.at(-1)) },
        frame: { left: box(header).left + parseFloat(style.paddingLeft), right: box(header).right - parseFloat(style.paddingRight) }
      }
    })
    await page.close()
    return found
  }

  for (const [width, height] of WIDTHS) {
    test(`at ${width} by ${height}, it is in the same place on every page`, async () => {
      const home = await measure('/', width, height)
      const near = (a, b) => Math.abs(a - b) <= 0.5
      const gutter = Math.max(gutterAt(width, home.page), (home.page - FRAME) / 2)
      assert(near(home.boxes.logo.left, gutter), `the logo is at ${home.boxes.logo.left}, not ${gutter}`)
      assert(near(home.frame.right, home.page - gutter), `the frame ends at ${home.frame.right}, not ${home.page - gutter}`)
      // In a narrow window the links wrap under the logo and begin at the left.
      if (width > 920) assert(near(home.boxes['last link'].right, home.frame.right), 'the last link does not end where the frame does')

      const elsewhere = []
      for (const { url } of stayed()) {
        const found = await measure(url, width, height)
        for (const [name, box] of Object.entries(found.boxes)) {
          // The last link is the same one everywhere, so its whole box is held as the others' are.
          const off = Object.keys(box).filter((side) => !near(box[side], home.boxes[name][side]))
          if (off.length) elsewhere.push(`${url} ${name}: ${off.map((side) => `${side} ${box[side].toFixed(1)}, on / ${home.boxes[name][side].toFixed(1)}`).join('; ')}`)
        }
      }
      assert.deepEqual(elsewhere, [])
    })
  }
})
