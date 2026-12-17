// torno's "As printed" in the real window (`pnpm build` first): the Layout choice in the bar on a part's view, its menu,
// what the view draws, and the bed's outline under it. A part with no other layout has no Layout tool. The toolkit is a copy of the built one with a few lines over its UI, which note what each of its
// layers holds, scene by scene. The engine is its stand-in, so no Python runs; the agent is never run, the window is
// never shown, and no screenshot is taken.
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
  const attached = new Set()
  if (probes) {
    // The names of what torno's layers draw in the scenes that are on, with what each scene draws of its item.
    probes.layers = () => [...attached].flatMap(({ group, ctx }) => group.children.map((child) => ctx.item.id + ' ' + ctx.alternate + ' ' + child.name))
  }
  const layers = {
    register: (kind, def) =>
      host.scene.layers.register(kind, {
        attach(layer, ctx) {
          const one = { group: layer.group, ctx }
          attached.add(one)
          const detach = def.attach(layer, ctx)
          return () => (attached.delete(one), detach())
        }
      })
  }
  torno({ ...host, scene: { ...host.scene, layers } })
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

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
/** What torno's layers of the bed hold, each with its item and what its scene draws. */
const beds = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window.__moldaTest!.probes as unknown as { layers(): string[] }).layers().filter((one) => one.endsWith(' bed')))

test('a part with a print layout shows As printed with the bed under it; one without has no Layout tool', async () => {
  test.setTimeout(120_000)
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: watchedTorno(), MOLDA_TORNO_KERNEL: join(TORNO, 'test', 'fake-kernel.mjs') } })
  try {
    const call = await calls(app, page)
    for (const id of ['box', 'lone']) expect((await call('item_new', { toolkit: 'torno', kind: 'part', id })).isError).toBeFalsy()
    writeFileSync(join(dir, 'box', 'making.json'), JSON.stringify({ format: 1, process: 'print', print: { down: '-z' }, bed: [220, 220] }))
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: plated\n')
    writeFileSync(join(dir, 'lone', 'lone.py'), '# stand-in: fine\n')
    const built = async (item: string, number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item })).content[0]!.text, { timeout: 30_000 }).toContain(`${item} #${number} ok`)
    }

    const nav = page.getByRole('navigation', { name: 'Project' })
    await nav.getByRole('link', { name: 'box' }).click()
    const own = page.getByRole('region', { name: 'Item box' })
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    needsWebGL((await scene(page))!.problem)

    const bar = own.getByRole('toolbar', { name: 'Tools of the view' })
    const layout = bar.getByRole('button', { name: 'Layout', exact: true })
    const menu = page.getByRole('menu', { name: 'Layout' })
    const take = async (name: string): Promise<void> => {
      await layout.click({ timeout: 30_000 })
      await menu.getByRole('menuitem', { name, exact: true }).click()
    }
    await expect(layout).toBeVisible({ timeout: 30_000 })
    expect((await scene(page))!.alternates).toEqual([])
    expect(await beds(page)).toEqual([])

    await layout.click()
    await expect(menu.getByRole('menuitem')).toHaveText(['Assembly', 'As printed'])
    await menu.getByRole('menuitem', { name: 'As printed', exact: true }).click()
    await expect.poll(async () => (await scene(page))!.alternates).toEqual(['box printables'])
    await expect.poll(() => beds(page), { timeout: 30_000 }).toEqual(['box printables bed'])
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)

    // Parts are not drawn apart there, and the app's Explode says so.
    const explode = bar.getByRole('button', { name: 'Explode', exact: true })
    await explode.click()
    await expect(own.getByRole('region', { name: 'Bench' }).getByRole('group', { name: 'Explode', exact: true }).getByRole('status')).toHaveText('Nothing here moves apart')
    await explode.click()
    await expect(explode).toHaveAttribute('aria-pressed', 'false')

    await take('Assembly')
    await expect.poll(async () => (await scene(page))!.alternates).toEqual([])
    await expect.poll(() => beds(page)).toEqual([])

    // A later build that drops the print layout goes back, and the choice is no longer offered.
    await take('As printed')
    await expect.poll(async () => (await scene(page))!.alternates).toEqual(['box printables'])
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await built('box', 2)
    await expect.poll(async () => (await scene(page))!.alternates).toEqual([])
    await expect(layout).toHaveCount(0)
    await expect.poll(() => beds(page)).toEqual([])

    // A part that never had one has no Layout tool.
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await nav.getByRole('link', { name: 'lone' }).click()
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: 30_000 }).toEqual(['lone'])
    const other = page.getByRole('region', { name: 'Item lone' })
    await expect(other.getByRole('toolbar', { name: 'Tools of the view' })).toBeVisible()
    await expect(other.getByRole('button', { name: 'Layout', exact: true })).toHaveCount(0)
    expect((await scene(page))!.alternates).toEqual([])
  } finally {
    await app.close()
  }
})
