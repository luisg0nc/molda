// The home page's layout at wide widths, measured in a headless Chromium: one centred frame with the header's gutters,
// the words a sensible way from the model, and headlines that break well round the mascot (`browser.mjs`).
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { extentOf, STILLS, VIEWS } from '../src/model/views.mjs'
import { launch, open } from './browser.mjs'
import { meshes } from './model-data.mjs'

const WIDTHS = [
  [1280, 720],
  [1280, 800],
  [1440, 900],
  [1670, 940],
  [1920, 1080]
]
/** The frame's content and the least gutter, as `styles/base.css` has them. */
const FRAME = 1520
const LEAST_GUTTER = 44
/** From a stop's words to its model, in pixels: room for the labels, and no empty band. */
const MODEL_GAP = { least: 40, most: 260 }
/** From a stop's column to its still picture's box, which has a margin of its own inside. */
const STILL_GAP = { least: 24, most: 64 }

const { browser, skip } = await launch()

describe('the home page’s layout', { skip }, () => {
  after(() => browser?.close())

  const home = (width, height, reducedMotion) => open(browser, '/', { width, height, reducedMotion })

  /** What is measured of the header, the canvas and each stop. */
  const measure = (page) =>
    page.evaluate(() => {
      const box = (node) => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect()
        return { left, right, top, bottom, width, height }
      }
      const drawn = (copy) => {
        const range = document.createRange()
        const found = [...copy.querySelectorAll('img, .btn, .legend, blockquote, .cols')].map(box)
        const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent.trim()) continue
          range.selectNodeContents(walker.currentNode)
          found.push(...range.getClientRects())
        }
        const seen = found.filter((one) => one.width > 0)
        return { left: Math.min(...seen.map((one) => one.left)), right: Math.max(...seen.map((one) => one.right)) }
      }
      const size = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)
      return {
        page: document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        brand: box(document.querySelector('.top .brand')),
        nav: box(document.querySelector('.top nav')),
        cue: box(document.querySelector('.cue')),
        canvas: box(document.querySelector('.viewport')),
        sizes: { h1: size('.first h1'), h2: size('[data-view="torno"] h2'), body: size('[data-view="torno"] .copy p') },
        stops: [...document.querySelectorAll('.chapter')].map((section) => {
          const still = section.querySelector('.still img')
          return {
            view: section.dataset.view,
            onRight: section.classList.contains('right'),
            section: box(section),
            copy: box(section.querySelector('.copy')),
            words: drawn(section.querySelector('.copy')),
            still: still && box(still)
          }
        })
      }
    })

  const near = (a, b, what) => assert(Math.abs(a - b) <= 1, `${what}: ${a.toFixed(1)} is not ${b.toFixed(1)}`)
  const within = (n, { least, most }, what) => assert(n >= least && n <= most, `${what} is ${Math.round(n)} px, not ${least} to ${most}`)
  const model = meshes()

  for (const [width, height] of WIDTHS) {
    test(`at ${width} by ${height}, the words stand in the header's frame`, async () => {
      const page = await home(width, height, 'reduce')
      const found = await measure(page)
      await page.close()
      assert.equal(found.overflow, 0, 'the page scrolls sideways')
      const gutter = found.brand.left
      assert(gutter >= LEAST_GUTTER, `the gutter is ${gutter} px`)
      near(found.page - found.nav.right, gutter, 'the header’s two gutters')
      assert(found.nav.right - gutter <= FRAME + 1, 'the frame is wider than its most')
      near(found.cue.right, found.nav.right, 'the cue’s right edge')
      for (const { view, onRight, section, copy } of found.stops) {
        if (view === 'done') {
          near((copy.left + copy.right) / 2, found.page / 2, 'the last stop’s middle')
          assert(copy.left >= gutter - 1 && copy.right <= found.nav.right + 1, 'the last stop is wider than the frame')
          continue
        }
        if (onRight) near(copy.right, found.nav.right, `${view}: the words’ right edge`)
        else near(copy.left, gutter, `${view}: the words’ left edge`)
        near((copy.top + copy.bottom) / 2, (section.top + section.bottom) / 2, `${view}: the words’ middle, up and down`)
        assert(copy.height <= height, `${view}: the words are taller than the window`)
      }
    })

    test(`at ${width} by ${height}, each model keeps its distance from the words`, async () => {
      const page = await home(width, height, 'reduce')
      const found = await measure(page)
      await page.close()
      for (const { view, onRight, copy, words, still } of found.stops.filter((one) => STILLS.includes(one.view))) {
        // The live model, as `stage.mjs` draws it on the canvas as the page lays it out.
        const reach = extentOf(VIEWS[view], model, found.canvas.width, found.canvas.height)
        const left = found.canvas.left + reach.left
        const right = found.canvas.left + reach.right
        within(onRight ? words.left - right : left - words.right, MODEL_GAP, `${view}: from the words to the model`)
        assert(left >= LEAST_GUTTER && right <= found.page - LEAST_GUTTER, `${view}: the model comes to the window's side`)
        // The still that stands there with no live model.
        within(onRight ? copy.left - still.right : still.left - copy.right, STILL_GAP, `${view}: from the words to the still`)
      }
    })
  }

  test('the type grows with the window', async () => {
    const sizes = []
    for (const width of [1280, 1440, 1670, 1920]) {
      const page = await home(width, 900, 'reduce')
      sizes.push((await measure(page)).sizes)
      await page.close()
    }
    for (const key of ['h1', 'h2', 'body']) {
      for (let i = 1; i < sizes.length; i++) assert(sizes[i][key] > sizes[i - 1][key], `${key} does not grow: ${sizes.map((one) => one[key]).join(', ')}`)
    }
    assert(sizes[0].body >= 19, `the body is ${sizes[0].body} px`)
  })

  for (const [mode, reducedMotion] of [['the drawing', 'no-preference'], ['the word', 'reduce']]) {
    test(`each toolkit's headline breaks well round ${mode}`, async () => {
      for (const [width, height] of [...WIDTHS, [1000, 800], [390, 844]]) {
        const page = await home(width, height, reducedMotion)
        if (reducedMotion === 'no-preference') await page.waitForSelector('.mascot-on')
        const headlines = await page.evaluate(() =>
          [...document.querySelectorAll('.chapter h2')]
            .filter((h2) => h2.querySelector('[data-mascot]'))
            .map((h2) => {
              // Every word as drawn, and the mascot as one, in reading order.
              const pieces = []
              const range = document.createRange()
              const walk = (node) => {
                if (node.nodeType === Node.TEXT_NODE) {
                  for (const word of node.textContent.matchAll(/\S+/g)) {
                    range.setStart(node, word.index)
                    range.setEnd(node, word.index + word[0].length)
                    pieces.push({ word: word[0], box: range.getBoundingClientRect() })
                  }
                } else if (node.matches('[data-mascot]')) {
                  const shown = [...node.children].find((child) => getComputedStyle(child).display !== 'none')
                  pieces.push({ word: '[mascot]', art: shown.matches('svg'), box: shown.getBoundingClientRect() })
                } else for (const child of node.childNodes) walk(child)
              }
              walk(h2)
              // Two pieces share a line when one's middle is level with the other's box.
              const lines = []
              for (const piece of pieces) {
                const line = lines.at(-1)
                const middle = (piece.box.top + piece.box.bottom) / 2
                if (line && middle > line[0].box.top && middle < line[0].box.bottom) line.push(piece)
                else lines.push([piece])
              }
              return {
                art: pieces.find((one) => one.word === '[mascot]').art,
                wide: h2.scrollWidth - h2.clientWidth,
                lines: lines.map((line) => line.map((one) => one.word))
              }
            })
        )
        await page.close()
        assert.equal(headlines.length, 3)
        for (const { art, wide, lines } of headlines) {
          const read = `at ${width}: ${lines.map((line) => line.join(' ')).join(' / ')}`
          assert.equal(art, reducedMotion === 'no-preference', `${read}: the wrong one of the two is shown`)
          assert(wide <= 0, `${read}: wider than its column`)
          const at = lines.findIndex((line) => line.includes('[mascot]'))
          assert(lines[at].indexOf('[mascot]') > 0, `${read}: the mascot is parted from the word before it`)
          for (const line of lines) assert(line.length > 1, `${read}: a word stands alone`)
        }
      }
    })
  }
})
