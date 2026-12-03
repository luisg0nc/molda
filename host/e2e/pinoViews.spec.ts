// pino's views as a person has them (`pnpm build` first): a board item's Schematic and Board tabs draw every part of a
// build, a part picked there is the selection, the agent's `show` frames one, the Pin tool marks, both themes give
// pino's own colours their values, and Compare marks on each side what moved and what went. The engine is pino's
// stand-in and the agent the app's: no Python, KiCad or claude runs. No screenshot is taken: the spec asks the window
// what it drew.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsToolkits, newSession, say } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const PINO = resolve(__dirname, '../../toolkits/pino')
const STAND_INS = { MOLDA_PINO_KERNEL: join(PINO, 'test/fake-engine.mjs') }
const fixture = (name: string): string => readFileSync(join(PINO, 'test/fixtures/reference-build', name), 'utf8')

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
/** What the stand-in's board and the toolkit's colours are known to be, as the toolkit's own tests hold them. */
let expected: {
  board: { footprints: number; topPads: Record<string, Array<[x0: number, y0: number, x1: number, y1: number]>> }
  colours: Record<'light' | 'dark', Record<string, string>>
}
let symbols: Array<Box & { ref: string }>
let parts: string[]

test.beforeAll(() => {
  expected = JSON.parse(fixture('expected.json')) as typeof expected
  symbols = (JSON.parse(fixture('sheet.json')) as { symbols: typeof symbols }).symbols
  parts = (JSON.parse(fixture('circuit.json')) as { parts: Array<{ ref: string }> }).parts.map((p) => p.ref)
})

/** What each property of pino's is in a theme, as it is written: the dark one says only what it changes. */
const written = (theme: 'light' | 'dark'): Record<string, string> =>
  theme === 'light' ? expected.colours.light : { ...expected.colours.light, ...expected.colours.dark }

/** The names whose value on the page is not the colour written for them, with both. */
const wrongColours = (page: Page, expected: Record<string, string>): Promise<string[]> =>
  page.evaluate((expected) => {
    const probe = document.body.appendChild(document.createElement('i'))
    const colour = (value: string): string => {
      probe.style.color = ''
      probe.style.color = value
      return probe.style.color && getComputedStyle(probe).color
    }
    const wrong = Object.entries(expected).flatMap(([name, value]) => {
      const [want, has] = [colour(value), colour(`var(${name})`)]
      const set = getComputedStyle(document.documentElement).getPropertyValue(name).trim() !== ''
      return set && want && want === has ? [] : [`${name}: ${has}, not ${want}`]
    })
    probe.remove()
    return wrong
  }, expected)

/** How many pixels of a canvas are near a custom property's colour. */
const painted = (canvas: Locator, property: string): Promise<number> =>
  canvas.evaluate((el: HTMLCanvasElement, property) => {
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

/** The parts of the reference board of which no pad has a pixel of copper's colour on the Board view's canvas. */
async function undrawnOnBoard(board: Locator): Promise<string[]> {
  const [scale, tx, ty] = (await board.getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number]
  const pads = parts.map((ref) => ({ ref, boxes: expected.board.topPads[ref]!.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1 })) }))
  return board.locator('.pino-board-copper').evaluate(
    (el: HTMLCanvasElement, { pads, scale, tx, ty }) => {
      const probe = new OffscreenCanvas(1, 1).getContext('2d')!
      probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--pino-cu').trim()
      probe.fillRect(0, 0, 1, 1)
      const want = probe.getImageData(0, 0, 1, 1).data
      const dpr = el.width / el.clientWidth
      const on = el.getContext('2d')!
      const inked = ({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }): boolean => {
        const [x, y] = [Math.floor((x0 * scale + tx) * dpr), Math.floor((y0 * scale + ty) * dpr)]
        const [w, h] = [Math.max(1, Math.ceil((x1 - x0) * scale * dpr)), Math.max(1, Math.ceil((y1 - y0) * scale * dpr))]
        const { data } = on.getImageData(x, y, w, h)
        for (let i = 0; i < data.length; i += 4) if ([0, 1, 2].every((c) => Math.abs(data[i + c]! - want[c]!) <= 6)) return true
        return false
      }
      return pads.filter((part) => !part.boxes.some(inked)).map((part) => part.ref)
    },
    { pads, scale, tx, ty }
  )
}

