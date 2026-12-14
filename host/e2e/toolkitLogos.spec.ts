import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { goToRoom, needsToolkits, toolkitList } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

// What only a real window can say of the toolkits' logos: that its page may draw them from `molda-toolkit://`, of a
// toolkit that did not load too, that the dark theme draws the same file, and what the protocol keeps from it.

/** An SVG with a width of its own, so that the picture that was drawn says which file it is. */
const svg = (side: number): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}"><rect width="${side}" height="${side}"/></svg>\n`

const ICON = { light: 'icons/light.svg', small: { light: 'icons/small.svg' } }
const FILES = { 'icons/light.svg': svg(31), 'icons/small.svg': svg(15), 'secret.svg': svg(9) }

function written(root: string, files: Record<string, string>): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  return root
}

/** A folder of one toolkit in `root`. */
function toolkit(root: string, id: string, name: string, more: Record<string, unknown> = {}, main = 'export function activate() {}', files: Record<string, string> = FILES): string {
  const manifest = {
    id, name, version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [{ kind: `${id}-note`, name: 'Note' }], dependsOn: [], main: 'main.mjs', icon: ICON, ...more
  }
  return written(join(root, id), { 'toolkit.json': JSON.stringify(manifest), 'main.mjs': main, ...files })
}

/** What the picture drawn is: the file it came from and how wide that file is, which is 0 for one that did not come. */
const drawn = (image: Locator): Promise<{ file: string; width: number }> =>
  image.evaluate((one: HTMLImageElement) => ({ file: one.currentSrc.replace(/\?.*$/, ''), width: one.complete ? one.naturalWidth : 0 }))

const room = (page: Page, id: string) => page.locator(`.toolkit-row[data-toolkit="${id}"]`)
const darkAsked = (page: Page): Promise<boolean> => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)

async function theme(page: Page, to: 'light' | 'dark'): Promise<void> {
  await page.evaluate((value) => window.molda.theme.set(value), to)
  await expect.poll(() => darkAsked(page)).toBe(to === 'dark')
}

test('a logo is drawn of every toolkit found, loaded or not, the same in both themes; a bad one is the initial, with a warning', async () => {
  const kits = tempFolder('toolkits')
  toolkit(kits, 'good', 'Good')
  toolkit(kits, 'broken', 'Broken', {}, 'export function activate() { throw new Error("no luck") }')
  toolkit(kits, 'bad', 'Wrong', { icon: { light: 'icons/none.svg' } })
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: kits } })
  try {
    // Playwright's driver otherwise holds the page at light, whatever the app asks for.
    await page.emulateMedia({ colorScheme: null })
    await theme(page, 'light')
    await goToRoom(page, 'Toolkits')
    await expect(room(page, 'broken').locator('.toolkit-status')).toHaveText('Did not load')

    for (const id of ['good', 'broken']) {
      const image = room(page, id).locator('img.toolkit-logo')
      await expect.poll(() => drawn(image)).toEqual({ file: `molda-toolkit://${id}/icons/light.svg`, width: 31 })
      await expect(image).toHaveAttribute('alt', '')
      expect(await image.evaluate((one) => [one.clientWidth, one.clientHeight, getComputedStyle(one).objectFit, getComputedStyle(one).filter, getComputedStyle(one).opacity])).toEqual([32, 32, 'contain', 'none', '1'])
    }
    await expect(room(page, 'bad').locator('.toolkit-status')).toHaveText('Ready')
    await expect(room(page, 'bad').locator('img')).toHaveCount(0)
    await expect(room(page, 'bad').locator('.toolkit-logo-neutral')).toHaveAttribute('data-initial', 'W')
    await expect(room(page, 'bad').locator('.toolkit-warning')).toHaveText('Warning: icon.light: icons/none.svg is not there')

    await theme(page, 'dark')
    await expect.poll(() => drawn(room(page, 'broken').locator('img.toolkit-logo'))).toEqual({ file: 'molda-toolkit://broken/icons/light.svg', width: 31 })
    await theme(page, 'light')
    await expect.poll(() => drawn(room(page, 'broken').locator('img.toolkit-logo'))).toEqual({ file: 'molda-toolkit://broken/icons/light.svg', width: 31 })

    // Of the one that did not load, its icons are all the window is served.
    const statuses = await page.evaluate(async (paths) => Promise.all(paths.map(async (path) => (await fetch(`molda-toolkit://broken/${path}`)).status)), [
      'icons/light.svg', 'icons/small.svg', 'secret.svg', 'toolkit.json', 'main.mjs'
    ])
    expect(statuses).toEqual([200, 200, 404, 404, 404])

    // The one asked about is not added yet, and its logo is in the question.
    const from = toolkit(tempFolder('source'), 'newer', 'Newer')
    await expect.poll(() => page.evaluate(() => window.__moldaTest !== undefined)).toBe(true)
    await page.evaluate((dir) => void window.__moldaTest!.addToolkit({ folder: dir }), from)
    const question = page.getByRole('alertdialog')
    await expect(question).toContainText('Add Newer 1.0.0?')
    await expect.poll(() => drawn(question.locator('img.toolkit-logo'))).toEqual({ file: 'molda-toolkit://newer/icons/light.svg', width: 31 })
    await question.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(question).toHaveCount(0)
    expect(await page.evaluate(async () => (await fetch('molda-toolkit://newer/icons/light.svg')).status)).toBe(404)
  } finally {
    await app.close()
  }
})

