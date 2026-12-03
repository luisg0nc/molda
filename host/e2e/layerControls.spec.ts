// A layer draws from the controls of the scene it is in, with the example toolkit's own layer in the real window
// (`pnpm build` first): the square it draws where a note is cut is in a picture asked with a clip while the window has
// none, and in none asked without one while the window has one. A second toolkit, written here, asks for the pictures
// and cuts the window. The agent is never run, the window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const CUT = `{ at: [0, 0, 1], normal: [0, 0, 1] }`

const MAIN = `
export function activate(host) {
  const picture = (name, controls) =>
    host.tools.register({
      name, description: 'A picture of the Assembly.', input: {},
      run: async (_input, { project }) => {
        const taken = await host.scene.look(project, { view: 'assembly', ...(controls ? { controls } : {}) })
        return { text: 'Taken.', images: [{ data: taken.data, mimeType: taken.mimeType }] }
      }
    })
  picture('plain', null)
  picture('cut', { todo: { clip: ${CUT} } })
}
`

const UI = `
export function activate(host) {
  const probes = globalThis.__moldaTest?.probes
  if (probes) probes.cutter = (clip) => host.scene.controls.set('todo', { clip })
}
`

/** A project of one note, with the example toolkit and the one that cuts it. */
function projectAndToolkits(): { project: string; toolkits: string } {
  const toolkits = exampleToolkitAlone()
  const manifest = { id: 'cutter', name: 'Cutter', version: '1.0.0', sdk: '^1.0.0', description: 'Cuts a note', dependsOn: [], main: 'main.mjs', ui: 'ui.mjs', items: [], views: [], panels: [] }
  mkdirSync(join(toolkits, 'cutter'))
  writeFileSync(join(toolkits, 'cutter', 'toolkit.json'), JSON.stringify(manifest))
  writeFileSync(join(toolkits, 'cutter', 'main.mjs'), MAIN)
  writeFileSync(join(toolkits, 'cutter', 'ui.mjs'), UI)
  const project = tempProject()
  mkdirSync(join(project, 'todo'))
  writeFileSync(join(project, 'todo', 'note.md'), '# todo\n')
  const items = [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example', 'cutter'], items }))
  return { project, toolkits }
}

/** How many pixels of a PNG are of the colour of the square the example's layer draws where a note is cut. */
const squareIn = (page: Page, base64: string): Promise<number> =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const on = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    on.drawImage(bitmap, 0, 0)
    const pixels = on.getImageData(0, 0, bitmap.width, bitmap.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! < 30 && pixels[i + 1]! > 225 && pixels[i + 2]! > 225) count++
    return count
  }, base64)

test("the example's layer draws where a picture is cut, and where the window alone is cut it draws none in a picture", async () => {
  const { project, toolkits } = projectAndToolkits()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect.poll(() => page.evaluate(() => (window.__moldaTest?.probes as { cutter?: unknown } | undefined)?.cutter !== undefined)).toBe(true)
    // The example's layer is up once its UI is.
    await expect.poll(() => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'example')?.ui?.state)).toBe('loaded')
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    const call = await calls(app, page)
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #1 ok')
    const picture = async (name: string): Promise<number> => {
      const result = await call(name, {})
      expect(result.isError).toBeFalsy()
      expect(await page.evaluate(() => window.__moldaTest!.pictured())).toMatchObject({ drawn: ['todo'], layers: { todo: 1 } })
      return squareIn(page, result.content[1]!.data!)
    }
    const cutter = (clip: string): Promise<void> =>
      page.evaluate((given) => (window.__moldaTest!.probes as unknown as { cutter(clip: unknown): void }).cutter(JSON.parse(given)), clip)

    // The window cuts nothing.
    expect(await picture('cutter_plain')).toBe(0)
    expect(await picture('cutter_cut')).toBeGreaterThan(100)

    // The window cuts, and the pictures are as they were: each draws from its own.
    await cutter(JSON.stringify({ at: [0, 0, 1], normal: [0, 0, 1] }))
    expect(await picture('cutter_plain')).toBe(0)
    expect(await picture('cutter_cut')).toBeGreaterThan(100)
  } finally {
    await app.close()
  }
})
