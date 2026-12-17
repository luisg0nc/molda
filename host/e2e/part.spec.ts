// A part of the toolkit that comes with MOLDA, from nothing to the shared scene: made, saved by the stand-in agent,
// built and drawn (`pnpm build` first). The engine is the toolkit's stand-in, which speaks the real one's frames: no
// Python runs, and never the real claude.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL, newSession, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

interface Recorded {
  number: number
  status: string
  verdict: string
  sources: Record<string, string>
}

/** The records of `box`'s builds on disk. */
function records(dir: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}
const verdicts = (dir: string): string[] => records(dir).map(({ number, status, verdict }) => `${number} ${status}: ${verdict}`)

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

test('a part is made, saved by the agent, built, and drawn in the Assembly', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: STAND_IN } })
  try {
    const call = await calls(app, page)
    const made = await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })
    expect(made.isError).toBeFalsy()
    // A new part is empty: it builds, well, to nothing.
    expect(readFileSync(join(dir, 'box', 'box.py'), 'utf8').split('\n').filter((line) => line !== '' && !line.startsWith('#'))).toEqual([])
    await expect.poll(() => verdicts(dir)).toEqual(['1 ok: Nothing to show yet: the model file defines no part.'])

    // The Map says nothing is built. The Assembly draws it not at all, and says so in a line. Its own page shows it.
    const map = page.getByRole('region', { name: 'Items' })
    await expect(map.locator('[data-item="box"] .item-build')).toContainText('#1 ok, nothing built yet')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    await expect(assembly).toContainText('Nothing is placed or built yet.')
    await expect(assembly.getByRole('region', { name: 'Not placed yet' })).toContainText('box')
    await expect(assembly.locator('.scene-view')).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    const own = page.getByRole('region', { name: 'Item box' })
    await expect(own.locator('.scene-empty')).toHaveText('Nothing built yet.')
    await expect(own.getByRole('list', { name: 'Not drawn' })).toHaveCount(0)
    // The toolkit's UI module loads in the app's window, and its panels stand beside the part.
    await expect(own.getByRole('region', { name: 'Checks', exact: true })).toContainText('Nothing built yet.')
    // The Parameters panel is built: it reads the fields of the build, which the stand-in says are one.
    await expect(own.getByRole('region', { name: 'Parameters', exact: true }).locator('[data-param="size"]')).toContainText('mm')

    // Placed while it is still empty, the Assembly's scene says the same, in the place of its grid.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly' }).click()
    await assembly.getByRole('button', { name: 'Place box' }).click()
    await expect(assembly.getByRole('region', { name: 'Not placed yet' })).toHaveCount(0)
    await expect(assembly.locator('.scene-empty')).toHaveText('Nothing built yet.')
    expect((JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: Array<{ frame: unknown }> }).items[0].frame).toEqual({ position: [0, 0, 0], rotation: [0, 0, 0] })
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()

    await newSession(page)
    // The stand-in engine fails a model that says so, as a model with a Python error fails the real one.
    await turn(page, 'write box/box.py # stand-in: bad')
    await expect.poll(() => verdicts(dir).at(-1)).toBe('2 failed: Python error in the model')
    await turn(page, 'write box/box.py # stand-in: fine, the same cube saved again')
    await expect.poll(() => verdicts(dir).at(-1)).toBe('3 ok: Made 1 part in 0.1 s.')

    // Each build has a folder of its own, the failed one's with nothing in it.
    const builds = join(dir, '.molda', 'torno', 'builds', 'box')
    expect(readdirSync(builds).sort()).toEqual(['1', '2', '3'])
    expect(['1', '2', '3'].map((n) => readdirSync(join(builds, n)).sort())).toEqual([['facts.json', 'params.json'], [], ['faces.json', 'facts.json', 'params.json', 'part.glb', 'part.refs.json', 'prints.json', 'solids']])
    const hash = records(dir).at(-1)!.sources['box.py']
    expect(existsSync(join(dir, '.molda', 'history', 'files', hash.slice(0, 2), hash))).toBe(true)
    // Python wrote nothing into the item's folder.
    expect(readdirSync(join(dir, 'box'))).toEqual(['box.py'])

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
    expect((await scene(page))!.drawn).toEqual(['box'])

    // The ref map is read: a ref of a face of the build is on the cube that is drawn.
    const selected = await call('select', { refs: ['box/placeholder/F5'] })
    expect(selected.isError).toBeFalsy()
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['box/placeholder/F5'])
    // One the build has not is refused, by what the kind says of its refs.
    const refused = await call('show', { view: 'assembly', ref: 'box/placeholder/F6' })
    expect(refused.content[0].text).toContain("box/placeholder/F6 is not one of box's.")
    expect((await call('show', { view: 'assembly', ref: 'box/placeholder/F5' })).isError).toBeFalsy()

    // A value is tried from the panel: the part is built with it, and the model file is left as it was.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    const params = own.getByRole('region', { name: 'Parameters', exact: true })
    const size = params.getByRole('spinbutton', { name: 'Try size' })
    await expect(size).toHaveValue('20')
    const model = readFileSync(join(dir, 'box', 'box.py'), 'utf8')
    await size.fill('24')
    await size.press('Enter')
    await expect.poll(() => verdicts(dir).at(-1)).toBe('4 ok: Made 1 part in 0.1 s.')
    expect((records(dir).at(-1) as Recorded & { data: { overrides: unknown } }).data.overrides).toEqual({ size: { value: 24, default: 20 } })
    expect(JSON.parse(readFileSync(join(dir, '.molda', 'torno', 'params', 'box.json'), 'utf8'))).toEqual({ format: 1, overrides: { size: { value: 24, default: 20 } } })
    expect(readFileSync(join(dir, 'box', 'box.py'), 'utf8')).toBe(model)
    await expect(params).toContainText('The file has 20 mm.')

    // The agent tries another value: it is answered, and nothing is kept or built.
    const tried = await call('torno_try_params', { item: 'box', set: { size: 30 }, measure: [{ kind: 'volume', a: 'placeholder' }] })
    expect(tried.content[0].text).toContain('Tried size=30.0 (file 20.0) on box and threw it away')
    expect(tried.content[0].text).toContain('volume 8000 mm³')
    expect(records(dir)).toHaveLength(4)

    // The pointer rests on the row: the layer reads the build's own files in the window, to tint what the value drives.
    const faults: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') faults.push(message.text())
    })
    const read = page.waitForRequest((request) => request.url().endsWith('/box/4/part.refs.json'))
    await params.locator('[data-param="size"]').hover()
    await read
    await expect(params.locator('[data-param="size"] [role="status"]')).toHaveCount(0)
    expect(faults).toEqual([])

    await params.getByRole('button', { name: 'Reset size' }).click()
    await expect.poll(() => verdicts(dir).at(-1)).toBe('5 ok: Made 1 part in 0.1 s.')
    await expect(size).toHaveValue('20')
    await expect(params).not.toContainText('The file has')

    // The model's own checks stand in the Checks panel, the failing one first, and a press selects its part.
    // A rebuild with a scene on screen: after it, software WebGL can keep the window busy for several seconds.
    await turn(page, 'write box/box.py # stand-in: checked', 30_000)
    await expect.poll(() => verdicts(dir).at(-1)).toBe('6 ok: Made 1 part in 0.1 s.')
    const rows = own.getByRole('region', { name: 'Checks', exact: true }).getByRole('button', { name: /passes|fails/ })
    await expect(rows).toHaveText([/walls.*fails.*20 mm, wanted at least 25 mm/, /one solid.*passes/])
    await rows.first().click()
    await expect
      .poll(() => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs))
      .toEqual(['box/placeholder'])
    // And one is checked by torno's own tool.
    const check = await call('torno_check', { item: 'box', kind: 'mesh', a: 'placeholder' })
    expect(check.content[0].text).toBe('On #6: mesh of box/placeholder: closed, 12 triangles.')
  } finally {
    await app.close()
  }
})