test('in a project, the switches, the Map’s chips and the bar’s item links have the small logo, under a name', async () => {
  const kits = tempFolder('toolkits')
  toolkit(kits, 'good', 'Good', {}, 'export function activate(host) { host.items.registerKind({ kind: "good-note", name: "Note" }) }')
  const project = written(tempProject(), {
    'todo/note.md': '# todo\n',
    'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['good'], items: [{ id: 'todo', toolkit: 'good', kind: 'good-note', folder: 'todo' }] })
  })
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: kits } })
  try {
    await page.emulateMedia({ colorScheme: null })
    await theme(page, 'light')
    const small = { file: 'molda-toolkit://good/icons/small.svg', width: 15 }

    const link = page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Good todo', exact: true })
    await expect.poll(() => drawn(link.locator('img.toolkit-logo'))).toEqual(small)

    const chip = page.locator('.map-item[data-item="todo"] .molda-chip')
    await expect(chip).toHaveText('Note')
    await expect(chip.getByRole('img', { name: 'Good', exact: true })).toBeVisible()
    await expect.poll(() => drawn(chip.locator('img.toolkit-logo'))).toEqual(small)

    const toggle = (await toolkitList(page)).locator('.project-toolkit[data-toolkit="good"]')
    await expect.poll(() => drawn(toggle.locator('img.toolkit-logo'))).toEqual(small)
    await expect(toggle.locator('img.toolkit-logo')).toHaveAttribute('alt', '')

    await theme(page, 'dark')
    await expect.poll(() => drawn(link.locator('img.toolkit-logo'))).toEqual(small)

    // Switched off, the toolkit keeps its logo as it was.
    await toggle.getByRole('checkbox').click()
    await expect(toggle.getByRole('checkbox')).not.toBeChecked()
    await expect.poll(() => drawn(toggle.locator('img.toolkit-logo'))).toEqual(small)
  } finally {
    await app.close()
  }
})

test.describe('the toolkits of the lock', () => {
  needsToolkits('torno', 'pino', 'limite', 'tunel', 'guia')

  test('each toolkit that comes with MOLDA and names an icon has all of it drawn', async () => {
    const { app, page } = await launch()
    try {
      await goToRoom(page, 'Toolkits')
      await expect(page.locator('.toolkit-row img.toolkit-logo')).toHaveCount(5)
      await expect(page.locator('.toolkit-warning')).toHaveCount(0)
      const widths = await page.evaluate(async () => {
        const kits = (await window.molda.toolkits.list()).flatMap((one) => (one.icon ? [one.icon] : []))
        const files = kits.flatMap((icon) =>
          [icon.light, icon.small?.light].flatMap((path) => (path === undefined ? [] : [`molda-toolkit://${icon.id}/${path}`]))
        )
        return Promise.all(files.map((src) => new Promise<number>((done) => {
          const image = new Image()
          image.onload = () => done(image.naturalWidth)
          image.onerror = () => done(0)
          image.src = src
        })))
      })
      // A large one each, and a small one for two of them: each toolkit's tile is one file for both themes. guia names a
      // light one alone, which is 24 wide.
      expect(widths.sort((a, b) => a - b)).toEqual([16, 16, 24, 64, 64, 64, 64])
    } finally {
      await app.close()
    }
  })
})
