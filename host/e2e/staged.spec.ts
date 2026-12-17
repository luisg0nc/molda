// A staged Assembly in the real app (`pnpm build` first), with the example toolkit: a toolkit's view that stages the
// Assembly through `host.scene.stage`, and an export whose `make` takes a staged `look`. What is drawn is read through
// `window.__moldaTest`, never by a screenshot, and the window is never shown.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL, sizeOf } from './helpers'
import { launch, tempProject } from './launch'

/** A project with two notes, the second 60 mm along X. */
function projectOfNotes(): string {
  const dir = tempProject()
  for (const id of ['todo', 'ideas']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n\none\ntwo\nthree\n`)
  }
  const note = (id: string, x = 0) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [x, 0, 0], rotation: [0, 0, 0] } })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [note('todo'), note('ideas', 60)] }))
  return dir
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name, exact: true })
const staged = (page: Page) => page.evaluate(() => window.__moldaTest!.staged())

/** How many pixels of a PNG differ from its first, decoded by the window: none of a blank one. */
const drawnOn = (page: Page, base64: string): Promise<number> =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const on = canvas.getContext('2d')!
    on.drawImage(bitmap, 0, 0)
    const pixels = new Uint32Array(on.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer)
    return pixels.reduce((count, pixel) => count + (pixel === pixels[0] ? 0 : 1), 0)
  }, base64)

/** Why the window gets no WebGL, which a 3D view needs, asked of the page since no scene may be on show. */
const noWebGL = (page: Page): Promise<string | null> =>
  page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null))

/** Waits for the first build of each of these notes, which is what the 3D views draw of it. */
async function built(call: Awaited<ReturnType<typeof calls>>, ids: string[]): Promise<void> {
  for (const id of ids) await expect.poll(async () => (await call('builds', { item: id })).content[0]!.text).toContain(`${id} #1 ok`)
}

test('a note\'s Stage view draws the Assembly staged: ideas lifted and lit, its hole hidden, a label, and the Assembly left as the person had it', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await noWebGL(page))
    await built(await calls(app, page), ['todo', 'ideas'])

    // The person's Assembly: exploded, and with todo switched off.
    await nav(page, 'Assembly').click()
    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const explode = bar.getByRole('button', { name: 'Explode', exact: true })
    await explode.click()
    await expect(explode).toHaveAttribute('aria-pressed', 'true')
    const items = page.getByRole('region', { name: 'Items' })
    const todoSwitch = items.getByRole('switch', { name: 'Draw todo', exact: true })
    await todoSwitch.uncheck()
    await expect(todoSwitch).not.toBeChecked()
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.scene()?.drawn)).toEqual(['ideas'])

    // The Stage view of ideas: both items, ideas lifted 30 mm, its hole hidden, lit, and named.
    await nav(page, 'Map').click()
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ideas', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ideas' })
    await item.getByRole('tab', { name: 'Stage', exact: true }).click()
    await expect.poll(async () => (await staged(page)).length).toBe(1)
    await expect
      .poll(async () => (await staged(page))[0]?.drawn)
      .toEqual(['todo', 'ideas'])
    const [report] = await staged(page)
    expect(report).toMatchObject({ toolkit: 'example', problem: null, hidden: { ideas: ['ideas/hole'] }, notDrawn: [] })
    // The note is lit whole: its refs, and none of todo's.
    expect(report!.highlighted).toEqual(expect.arrayContaining(['ideas/title']))
    expect(report!.highlighted.every((ref) => ref.startsWith('ideas/'))).toBe(true)
    expect(report!.labels).toEqual([{ ref: 'ideas', text: 'ideas', shown: true }])
    expect(Object.keys(report!.frames).sort()).toEqual(['ideas', 'todo'])
    report!.frames.todo!.forEach((mm, i) => expect(mm).toBeCloseTo([0, 0, 0][i]!, 3))
    report!.frames.ideas!.forEach((mm, i) => expect(mm).toBeCloseTo([60, 0, 30][i]!, 3))

    // The camera is the toolkit's to move, and it hears the move.
    await item.locator('.example-from-above').click()
    // Straight down the controls keep the camera off the pole by a hair, so the numbers come back close, not equal.
    await expect
      .poll(async () => {
        const { position, target } = (await staged(page))[0]!.camera
        return [...position, ...target].map((mm, i) => Math.abs(mm - [30, 0, 400, 30, 0, 0][i]!) < 0.1)
      })
      .toEqual([true, true, true, true, true, true])
    await expect(item.locator('.example-camera')).toHaveText('30, 0, 400')

    // The Assembly is as the person had it: still exploded, todo still off.
    await nav(page, 'Assembly').click()
    await expect(explode).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByLabel('How far the items move apart')).toBeVisible()
    await expect(items.getByRole('switch', { name: 'Draw todo', exact: true })).not.toBeChecked()
    await expect(items.getByRole('switch', { name: 'Draw ideas', exact: true })).toBeChecked()
    // Left, the view is no more.
    expect(await staged(page)).toEqual([])
    await nav(page, 'Map').click()
    expect(await staged(page)).toEqual([])
  } finally {
    await app.close()
  }
})

