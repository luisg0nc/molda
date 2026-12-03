// A scan of the toolkit that comes with MOLDA, through the real app (`pnpm build` first): made with the path of a file,
// imported once it is listed, drawn from the `.glb` the toolkit wrote, placed by three clicks in its 3D view, checked
// against a part, and still drawn when its source has moved. The engine and the import process are the toolkit's
// stand-in: no Python runs, and never the real claude.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL, newItemForm, newSession, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const frameOf = (dir: string, id: string): unknown =>
  (JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: Array<{ id: string; frame?: unknown }> }).items.find((item) => item.id === id)?.frame ?? null

test('a scan is imported when made, drawn, placed by its floor with clicks, and checked against a part', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const source = join(tempFolder('scans-source'), 'room.stl')
  writeFileSync(source, 'solid room')
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: STAND_IN, MOLDA_TEST_FILE: source } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    await newSession(page)
    await turn(page, 'write box/box.py # stand-in: fine')
    expect((await call('item_place', { item: 'box', position: [0, 0, 0] })).isError).toBeFalsy()

    const made = await call('item_new', { toolkit: 'torno', kind: 'scan', id: 's1', input: { source } })
    expect(made.isError).toBeFalsy()
    const read = join(dir, '.molda', 'torno', 'scans', 's1', 'read.json')
    await expect.poll(() => existsSync(read)).toBe(true)

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 's1' }).click()
    const own = page.getByRole('region', { name: 'Item s1' })
    const panel = own.getByRole('region', { name: 'Mesh', exact: true })
    // The panel's name is drawn once, by the app: the toolkit draws no heading of its own under it.
    await expect(panel.getByRole('heading', { name: 'Mesh', exact: true })).toHaveCount(1)
    await expect(panel).toContainText('A scan of the real thing.')
    // The mesh was copied into the item's folder, and is read from there: the file it came from is not asked for again.
    expect(readFileSync(join(dir, 's1', 'room.stl'), 'utf8')).toBe('solid room')
    expect(JSON.parse(readFileSync(join(dir, 's1', 'scan.json'), 'utf8'))).toMatchObject({ source: 'room.stl' })
    await expect(panel).toContainText('s1/room.stl')
    await expect(panel).not.toContainText('outside the project')
    await expect(panel).toContainText('12 triangles')
    await expect(panel).toContainText('Not placed.')
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['s1'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)

    // Three real clicks on what is drawn, which the scan's layer hears.
    await panel.getByRole('button', { name: 'Floor', exact: true }).click()
    await expect(panel).toContainText('0 of 3')
    const middle = await page.evaluate(() => window.__moldaTest!.point('s1')!)
    // The point is in the view's pixels, and the mouse takes the page's.
    const view = (await own.locator('.scene-view canvas').boundingBox())!
    for (const [n, [dx, dy]] of [[-25, 0], [25, 5], [0, 30]].entries()) {
      await page.mouse.click(view.x + middle.x + dx, view.y + middle.y + dy)
      if (n < 2) await expect(panel).toContainText(`${n + 1} of 3`)
    }
    await expect(panel).toContainText(/Placed by its floor, level on z 0/)
    expect(frameOf(dir, 's1')).not.toBeNull()

    const clash = await call('torno_scan_clash', { part: 'box', scan: 's1' })
    expect(clash.isError).toBeFalsy()
    expect(clash.content[0].text).toContain('scan points inside the part')

    // A pair: a point on the scan, then the part's own page, and the click there brings the person back.
    const clickMiddle = async (item: string): Promise<void> => {
      await expect.poll(async () => (await scene(page))?.drawn).toEqual([item])
      await expect.poll(async () => (await scene(page))?.loading).toBe(false)
      await expect.poll(() => page.evaluate((id) => window.__moldaTest!.point(id), item)).not.toBeNull()
      const at = await page.evaluate((id) => window.__moldaTest!.point(id)!, item)
      const box = (await page.getByRole('region', { name: `Item ${item}` }).locator('.scene-view canvas').boundingBox())!
      await page.mouse.click(box.x + at.x, box.y + at.y)
    }
    await panel.getByRole('button', { name: 'Pairs', exact: true }).click()
    await expect(panel).toContainText('Pair 1: click a point on the mesh.')
    await clickMiddle('s1')
    await expect(panel).toContainText('Now click the same spot on a part.')
    await panel.getByRole('button', { name: 'Pick on box' }).click()
    await expect(page.getByRole('region', { name: 'Item box' })).toBeVisible()
    await clickMiddle('box')
    await expect(panel).toContainText('Pair 1: on box/placeholder')
    await expect(panel).toContainText('Pair 2: click a point on the mesh.')
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click()

    // The copy moves: the scan stays drawn from what was imported, and its panel says so.
    renameSync(join(dir, 's1', 'room.stl'), join(dir, 's1', 'room.stl.moved'))
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    // A part's page has no panel of meshes: a mesh is brought in with New item on the Map, which asks for the file.
    await expect(page.getByRole('region', { name: 'Item box' }).getByRole('region', { name: 'Meshes', exact: true })).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Map', exact: true }).click()
    const form = await newItemForm(page)
    await form.getByRole('radio', { name: 'Mesh (torno), from a file', exact: true }).check()
    await form.getByRole('textbox', { name: 'Id of the new item' }).fill('s3')
    await form.getByRole('button', { name: 'Make item', exact: true }).click()
    const question = page.getByRole('alertdialog', { name: 'Make a new Mesh?' })
    await expect(question.locator('.confirm-line')).toHaveText(['Kind: Mesh, of torno', 'Id: s3', /^source: room\.stl \(\d+ bytes?\), the file you chose$/])
    expect(await question.innerText()).not.toContain(dirname(source))
    await question.getByRole('button', { name: 'Make it', exact: true }).click()
    await expect.poll(() => existsSync(join(dir, '.molda', 'torno', 'scans', 's3', 'read.json'))).toBe(true)
    // It counts as a scan until the person says otherwise on its own panel, which sets no import going.
    expect((await call('torno_scans', {})).content[0].text).toContain('s3 (scan): ')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 's3' }).click()
    const third = page.getByRole('region', { name: 'Item s3' }).getByRole('region', { name: 'Mesh', exact: true })
    await third.getByLabel('What it is').selectOption('model')
    await expect(third).toContainText('A model someone drew: it may itself be off.')
    expect((await call('torno_scans', {})).content[0].text).toContain("s3 (model, someone's drawing): ")
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 's1' }).click()
    await expect(panel).toContainText('The source s1/room.stl is not where it was any more')
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['s1'])
    expect((await call('torno_scans', {})).content[0].text).toContain('The source s1/room.stl is not where it was any more')

    // The agent may leave a mesh where it is, once it has asked: the panel and the tool say the project depends on it,
    // by the file's name alone.
    const second = await call('item_new', { toolkit: 'torno', kind: 'scan', id: 's2', input: { source, copy: 'leave' } })
    expect(second.isError).toBeFalsy()
    await expect.poll(() => existsSync(join(dir, '.molda', 'torno', 'scans', 's2', 'read.json'))).toBe(true)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 's2' }).click()
    const left = page.getByRole('region', { name: 'Item s2' }).getByRole('region', { name: 'Mesh', exact: true })
    await expect(left).toContainText('The mesh is outside the project, which depends on that file.')
    await expect(left).not.toContainText(dirname(source))
    const told = (await call('torno_scans', {})).content[0].text
    expect(told).toContain('source room.stl, outside the project, which the project depends on')
    expect(told).not.toContain(dirname(source))
  } finally {
    await app.close()
  }
})
