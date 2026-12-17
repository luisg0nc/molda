// The handle of torno's section rule in the real window (`pnpm build` first): a drag of it moves the plane, which the
// field in the Section tool's card follows, the camera stays, and Escape puts the plane back. The toolkit is a copy of the built
// one with a few lines over its UI, which note where on the screen the handle it makes a target is drawn. The engine is
// its stand-in, so no Python runs; the agent is never run, the window is never shown, and no screenshot is taken.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const TORNO = resolve(__dirname, '../../toolkits/torno')

const PROBE = `
import { activate as torno } from './ui.js'

export function activate(host) {
  const probes = globalThis.__moldaTest?.probes
  const { three } = host.scene
  /** Notes where a target is drawn, each time it is, beside whatever it does as it is drawn. */
  const watch = (target) => {
    const drawn = target.onBeforeRender
    target.onBeforeRender = function (renderer, scene, camera, ...rest) {
      drawn.call(this, renderer, scene, camera, ...rest)
      const size = renderer.getSize(new three.Vector2())
      const at = target.getWorldPosition(new three.Vector3()).project(camera)
      probes.handle = { x: ((at.x + 1) / 2) * size.x, y: ((1 - at.y) / 2) * size.y }
      probes.eye = camera.position.toArray().map((n) => Math.round(n * 1000) / 1000)
    }
  }
  const watched = (layer) => ({
    group: layer.group,
    onPointer: (fn) => layer.onPointer(fn),
    redraw: () => layer.redraw(),
    targets: { add: (target) => (watch(target), layer.targets.add(target)), remove: (target) => layer.targets.remove(target) }
  })
  const layers = { register: (kind, def) => host.scene.layers.register(kind, { attach: (layer, ctx) => def.attach(watched(layer), ctx) }) }
  torno(probes ? { ...host, scene: { ...host.scene, layers } } : host)
}
`

/** A folder of toolkits with torno alone, its UI under the few lines above. */
function watchedTorno(): string {
  const folder = tempFolder('toolkits')
  const copy = join(folder, 'torno')
  mkdirSync(copy)
  for (const part of ['toolkit.json', 'dist', 'skill', 'icons']) cpSync(join(TORNO, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
  // The engine's process starts in this folder; the stand-in reads nothing of it.
  mkdirSync(join(copy, 'engine'))
  const manifest = join(copy, 'toolkit.json')
  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), ui: 'dist/probe.js' }))
  writeFileSync(join(copy, 'dist', 'probe.js'), PROBE)
  return folder
}

const probe = (page: Page, key: 'handle' | 'eye') => page.evaluate((name) => (window.__moldaTest!.probes as unknown as Record<string, unknown>)[name], key)
const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

test("a drag of the section rule's handle moves the plane, and Escape puts it back", async () => {
  test.setTimeout(120_000)
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: watchedTorno(), MOLDA_TORNO_KERNEL: join(TORNO, 'test', 'fake-kernel.mjs') } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    // The stand-in's part: a cube of 20 mm, once the source says nothing it takes for none.
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    const own = page.getByRole('region', { name: 'Item box' })
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)

    // Taken up in the bar, the Section tool cuts, and its card stands.
    // torno's own Section, in its toolkit's group: the bar has the app's Section too.
    const tool = own.getByRole('toolbar', { name: 'Tools of the view' }).locator('[data-group="toolkits"]').getByRole('button', { name: 'Section', exact: true })
    await tool.click({ timeout: 30_000 })
    const card = own.locator('.scene-tool-cards').getByRole('region', { name: 'Section', exact: true })
    // The card makes a field for the axis it cut across.
    await card.getByRole('group', { name: 'Axis' }).getByRole('button', { name: 'X', exact: true }).click({ timeout: 30_000 })
    const field = card.getByRole('textbox')
    await expect(field).toBeVisible()
    const start = await field.inputValue()
    await expect.poll(() => probe(page, 'handle'), { timeout: 30_000 }).toBeDefined()

    /** The handle's place in the page, once the view has stopped changing shape and the handle is drawn in its place. */
    const handle = async (): Promise<{ x: number; y: number }> => {
      await drawn(page)
      const view = (await own.locator('.scene-view canvas').boundingBox())!
      const at = (await probe(page, 'handle')) as { x: number; y: number }
      return { x: view.x + at.x, y: view.y + at.y }
    }
    /** Which way on the screen the handle goes as the plane goes up its axis: by the field's arrow keys, there and back. */
    const along = async (): Promise<{ x: number; y: number }> => {
      const from = await handle()
      await field.press('ArrowUp')
      await expect(field).not.toHaveValue(start)
      const to = await handle()
      await field.press('ArrowDown')
      await expect(field).toHaveValue(start)
      return { x: to.x - from.x, y: to.y - from.y }
    }

    const millimetre = await along()
    expect(Math.hypot(millimetre.x, millimetre.y)).toBeGreaterThan(1)
    const from = await handle()
    const eye = JSON.stringify(await probe(page, 'eye'))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + millimetre.x * 4, from.y + millimetre.y * 4, { steps: 8 })
    // Four millimetres up the axis, give or take what perspective makes of a straight line of pixels.
    await expect.poll(async () => Number(await field.inputValue()) - Number(start)).toBeGreaterThan(3)
    expect(Number(await field.inputValue()) - Number(start)).toBeLessThan(5)
    await page.mouse.up()
    const left = await field.inputValue()
    await drawn(page)
    expect(JSON.stringify(await probe(page, 'eye'))).toBe(eye)

    // A second drag, which Escape ends: the first Escape lets go of the tool, and the next puts the plane back where
    // this drag found it.
    const again = await handle()
    await page.mouse.move(again.x, again.y)
    await page.mouse.down()
    await page.mouse.move(again.x - millimetre.x * 6, again.y - millimetre.y * 6, { steps: 8 })
    await expect(field).not.toHaveValue(left)
    await page.keyboard.press('Escape')
    await expect(tool).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await page.mouse.move(again.x, again.y + 40, { steps: 4 })
    await page.mouse.up()
    await drawn(page)
    // Let go, the cut stays; taken up again, its card says where.
    await tool.click()
    await expect(field).toHaveValue(left)
    expect(JSON.stringify(await probe(page, 'eye'))).toBe(eye)

    // The chip of the cut takes it alone off, and the card follows: it has no plane to place.
    const cut = own.getByRole('list', { name: 'Scene controls' }).locator('[data-chip="clip:box"]')
    await expect(cut).toHaveText('CutClear')
    await cut.getByRole('button', { name: 'Clear the cut of box', exact: true }).click()
    await expect(cut).toHaveCount(0)
    await expect(field).toHaveCount(0)
  } finally {
    await app.close()
  }
})
