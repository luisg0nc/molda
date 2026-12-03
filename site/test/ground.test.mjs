// The ground is one on every page of the site, in both themes: the app's own colour with the pegboard's dots, set in
// `styles/base.css` alone. Measured in a headless Chromium (`browser.mjs`).
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { launch, open } from './browser.mjs'
import { stayed } from './pages.mjs'

const { browser, skip } = await launch()

describe('the ground', { skip }, () => {
  after(() => browser?.close())

  /** What a page paints behind everything, and whatever paints over it at the window's two sides. */
  async function ground(url, colorScheme) {
    const page = await open(browser, url, { width: 1280, height: 800, reducedMotion: 'reduce', colorScheme })
    const found = await page.evaluate(() => {
      const keys = ['backgroundColor', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat', 'backgroundAttachment']
      const of = (node) => Object.fromEntries(keys.map((key) => [key, getComputedStyle(node)[key]]))
      const painted = (node) => {
        const style = getComputedStyle(node)
        return style.backgroundImage !== 'none' || style.backgroundColor !== 'rgba(0, 0, 0, 0)'
      }
      const over = []
      for (const x of [4, document.documentElement.clientWidth - 4]) {
        for (const y of [innerHeight / 2, innerHeight - 4]) {
          for (let node = document.elementFromPoint(x, y); node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            if (painted(node)) over.push(`${node.tagName.toLowerCase()}.${node.className} at ${x}, ${y}`)
          }
        }
      }
      return { html: of(document.documentElement), body: of(document.body), over }
    })
    await page.close()
    return found
  }

  for (const theme of ['light', 'dark']) {
    test(`in the ${theme} theme, every page stands on the home page's ground`, async () => {
      const home = await ground('/', theme)
      assert.match(home.body.backgroundImage, /radial-gradient/, 'the home page has no pegboard')
      const elsewhere = []
      for (const { url } of stayed()) {
        const found = await ground(url, theme)
        for (const node of ['html', 'body']) {
          for (const [key, value] of Object.entries(found[node])) {
            if (value !== home[node][key]) elsewhere.push(`${url} ${node} ${key}: ${value}, on / ${home[node][key]}`)
          }
        }
        for (const one of found.over) elsewhere.push(`${url}: ${one} paints over the ground`)
      }
      assert.deepEqual(elsewhere, [])
    })
  }

  test('the two themes have two grounds, each from the app’s tokens', async () => {
    const [light, dark] = [await ground('/', 'light'), await ground('/', 'dark')]
    assert.equal(light.body.backgroundColor, 'rgb(220, 224, 226)')
    assert.equal(dark.body.backgroundColor, 'rgb(28, 33, 36)')
  })
})
