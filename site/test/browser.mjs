// The headless Chromium the measuring tests use. The built files are handed to it by its own request routing, so nothing
// listens on a port. Where Playwright's Chromium is not installed those tests are skipped, except in CI:
// `pnpm -C site exec playwright install --only-shell chromium`.
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { dist } from './pages.mjs'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }

/** A browser, or why the tests that need one are skipped. Asked by launching: a headless launch takes the headless
    shell, which `executablePath()` does not name. Scrollbars are drawn, as a person's browser may draw them. With them
    hidden, as a headless launch has it, the page keeps their room and `clientWidth` does not say so. */
export async function launch() {
  try {
    return { browser: await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }), skip: false }
  } catch (error) {
    if (process.env.CI || !/Executable doesn't exist/.test(error.message)) throw error
    return { browser: undefined, skip: 'Playwright’s Chromium is not installed' }
  }
}

/** A document with no font asked for from its head: what it then asks for is what it draws with. */
const unpreloaded = (html) => html.replace(/<link\b[^>]*>/g, (link) => (/\brel="preload"/.test(link) && /\bas="font"/.test(link) ? '' : link))

/**
 * A page of the built site, loaded with its pictures and fonts. The live model is never given its file, so the home
 * page stays as it is first drawn. With `asks`, every path the page asks for is added to it and the pictures it loads
 * when near are left to it. With `beforeFonts`, no font arrives until the page has been read and that has run on it,
 * as on a slow line. With `fontPreloads: false`, the pages are handed over without their font preloads.
 */
export async function open(browser, url, { width, height, reducedMotion, colorScheme, javaScriptEnabled, asks, beforeFonts, fontPreloads = true }) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion, colorScheme, javaScriptEnabled })
  let arrive
  const fonts = beforeFonts && new Promise((done) => (arrive = done))
  await page.route('**/*', async (route) => {
    let path = new URL(route.request().url()).pathname
    asks?.push(path)
    if (path.endsWith('/')) path += 'index.html'
    if (path.startsWith('/model/assembly') || !existsSync(join(dist, path))) return route.abort()
    if (path.endsWith('.woff2')) await fonts
    const file = readFileSync(join(dist, path))
    const body = !fontPreloads && path.endsWith('.html') ? unpreloaded(file.toString('utf8')) : file
    await route.fulfill({ body, contentType: TYPES[extname(path)] ?? 'application/octet-stream' })
  })
  // A page's `load` may wait for fonts still on their way.
  await page.goto(new URL(url, 'http://site.test/').href, { waitUntil: beforeFonts ? 'domcontentloaded' : 'load' })
  if (beforeFonts) {
    await beforeFonts(page)
    arrive()
  }
  await page.evaluate(async (eager) => {
    if (eager) for (const image of document.images) image.loading = 'eager'
    await Promise.all([...document.images].filter((image) => eager || image.loading !== 'lazy').map((image) => image.decode().catch(() => {})))
    await document.fonts.ready
  }, !asks)
  return page
}