/** The parts of the sheet in whose box the Schematic view has no line or shape of the drawing. */
const undrawnOnSheet = (drawing: Locator): Promise<string[]> =>
  drawing.evaluate((svg, symbols) => {
    const drawn = [...svg.querySelectorAll<SVGGraphicsElement>('path, rect, circle, ellipse, line, polyline, polygon')].map((el) => el.getBBox())
    return symbols
      .filter((s) => !drawn.some((b) => b.x >= s.x0 - 0.5 && b.y >= s.y0 - 0.5 && b.x + b.width <= s.x1 + 0.5 && b.y + b.height <= s.y1 + 0.5))
      .map((s) => s.ref)
  }, symbols)

/** Where a place of the sheet, in sheet mm, is in the window. */
async function onSheet(view: Locator, at: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const stage = (await view.locator('.pino-sheet-stage').boundingBox())!
  const inside = await view.locator('.pino-sheet-stage').evaluate((el) => ({ left: el.clientLeft, top: el.clientTop, width: el.clientWidth }))
  const [x, y, w] = (await view.locator('.pino-sheet-over').getAttribute('viewBox'))!.split(' ').map(Number)
  return { x: stage.x + inside.left + (at.x - x!) * (inside.width / w!), y: stage.y + inside.top + (at.y - y!) * (inside.width / w!) }
}

const selected = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))
const marks = (page: Page) => page.evaluate(() => window.molda.marks.list(window.__moldaTest!.state().project!.id))

