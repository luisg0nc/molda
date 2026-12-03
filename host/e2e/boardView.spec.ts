// pino's Board view in the real window (`pnpm build` first): drawn from a build's files under the page's policy, read
// back from the view's own canvases (never a screenshot), with selection, the agent's `show` and `look`, the Pin tool,
// and a route's copper. The engine is pino's stand-in: no Python or KiCad runs, and never the real claude.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { calls, fit, needsToolkits, sizeOf } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const STAND_INS = { MOLDA_PINO_KERNEL: resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs') }
interface Reference {
  box: { x0: number; y0: number; x1: number; y1: number }
  footprints: number
  smdPad: { name: string; center: { x: number; y: number }; w: number; h: number }
  u1FirstPad: { x: number; y: number }
}
/** What the stand-in's board is known to have, as the toolkit's own tests hold it to the board file. */
let reference: Reference
/**
 * The largest plain pad of the top: copper over many pixels, however the board is fitted, with no hole in it. A pad of
 * a few pixels has no pixel of its own colour alone.
 */
let PAD: string
/** Inside the pad and off its middle, where the ratsnest's dot is. */
let IN_PAD: { x: number; y: number }

test.beforeAll(() => {
  reference = (JSON.parse(readFileSync(resolve(__dirname, '../../toolkits/pino/test/fixtures/reference-build/expected.json'), 'utf8')) as { board: Reference }).board
  const pad = reference.smdPad
  PAD = pad.name
  const off = Math.min(pad.w, pad.h) / 4
  IN_PAD = { x: pad.center.x + off, y: pad.center.y + off }
})

/** Where a point of the board file stands in the view, in the CSS px of its element. */
async function inView(board: Locator, p: { x: number; y: number }) {
  const [scale, tx, ty] = (await board.getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number]
  return { x: p.x * scale + tx, y: p.y * scale + ty }
}

/** The colour of one pixel of a canvas of the view, as it drew it. */
async function pixel(board: Locator, canvas: 'copper' | 'over', p: { x: number; y: number }): Promise<number[]> {
  const at = await inView(board, p)
  return board.locator(`.pino-board-${canvas}`).evaluate((el: HTMLCanvasElement, at) => {
    const dpr = el.width / el.clientWidth
    return [...el.getContext('2d')!.getImageData(Math.round(at.x * dpr), Math.round(at.y * dpr), 1, 1).data]
  }, at)
}

/** How many pixels of a canvas are near a custom property's colour. */
function painted(canvas: Locator, property: string): Promise<number> {
  return canvas.evaluate((el: HTMLCanvasElement, property) => {
    const probe = new OffscreenCanvas(1, 1).getContext('2d')!
    probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(property).trim()
    probe.fillRect(0, 0, 1, 1)
    const want = probe.getImageData(0, 0, 1, 1).data
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height)
    let found = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! > 200 && [0, 1, 2].every((c) => Math.abs(data[i + c]! - want[c]!) <= 6)) found++
    }
    return found
  }, property)
}

/** How many pixels of a PNG are near a custom property's colour, read in the page. */
function inPicture(page: Page, base64: string, property: string): Promise<number> {
  return page.evaluate(
    async ([base64, property]) => {
      const bytes = Uint8Array.from(atob(base64!), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(property!).trim()
      ctx.fillRect(0, 0, 1, 1)
      const want = ctx.getImageData(0, 0, 1, 1).data
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, image.width, image.height)
      let found = 0
      for (let i = 0; i < data.length; i += 4) if ([0, 1, 2].every((c) => Math.abs(data[i + c]! - want[c]!) <= 6)) found++
      return found
    },
    [base64, property] as const
  )
}

const selection = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))

