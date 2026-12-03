// pino's Schematic view in the real window (`pnpm build` first): what only a real page shows. The page's own parser
// reads the build's SVG, pino's colours resolve on its shapes, a click lands where the sheet is drawn, and `look` makes
// a picture under the page's policy. The engine is pino's stand-in: no Python or KiCad runs, and never the real claude.
// No screenshot is taken: the specs ask the window what it drew.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsToolkits, sizeOf } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const PINO = resolve(__dirname, '../../toolkits/pino')
const STAND_INS = { MOLDA_PINO_KERNEL: join(PINO, 'test/fake-engine.mjs') }

interface Sheet {
  symbols: Array<{ ref: string; x0: number; y0: number; x1: number; y1: number }>
}
let sheet: Sheet
const middleOf = (ref: string): { x: number; y: number } => {
  const symbol = sheet.symbols.find((one) => one.ref === ref)!
  return { x: (symbol.x0 + symbol.x1) / 2, y: (symbol.y0 + symbol.y1) / 2 }
}

test.beforeAll(() => {
  sheet = JSON.parse(readFileSync(join(PINO, 'test/fixtures/reference-build/sheet.json'), 'utf8')) as Sheet
})

const finding = () => ({ source: 'erc', code: 'open', severity: 'error', message: 'a pin is open', at: { space: 'sheet', ...middleOf('U1') } })

const viewBox = async (view: Locator): Promise<number[]> => (await view.locator('.pino-sheet-over').getAttribute('viewBox'))!.split(' ').map(Number)

/** Where a place of the sheet, in sheet mm, is in the window. */
async function onScreen(view: Locator, at: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const stage = (await view.locator('.pino-sheet-stage').boundingBox())!
  const inside = await view.locator('.pino-sheet-stage').evaluate((el) => ({ left: el.clientLeft, top: el.clientTop, width: el.clientWidth }))
  const [x, y, w] = await viewBox(view)
  return { x: stage.x + inside.left + (at.x - x!) * (inside.width / w!), y: stage.y + inside.top + (at.y - y!) * (inside.width / w!) }
}

const selected = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))
const marks = (page: Page) => page.evaluate(() => window.molda.marks.list(window.__moldaTest!.state().project!.id))

test("pino's Schematic view draws a build's sheet, selects on it, takes a pin, is shown to and is pictured", async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: STAND_INS })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    await expect.poll(async () => JSON.stringify((await call('builds', { item: 'ctl' })).content), { timeout: 20_000 }).toContain('ctl #1 ok')
    // In place of the new board's empty board.py: the stand-in draws its reference board of this one.
    writeFileSync(join(dir, 'ctl', 'board.py'), `# fake: no-findings\n# fake: finding ${JSON.stringify(finding())}\n`)
    await expect.poll(async () => JSON.stringify((await call('builds', { item: 'ctl' })).content), { timeout: 20_000 }).toContain('a pin is open')

    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ctl', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ctl' })
    await item.getByRole('tab', { name: 'Schematic', exact: true }).click()
    const view = item.getByRole('tabpanel')
    const drawing = view.locator('.pino-sheet-ink > svg')
    await expect(drawing).toBeVisible()
    await expect(view.locator('[data-dnp="R9"]')).toContainText('not fitted')
    await expect(view.getByRole('button', { name: 'Problem 1, an error: a pin is open' })).toBeVisible()
    const stage = (await view.locator('.pino-sheet-stage').boundingBox())!
    expect(stage.width).toBeGreaterThan(200)
    expect(stage.height).toBeGreaterThan(200)

    // KiCad's colours are pino's on the shapes themselves, as the page computes them, and follow the theme.
    const strokes = (): Promise<string[]> =>
      drawing.evaluate((svg) => [...new Set([...svg.querySelectorAll('path')].map((path) => getComputedStyle(path).stroke))])
    /** A token as the browser writes its colour. */
    const token = (name: string): Promise<string> =>
      page.evaluate((name) => {
        const probe = document.body.appendChild(document.createElement('i'))
        probe.style.color = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
        const colour = getComputedStyle(probe).color
        probe.remove()
        return colour
      }, name)
    // The driver otherwise holds the page's `prefers-color-scheme` at light.
    await page.emulateMedia({ colorScheme: null })
    const written: string[] = []
    for (const theme of ['dark', 'light'] as const) {
      await page.evaluate((theme) => window.molda.theme.set(theme), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      const inks = await strokes()
      expect(inks).toContain(await token('--ink'))
      expect(inks).toContain(await token('--muted'))
      // KiCad's own dark red is on no shape.
      expect(inks).not.toContain('rgb(132, 0, 0)')
      written.push(await token('--ink'))
    }
    expect(written[0]).not.toBe(written[1])

    // A click on a part selects it, as this view's.
    const u2 = await onScreen(view, middleOf('U2'))
    await page.mouse.click(u2.x, u2.y)
    await expect.poll(() => selected(page)).toEqual({ refs: ['ctl/U2'], from: 'view:pino' })
    await expect(view.locator('.pino-sheet-selected')).toHaveAttribute('data-rest', 'U2')

    // With the Pin tool the same click is a mark, drawn on the part.
    await item.getByRole('button', { name: 'Pin', exact: true }).click()
    await page.mouse.click(u2.x, u2.y)
    await expect.poll(async () => (await marks(page)).map((mark) => mark.anchor)).toEqual([
      { in: 'view', view: 'ctl/schematic', data: expect.objectContaining({ ref: 'ctl/U2' }) }
    ])
    await expect(view.locator('.pino-sheet-mark')).toHaveCount(1)
    await item.getByRole('button', { name: 'Pin', exact: true }).click()

    // What Claude shows is framed: a ref in this view, and a finding's own place.
    const fitted = await viewBox(view)
    expect((await call('show', { view: 'ctl/schematic', ref: 'ctl/J1' })).isError).toBeFalsy()
    await expect(view.locator('.pino-sheet-selected[data-by="agent"]')).toHaveAttribute('data-rest', 'J1')
    await expect(page.locator('.show-pill')).toBeVisible()
    expect((await viewBox(view))[2]).toBeLessThan(fitted[2]!)
    expect((await call('show', { view: 'ctl/schematic', problem: 1 })).isError).toBeFalsy()
    await expect(view.locator('.pino-sheet-place')).toHaveCount(1)

    // `look`: a picture of the sheet with something drawn on it, of the size asked.
    const looked = await call('look', { view: 'ctl/schematic', size: 800 })
    expect(looked.content[0]).toEqual({ type: 'text', text: 'ctl/schematic, 800x500.' })
    const png = looked.content[1]!.data!
    expect(sizeOf(Buffer.from(png, 'base64'))).toEqual({ width: 800, height: 500 })
    // The sheet's lines are many pixels that are not its paper: a picture of the paper and a mark alone would be few.
    const inked = await page.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const on = canvas.getContext('2d')!
      on.drawImage(bitmap, 0, 0)
      const pixels = new Uint32Array(on.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer)
      return pixels.reduce((count, pixel) => count + (pixel === pixels[0] ? 0 : 1), 0)
    }, png)
    expect(inked).toBeGreaterThan(5000)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})
