import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { SURFACE } from '../src/main/frame'
import { launch, type Launched, type LaunchOptions } from './launch'

/**
 * A run whose page says what MOLDA says. Playwright's driver otherwise holds `prefers-color-scheme` of the page at
 * light, whatever the app asks for.
 */
async function launchAsIs(opts: LaunchOptions = {}): Promise<Launched> {
  const run = await launch(opts)
  await run.page.emulateMedia({ colorScheme: null })
  return run
}

const behind = (app: ElectronApplication): Promise<string> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBackgroundColor().toUpperCase())
const darkAsked = (page: Page): Promise<boolean> => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)
const ground = (page: Page): Promise<string> => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ground').trim().toUpperCase())

// What a toolkit's UI does to draw on a canvas in the theme: it listens to the media query and reads a token there.
test('a token read in a matchMedia listener is already the new theme’s, and the window behind the page follows', async () => {
  const { app, page } = await launchAsIs()
  try {
    await page.evaluate(() => window.molda.theme.set('light'))
    await expect.poll(() => darkAsked(page)).toBe(false)
    expect(await ground(page)).toBe(SURFACE.light)
    await page.evaluate(() => {
      const heard: Array<[boolean, string]> = []
      Object.assign(window, { __heard: heard })
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => heard.push([e.matches, getComputedStyle(document.documentElement).getPropertyValue('--ground').trim().toUpperCase()]))
    })
    const heard = (): Promise<Array<[boolean, string]>> => page.evaluate(() => (window as unknown as { __heard: Array<[boolean, string]> }).__heard)
    await page.evaluate(() => window.molda.theme.set('dark'))
    await expect.poll(heard).toEqual([[true, SURFACE.dark]])
    expect(await behind(app)).toBe(SURFACE.dark)
    await page.evaluate(() => window.molda.theme.set('light'))
    await expect.poll(heard).toEqual([[true, SURFACE.dark], [false, SURFACE.light]])
    expect(await behind(app)).toBe(SURFACE.light)
  } finally {
    await app.close()
  }
})

test('the next start is in the saved theme from its first frame', async () => {
  const first = await launchAsIs()
  try {
    await first.page.evaluate(() => window.molda.theme.set('dark'))
  } finally {
    await first.app.close()
  }
  const again = await launchAsIs({ config: first.config })
  try {
    expect(await again.page.evaluate(() => window.molda.theme.get())).toBe('dark')
    expect(await darkAsked(again.page)).toBe(true)
    expect(await ground(again.page)).toBe(SURFACE.dark)
    expect(await behind(again.app)).toBe(SURFACE.dark)
  } finally {
    await again.app.close()
  }
})

test('the three faces come with MOLDA, and load under the window’s policy', async () => {
  const { app, page } = await launch()
  try {
    const loaded = await page.evaluate(async () => {
      const refused: string[] = []
      document.addEventListener('securitypolicyviolation', (e) => refused.push(`${e.violatedDirective} ${e.blockedURI}`))
      const faces = [
        ...[600, 700].map((weight) => `${weight} 16px "Barlow Semi Condensed"`),
        ...[400, 500, 600, 700].map((weight) => `${weight} 16px "Barlow"`),
        ...[400, 500].map((weight) => `${weight} 16px "IBM Plex Mono"`)
      ]
      const counts: Array<[string, number]> = []
      // One letter of latin and one of latin-ext.
      for (const face of faces) counts.push([face, (await document.fonts.load(face, 'aŁ')).filter((one) => one.status === 'loaded').length])
      await new Promise((done) => setTimeout(done, 50))
      return { counts, refused, far: performance.getEntriesByType('resource').map((one) => one.name).filter((name) => /^https?:/.test(name)) }
    })
    for (const [face, count] of loaded.counts) expect([face, count]).toEqual([face, 2])
    expect(loaded.refused).toEqual([])
    expect(loaded.far).toEqual([])
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Barlow')
  } finally {
    await app.close()
  }
})