test('the Board view draws a build, selects, is shown and pictured, takes a pin, and draws a route’s copper', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: STAND_INS })
  await page.emulateMedia({ colorScheme: null })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.evaluate(() => window.molda.theme.set('light'))
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    // A new board is empty (build #1); the stand-in draws its reference board of any other board.py.
    await expect.poll(async () => (await call('builds', { item: 'ctl' })).content[0]!.text, { timeout: 20_000 }).toContain('ctl #1 ok')
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ctl', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ctl' })
    await item.getByRole('tab', { name: 'Board', exact: true }).click()

    const board = item.getByRole('tabpanel').locator('.pino-board')
    await expect(board).toHaveAttribute('data-build', '2', { timeout: 15_000 })
    await expect(board).toHaveAttribute('data-source', 'filled')
    await expect(board).toHaveAttribute('data-parts', String(reference.footprints))
    await expect.poll(() => board.getAttribute('data-view')).not.toBeNull()
    // The copper is drawn where the file puts it, in the theme's own colour.
    await expect.poll(() => pixel(board, 'copper', IN_PAD)).toEqual([42, 47, 55, 255])
    await page.evaluate(() => window.molda.theme.set('dark'))
    await expect.poll(() => pixel(board, 'copper', IN_PAD)).toEqual([230, 227, 220, 255])
    await page.evaluate(() => window.molda.theme.set('light'))
    await expect.poll(() => pixel(board, 'copper', IN_PAD)).toEqual([42, 47, 55, 255])
    // The fixture's findings that have a place on the board are pinned.
    await expect(board.locator('.pino-pin').first()).toBeVisible()

    // A click on the pad selects it, and its name is said under the pointer.
    const over = board.locator('.pino-board-over')
    await over.hover({ position: await inView(board, IN_PAD) })
    await expect(board.locator('.pino-board-tip')).toContainText(PAD)
    await over.click({ position: await inView(board, IN_PAD) })
    await expect.poll(async () => (await selection(page)).refs).toEqual([`ctl/${PAD}`])
    await expect.poll(() => painted(over, '--pino-user-mark')).toBeGreaterThan(10)

    // What the agent shows is framed and filled with the accent, and the window says Claude is showing.
    const opened = await board.getAttribute('data-view')
    expect((await call('show', { view: 'ctl/board', ref: 'ctl/U1' })).isError).toBeFalsy()
    await expect.poll(() => board.getAttribute('data-view')).not.toBe(opened)
    await expect.poll(() => painted(over, '--accent')).toBeGreaterThan(200)
    await expect(page.getByText('Claude is showing')).toBeVisible()

    // The Fit button brings the whole board back, at the size the view has now, and so does F.
    const fitted = async (): Promise<string> => {
      const [w, h] = await board.evaluate((el) => [el.clientWidth, el.clientHeight] as const)
      const { scale, tx, ty } = fit(reference.box, w, h)
      return `${scale} ${tx} ${ty}`
    }
    const shownAt = await board.getAttribute('data-view')
    expect(shownAt).not.toBe(await fitted())
    await board.getByRole('button', { name: 'Fit', exact: true }).click()
    await expect.poll(async () => (await board.getAttribute('data-view')) === (await fitted())).toBe(true)
    // In a corner, where no pin stands.
    await over.hover({ position: { x: 5, y: 5 } })
    await page.mouse.wheel(0, -500)
    await expect.poll(async () => (await board.getAttribute('data-view')) === (await fitted())).toBe(false)
    await page.keyboard.press('f')
    await expect.poll(async () => (await board.getAttribute('data-view')) === (await fitted())).toBe(true)

    // `look` is the view's own picture, of the size asked, with the options main declared.
    const framed = await board.getAttribute('data-view')
    const looked = await call('look', { view: 'ctl/board', size: 640, options: { ref: 'ctl/R1', ratsnest: false, layer: 'F.Cu' } })
    const picture = looked.content.find((c) => c.type === 'image')!
    expect(sizeOf(Buffer.from(picture.data!, 'base64'))).toEqual({ width: 640, height: 400 })
    expect(await inPicture(page, picture.data!, '--accent')).toBeGreaterThan(200)
    expect(await inPicture(page, picture.data!, '--pino-cu')).toBeGreaterThan(100)
    expect(await board.getAttribute('data-view')).toBe(framed)
    expect(await call('look', { view: 'ctl/board', options: { net: 'NOPE' } })).toMatchObject({
      isError: true,
      content: [{ text: expect.stringContaining('Net NOPE has no copper on this board.') }]
    })
    expect(await call('look', { view: 'ctl/board', options: { ratsnest: 'no' } })).toMatchObject({ isError: true })

    // The Pin tool's click is a mark of this view, drawn as a chip.
    const pinTool = item.getByRole('button', { name: 'Pin', exact: true })
    await pinTool.click()
    await expect(board).toHaveAttribute('data-tool', 'pin')
    await over.click({ position: await inView(board, reference.u1FirstPad) })
    await expect(board.locator('.pino-mark')).toHaveCount(1)
    const marks = await page.evaluate(() => window.molda.marks.list(window.__moldaTest!.state().project!.id))
    expect(marks).toMatchObject([{ item: 'ctl', anchor: { in: 'view', view: 'ctl/board', data: { layer: 'F.Cu' } } }])
    await pinTool.click()

    // A route ends, the board is built again, and the view draws the routed board from the project's storage.
    const started = await call('pino_route_start', { item: 'ctl' })
    expect(started.content[0]!.text).toContain('Routing ctl #2 started.')
    await expect(board).toHaveAttribute('data-source', 'route', { timeout: 20_000 })
    await expect(board).toHaveAttribute('data-build', '3')
    await expect(board.locator('.pino-board-notes')).toContainText('Showing the copper of route r1.')
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})
