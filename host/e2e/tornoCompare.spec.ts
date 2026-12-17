// A cut part of torno's with a shown size, in Compare (`pnpm build` first): each side draws the cut faces and the size of
// its own build. The toolkit is a copy of the built one with a few lines over its UI, which read what each layer attached
// has drawn, and of which build. The engine is its stand-in, so no Python runs; the agent is never run, the window is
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
  /** The layers attached, each with the build its scene was drawing as it was attached. */
  const attached = new Set()
  if (probes) {
    probes.drawn = () => {
      const sides = {}
      for (const { group, build } of attached) {
        group.traverse((one) => {
          const [kind, name] = one.name.split(':')
          const said =
            kind === 'fill' ? 'cut of ' + name + ' from #' + one.userData.build
            : kind === 'dimension' ? 'size from #' + one.userData.build + (one.userData.dimmed ? ', dimmed' : '')
            : null
          if (said) (sides['#' + build] ??= new Set()).add(said)
        })
      }
      return Object.fromEntries(Object.entries(sides).map(([side, said]) => [side, [...said].sort()]))
    }
  }
  const register = (kind, def) =>
    host.scene.layers.register(kind, {
      attach(layer, ctx) {
        const one = { group: layer.group, build: ctx.build?.number }
        attached.add(one)
        const detach = def.attach(layer, ctx)
        return () => {
          attached.delete(one)
          detach?.()
        }
      }
    })
  torno(probes ? { ...host, scene: { ...host.scene, layers: { register } } } : host)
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

const drawn = (page: Page) => page.evaluate(() => (window.__moldaTest!.probes as unknown as { drawn(): Record<string, string[]> }).drawn())

test("each side of Compare draws the cut faces and the shown size of its own build", async () => {
  test.setTimeout(120_000)
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: watchedTorno(), MOLDA_TORNO_KERNEL: join(TORNO, 'test', 'fake-kernel.mjs') } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    const built = async (number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item: 'box' })).content[0].text, { timeout: 30_000 }).toContain(`box #${number} ok`)
    }
    await built(1)
    // #2 is the stand-in's cube alone; #3 has a second part, the lid.
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await built(2)
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: moved\n')
    await built(3)
    const shown = await call('torno_dimension_show', { item: 'box', measure: 'distance', a: 'box/placeholder/F0', b: 'box/placeholder/F1' })
    expect(shown.isError, shown.content[0].text).toBeFalsy()

    // The person cuts the part on its page, and the cut stays as they go to compare.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    const own = page.getByRole('region', { name: 'Item box' })
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
    // torno's own Section, in its toolkit's group: the bar has the app's Section too.
    await own.getByRole('toolbar', { name: 'Tools of the view' }).locator('[data-group="toolkits"]').getByRole('button', { name: 'Section', exact: true }).click({ timeout: 30_000 })
    await expect.poll(() => drawn(page), { timeout: 30_000 }).toEqual({ '#3': ['cut of lid from #3', 'cut of placeholder from #3', 'size from #3'] })

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Map', exact: true }).click()
    await page.getByRole('button', { name: 'Builds of box' }).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const compare = page.getByRole('region', { name: 'Compare box' })
    await expect(compare.getByRole('region', { name: 'Build #2' })).toBeVisible()
    await expect.poll(() => drawn(page), { timeout: 30_000 }).toEqual({
      '#2': ['cut of placeholder from #2', 'size from #2, dimmed'],
      '#3': ['cut of lid from #3', 'cut of placeholder from #3', 'size from #3']
    })
  } finally {
    await app.close()
  }
})
