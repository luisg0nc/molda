// `look` in the real window, through the app's MCP server, with the example toolkit (`pnpm build` first): a picture of
// the Assembly, drawn off the screen with WebGL, and one of a toolkit's view by its own capture. The window is never
// shown and no screenshot is taken: what is read is the PNG the tool answers.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL, newSession, say, screen, sizeOf, status, type ToolResult } from './helpers'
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

/** Waits for the first build of each of these notes, which is what the 3D views draw of it. */
async function built(call: Awaited<ReturnType<typeof calls>>, ids: string[]): Promise<void> {
  for (const id of ids) await expect.poll(async () => (await call('builds', { item: id })).content[0]!.text).toContain(`${id} #1 ok`)
}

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

/** The PNG a `look` answered, with its line. */
async function pictureIn(page: Page, result: ToolResult, line: string, size: { width: number; height: number }): Promise<string> {
  expect(result.content[0]).toEqual({ type: 'text', text: line })
  expect(result.isError).toBeFalsy()
  expect(result.content).toHaveLength(2)
  const { data, mimeType } = result.content[1]
  expect(mimeType).toBe('image/png')
  expect(sizeOf(Buffer.from(data!, 'base64'))).toEqual(size)
  expect(await drawnOn(page, data!)).toBeGreaterThan(500)
  return data!
}

/** Why the window gets no WebGL, which a picture of a 3D view needs, asked of the page since no scene is on show. */
const noWebGL = (page: Page): Promise<string | null> =>
  page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null))

test('look answers a picture of the Assembly with the selection and the layers, and moves no view', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const call = await calls(app, page)
    // Once the example's UI is up, its layer is there for any scene.
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await noWebGL(page))
    await built(call, ['todo', 'ideas'])
    await call('select', { refs: ['todo/title'] })
    await call('mark_add', { ref: 'ideas/title', note: 'here' })

    const whole = await pictureIn(page, await call('look', { view: 'assembly' }), 'assembly, 1280x800.', { width: 1280, height: 800 })
    // The example's ring, once for each note, and the selection in the accent colour.
    expect(await page.evaluate(() => window.__moldaTest!.pictured())).toMatchObject({
      view: 'assembly',
      drawn: ['todo', 'ideas'],
      layers: { todo: 1, ideas: 1 },
      highlighted: ['todo/title'],
      pins: 1
    })
    const framed = await pictureIn(page, await call('look', { view: 'assembly', ref: 'ideas/title', size: 600 }), 'assembly, ideas/title framed, 600x375.', {
      width: 600,
      height: 375
    })
    expect(framed).not.toBe(whole)
    await pictureIn(page, await call('look', { view: 'todo/scene', camera: { position: [0, 0, 200], target: [0, 0, 0] } }), 'todo/scene, 1280x800.', {
      width: 1280,
      height: 800
    })
    expect(await page.evaluate(() => window.__moldaTest!.pictured())).toMatchObject({ view: 'todo/scene', drawn: ['todo'] })

    // The person is where they were, and no scene was put on their screen.
    await expect(page.getByRole('region', { name: 'Items' })).toBeVisible()
    expect(await page.evaluate(() => window.__moldaTest!.scene())).toBeNull()
    expect(await call('look', { view: 'map' })).toMatchObject({ isError: true, content: [{ text: 'map cannot be pictured yet.' }] })
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test("look answers a toolkit view's own picture, on the screen or not, with the options its main side takes", async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const call = await calls(app, page)
    const size = { width: 1280, height: 800 }
    const short = await pictureIn(page, await call('look', { view: 'todo/text', options: { lines: 3 } }), 'todo/text, 1280x800.', size)
    const whole = await pictureIn(page, await call('look', { view: 'todo/text' }), 'todo/text, 1280x800.', size)
    expect(await drawnOn(page, whole)).toBeGreaterThan(await drawnOn(page, short))
    // The view was mounted for the picture alone.
    await expect(page.locator('.example-note')).toHaveCount(0)

    expect(await call('look', { view: 'todo/text', options: { lines: 41 } })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('The options of todo/text are wrong:') }] })

    // And of the view the person has on screen, which stays as it is.
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item todo' })
    await item.getByRole('tab', { name: 'Text', exact: true }).click()
    await expect(item.getByRole('tabpanel').locator('pre')).toContainText('# todo')
    await pictureIn(page, await call('look', { view: 'todo/text', options: { lines: 1 } }), 'todo/text, 1280x800.', size)
    await expect(page.locator('.example-note')).toHaveCount(1)
  } finally {
    await app.close()
  }
})

test('the line of a picture of the Assembly is followed by the items it could not draw, each with why', async () => {
  const dir = projectOfNotes()
  rmSync(join(dir, 'ideas'), { recursive: true })
  const { app, page } = await launch({ project: dir })
  try {
    const call = await calls(app, page)
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await noWebGL(page))
    await built(call, ['todo'])
    await pictureIn(page, await call('look', { view: 'assembly' }), 'assembly, 1280x800.\nNot drawn: ideas (The folder ideas is not there).', { width: 1280, height: 800 })
  } finally {
    await app.close()
  }
})

test('the agent is given the picture and its line', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    await say(page, 'tool mcp__molda__look {"view":"todo/text","size":400}')
    const card = screen(page).locator('.chat-tool[data-own]')
    await expect(card).toHaveAttribute('data-state', 'done')
    await expect(status(page)).toHaveText('Idle')
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText('todo/text, 400x250.')
  } finally {
    await app.close()
  }
})