test('a stage that names an item whose kind draws nothing leaves it out and says so over the view', async () => {
  const dir = projectOfNotes()
  // A tally of the example (SDK 1.4) draws nothing: the note's Stage view, which names every item, cannot draw it.
  mkdirSync(join(dir, 'sum'))
  writeFileSync(join(dir, 'sum', 'tally.json'), JSON.stringify({ reads: ['todo'] }))
  const file = JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: unknown[] }
  file.items.push({ id: 'sum', toolkit: 'example', kind: 'tally', folder: 'sum' })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify(file))
  const { app, page } = await launch({ project: dir })
  try {
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await noWebGL(page))
    await built(await calls(app, page), ['todo', 'ideas'])

    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ideas', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ideas' })
    await item.getByRole('tab', { name: 'Stage', exact: true }).click()
    await expect.poll(async () => (await staged(page))[0]?.drawn).toEqual(['todo', 'ideas'])
    expect((await staged(page))[0]!.notDrawn).toEqual([{ id: 'sum', problem: 'its kind draws nothing' }])
    await expect(item.locator('.molda-stage-line')).toHaveText('sum: Nothing to draw (its kind draws nothing)')
  } finally {
    await app.close()
  }
})

test("an export's make takes a staged look", async () => {
  const dir = projectOfNotes()
  const { app, page } = await launch({ project: dir })
  try {
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await noWebGL(page))
    await built(await calls(app, page), ['todo', 'ideas'])

    await nav(page, 'Export').click()
    await page.locator('.export-table tr[data-item="ideas"]').getByRole('cell').first().click()
    const ideas = page.getByRole('region', { name: 'Exports of ideas' })
    await expect(ideas).toContainText('Newest good build: #1')
    const fold = ideas.locator('details.export-fold').filter({ has: page.locator('summary', { hasText: 'Options and pieces' }) })
    if ((await fold.getAttribute('open')) === null) await fold.locator('summary').first().click()
    await ideas.getByRole('group', { name: 'Export' }).getByText('Staged picture').click()
    await ideas.getByRole('button', { name: 'Make Staged picture from ideas' }).click()
    await expect(ideas.getByRole('list', { name: 'Sets of ideas' })).toContainText('#1 · Staged picture')

    // The picture the app took: the Assembly staged, ideas lit, its name over it.
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.pictured())).toMatchObject({
      view: 'assembly',
      staged: true,
      drawn: ['todo', 'ideas'],
      labels: ['ideas']
    })
    const lit = (await page.evaluate(() => window.__moldaTest!.pictured()))!.highlighted
    expect(lit).toEqual(expect.arrayContaining(['ideas/title']))
    expect(lit.every((ref) => ref.startsWith('ideas/'))).toBe(true)

    // And the file the toolkit's make wrote into the set's folder: the size it asked for, with something drawn.
    const folder = join(dir, '.molda', 'example', 'exports', 'ideas')
    const file = readdirSync(folder, { recursive: true, encoding: 'utf8' }).find((name) => name.endsWith('staged.png'))
    expect(file).toBeDefined()
    const png = readFileSync(join(folder, file!))
    expect(sizeOf(png)).toEqual({ width: 800, height: 500 })
    expect(await drawnOn(page, png.toString('base64'))).toBeGreaterThan(500)
  } finally {
    await app.close()
  }
})