test("a board's Schematic and Board tabs draw, select, are shown to and marked, and Compare marks what changed", async () => {
  expect([...symbols.map((s) => s.ref)].sort()).toEqual([...parts].sort())
  // The board has footprints that are no parts of the circuit too, such as its mounting holes.
  expect(parts.filter((ref) => !expected.board.topPads[ref])).toEqual([])
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, agent: true, env: STAND_INS })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    // The driver otherwise holds the page's `prefers-color-scheme` at light.
    await page.emulateMedia({ colorScheme: null })
    await page.evaluate(() => window.molda.theme.set('light'))
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    const built = async (number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item: 'ctl' })).content[0]!.text, { timeout: 20_000 }).toContain(`ctl #${number} ok`)
    }
    // A new board is empty (build #1).
    await built(1)
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ctl', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ctl' })
    const view = item.getByRole('tabpanel')

    // A new board holds no board yet: both views and every panel say so, and none that a file is missing.
    await item.getByRole('tab', { name: 'Schematic', exact: true }).click()
    await expect(view.locator('.pino-sheet-words')).toHaveText('Nothing built yet.')
    await item.getByRole('tab', { name: 'Board', exact: true }).click()
    await expect(view.locator('.pino-board-notes')).toHaveText('Nothing built yet.')
    for (const name of ['Layers', 'Checks', 'Net', 'Routing']) {
      await expect(item.getByRole('region', { name, exact: true }).locator('.pino-panel')).toHaveText('Nothing built yet.')
    }
    // The page logs each file of that build it was asked for and does not have: that, and nothing else.
    expect(errors.filter((error) => !error.includes('404 (Not Found)'))).toEqual([])
    errors.length = 0
    // The stand-in draws its reference board of any other board.py.
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await built(2)

    // The Schematic tab: every part has its lines where the sheet says it stands.
    await item.getByRole('tab', { name: 'Schematic', exact: true }).click()
    const drawing = view.locator('.pino-sheet-ink > svg')
    await expect(drawing).toBeVisible({ timeout: 15_000 })
    expect(await undrawnOnSheet(drawing)).toEqual([])

    // pino's own colours are the ones written for each theme.
    for (const theme of ['dark', 'light'] as const) {
      await page.evaluate((theme) => window.molda.theme.set(theme), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      expect(Object.keys(written(theme)).length).toBeGreaterThan(25)
      expect(await wrongColours(page, written(theme))).toEqual([])
    }
    expect(written('dark')['--pino-cu']).not.toBe(written('light')['--pino-cu'])

    // A click on a part is the selection.
    const u2 = symbols.find((s) => s.ref === 'U2')!
    const middle = await onSheet(view, { x: (u2.x0 + u2.x1) / 2, y: (u2.y0 + u2.y1) / 2 })
    await page.mouse.click(middle.x, middle.y)
    await expect.poll(() => selected(page)).toEqual({ refs: ['ctl/U2'], from: 'view:pino' })
    await expect(view.locator('.pino-sheet-selected')).toHaveAttribute('data-rest', 'U2')

    // With the Pin tool the same click is a mark.
    await item.getByRole('button', { name: 'Pin', exact: true }).click()
    await page.mouse.click(middle.x, middle.y)
    await expect.poll(async () => (await marks(page)).map((mark) => mark.anchor)).toEqual([
      { in: 'view', view: 'ctl/schematic', data: expect.objectContaining({ ref: 'ctl/U2' }) }
    ])
    await expect(view.locator('.pino-sheet-mark')).toHaveCount(1)
    await item.getByRole('button', { name: 'Pin', exact: true }).click()

    // The Board tab: every part has copper where the board file puts its pads.
    await item.getByRole('tab', { name: 'Board', exact: true }).click()
    const board = view.locator('.pino-board')
    await expect(board).toHaveAttribute('data-build', '2', { timeout: 15_000 })
    await expect(board).toHaveAttribute('data-parts', String(expected.board.footprints))
    await expect.poll(() => board.getAttribute('data-view')).not.toBeNull()
    await expect.poll(() => undrawnOnBoard(board)).toEqual([])

    // What the agent shows from its session is selected and framed, and the window says so.
    await newSession(page)
    const opened = await board.getAttribute('data-view')
    await say(page, `tool mcp__molda__show ${JSON.stringify({ view: 'ctl/board', ref: 'ctl/U1' })}`)
    await expect(page.locator('.show-pill')).toContainText('Claude is showing ctl/U1')
    await expect.poll(() => selected(page)).toEqual({ refs: ['ctl/U1'], from: 'agent' })
    await expect.poll(() => board.getAttribute('data-view')).not.toBe(opened)
    await expect.poll(() => painted(board.locator('.pino-board-over'), '--accent')).toBeGreaterThan(200)
    await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, [], 'scene'))

    // Another build, in which R1 has moved and D2 has gone. Then Compare, from the Map.
    writeFileSync(join(dir, 'ctl', 'board.py'), `${readFileSync(join(dir, 'ctl', 'board.py'), 'utf8')}\n# fake: move R1 3 0\n# fake: remove D2\n`)
    await built(3)
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await page.getByRole('button', { name: 'Builds of ctl' }).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const compare = page.getByRole('region', { name: 'Compare ctl' })
    await expect(compare.getByRole('list', { name: 'What changed' })).toContainText('moves 1 part: R1')
    const side = (number: number): Locator => compare.getByRole('region', { name: `Build #${number}` })

    // Each side's board is its own build's, with a frame round R1 where that build has it.
    await compare.getByRole('tab', { name: 'Board', exact: true }).click()
    for (const number of [2, 3]) {
      const one = side(number).locator('.pino-board')
      await expect(one).toHaveAttribute('data-build', String(number), { timeout: 15_000 })
      await expect(one).toHaveAttribute('data-parts', String(expected.board.footprints - (number === 3 ? 1 : 0)))
      await expect(one).toHaveAttribute('data-moved', 'R1')
      await expect(one.locator('.pino-board-notes')).toContainText('Marked as moved between #2 and #3: R1.')
      // Nothing is selected, so what is in ink over the board is the frame.
      await expect.poll(() => painted(one.locator('.pino-board-over'), '--ink')).toBeGreaterThan(20)
    }

    // The older side's schematic marks the part that has gone; the newer side added none.
    await compare.getByRole('tab', { name: 'Schematic', exact: true }).click()
    await expect(side(2).locator('[data-compared="D2"] text')).toHaveText('removed')
    await expect(side(2).locator('[data-compared] rect')).toHaveCount(1)
    await expect(side(2).locator('[data-compared="D2"] rect')).toBeVisible()
    await expect(side(2).locator('.pino-sheet-note')).toContainText('Removed in #3: D2.')
    await expect(side(3).locator('.pino-sheet-note')).toContainText('No part was added since #2.')
    await expect(side(3).locator('[data-compared]')).toHaveCount(0)

    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})
