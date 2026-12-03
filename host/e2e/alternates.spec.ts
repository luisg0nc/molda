// A build's alternates in the real window (`pnpm build` first), with the example toolkit's own: a note's "Title apart".
// What is drawn where: the item's own view switched to it, by the toolkit and back by the list of parts; the Assembly,
// Compare and the pictures on the main content, but a `look` that asks for it; nothing picked, pinned or highlighted on
// it; and back to the main content at a build that lacks it. The agent is never run, the window is never shown, and no
// screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL, type ToolResult } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

function project(): string {
  const dir = tempProject()
  const items = ['todo', 'ideas'].map((id, i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, 0, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

/** What the scene on show draws. */
const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
/** The same, of what these specs go by; null while it is still reading. */
const drawnNow = async (page: Page) => {
  const now = await scene(page)
  return now && !now.loading ? { drawn: now.drawn, alternates: now.alternates, highlighted: now.highlighted, pins: now.pins } : null
}
const selected = (page: Page): Promise<string[]> => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)
const marks = (page: Page): Promise<number> => page.evaluate(async () => (await window.molda.marks.list(window.__moldaTest!.state().project!.id)).length)
/** Where the middle of a ref is in the window, once the scene has drawn it. */
async function on(page: Page, ref: string): Promise<{ x: number; y: number }> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const canvas = (await page.locator('.scene-view canvas').boundingBox())!
  const at = (await page.evaluate((one) => window.__moldaTest!.point(one), ref))!
  return { x: canvas.x + at.x, y: canvas.y + at.y }
}
/** What the example's layer was told at each attach, since the last time this was asked. */
const attached = (page: Page): Promise<string[]> => page.evaluate(() => (window.__moldaTest!.probes as unknown as { attached: string[] }).attached.splice(0))

test('an alternate is drawn in the item’s own view alone, with nothing to pick on it, and a build without it goes back', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    const built = async (number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain(`todo #${number} ok`)
    }
    await built(1)
    const items = page.getByRole('region', { name: 'Items' })
    // The pictures MOLDA takes after each good build draw in a scene of their own, and attach the layer there too: wait
    // until both items' are on the Map, so that none lands later among what these specs count, then forget them.
    await expect.poll(() => items.locator('.map-pic img[src*="/pictures/"]').count()).toBe(2)
    await attached(page)
    await items.getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    needsWebGL((await scene(page))!.problem)

    // The main content, with a selection and a pin on it.
    await call('select', { refs: ['todo/title'] })
    await call('mark_add', { ref: 'todo/title', note: 'here' })
    await expect.poll(() => drawnNow(page)).toEqual({ drawn: ['todo'], alternates: [], highlighted: ['todo/title'], pins: 1 })
    expect((await attached(page)).at(-1)).toBe('todo null')
    // The sheet's middle. The alternate has the sheet in the same place, and the camera stays as the view is switched.
    const sheet = await on(page, 'todo/body')

    // A tool of the toolkit's is in hand as the view is switched, by the toolkit's own panel.
    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const point = bar.getByRole('button', { name: 'Point', exact: true })
    await point.click()
    await expect(point).toHaveAttribute('aria-pressed', 'true')
    const apart = page.locator('[data-panel="lines"]').getByRole('button', { name: 'Title apart', exact: true })
    await apart.click()
    await expect(apart).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => drawnNow(page)).toEqual({ drawn: ['todo'], alternates: ['todo apart'], highlighted: [], pins: 0 })
    // It is let go, the tools still show, and the item's layer was attached again, told what is drawn.
    await expect(point).toHaveAttribute('aria-pressed', 'false')
    expect(await attached(page)).toEqual(['todo apart'])
    expect((await scene(page))!.layers).toEqual({ todo: 1 })
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)

    // Nothing is there to pick: a click on the sheet leaves the selection, and with the pin puts none. That they did
    // nothing is not that they missed: the same click selects the sheet in the main content, below.
    expect(await page.evaluate(() => window.__moldaTest!.point('todo'))).toBeNull()
    await page.mouse.click(sheet.x, sheet.y)
    await bar.getByRole('button', { name: 'Pin', exact: true }).click()
    await page.mouse.click(sheet.x, sheet.y)
    await bar.getByRole('button', { name: 'Select', exact: true }).click()
    expect(await selected(page)).toEqual(['todo/title'])
    expect(await marks(page)).toBe(1)

    // On the same scene, back on the main content: the same place now picks the sheet.
    await apart.click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: [], highlighted: ['todo/title'], pins: 1 })
    await page.mouse.click(sheet.x, sheet.y)
    await expect.poll(() => selected(page)).toEqual(['todo/body'])
    await call('select', { refs: ['todo/title'] })
    await apart.click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'], highlighted: [] })

    // The panel of parts stays, in the column beside the view, and says only which is drawn.
    const parts = page.getByRole('region', { name: 'Parts', exact: true })
    await expect(parts.locator('.parts-list')).toHaveText('Showing Title apart: back to todo')

    // A look with no alternate is of the main content, and says what the person is looking at.
    const picture = async (args: Record<string, unknown>): Promise<ToolResult> => {
      const result = await call('look', args)
      expect(result.isError).toBeFalsy()
      return result
    }
    const pictured = () => page.evaluate(() => window.__moldaTest!.pictured())
    const main = await picture({ view: 'todo/scene' })
    expect(main.content[0]!.text).toBe('todo/scene, 1280x800.\nThe person is looking at Title apart (alternate "apart").')
    expect(await pictured()).toMatchObject({ drawn: ['todo'], alternates: [], highlighted: ['todo/title'], pins: 1 })
    expect((await attached(page)).at(-1)).toBe('todo null')
    // One that is asked for it by name is of it, with no selection and no pin.
    const other = await picture({ view: 'todo/scene', alternate: 'apart' })
    expect(other.content[0]!.text).toBe('todo/scene, the alternate "Title apart", 1280x800.')
    expect(await pictured()).toMatchObject({ drawn: ['todo'], alternates: ['todo apart'], highlighted: [], pins: 0, layers: { todo: 1 } })
    expect((await attached(page)).at(-1)).toBe('todo apart')
    expect(other.content[1]!.data).not.toBe(main.content[1]!.data)
    // The Assembly's picture is of the main content.
    const whole = await picture({ view: 'assembly' })
    expect(whole.content[0]!.text).toBe('assembly, 1280x800.')
    expect(await pictured()).toMatchObject({ drawn: ['todo', 'ideas'], alternates: [] })
    // Neither a picture nor the person's view of it moved the other.
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'] })

    // The Assembly on screen draws the main content, and the item's own view is as it was left.
    const back = page.getByRole('button', { name: 'Back to the map', exact: true })
    await back.click()
    await attached(page)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ drawn: ['todo', 'ideas'], alternates: [], highlighted: ['todo/title'], pins: 1 })
    expect((await attached(page)).sort()).toEqual(['ideas null', 'todo null'])
    // With the item's own view off the screen, a look at it says nothing of what is chosen there: not on the Assembly,
    // not on the Map and not on another item's page.
    const unsaid = async (): Promise<void> => expect((await picture({ view: 'todo/scene' })).content[0]!.text).toBe('todo/scene, 1280x800.')
    await unsaid()
    await back.click()
    await unsaid()
    await items.getByRole('button', { name: 'ideas', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['ideas'])
    await unsaid()
    await back.click()
    await items.getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'] })
    await expect(apart).toHaveAttribute('aria-pressed', 'true')
    expect((await picture({ view: 'todo/scene' })).content[0]!.text).toContain('The person is looking at Title apart (alternate "apart").')

    // A later build that has the name keeps it.
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\n')
    await built(2)
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'] })

    // Compare draws the main content on both sides.
    await back.click()
    await page.getByRole('button', { name: 'Builds of todo' }).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const compared = () => page.evaluate(() => window.__moldaTest!.compared().map(({ side, drawn, alternates, loading }) => ({ side, drawn, alternates, loading })).sort((a, b) => a.side.localeCompare(b.side)))
    await expect.poll(compared).toEqual(['from', 'to'].map((side) => ({ side, drawn: ['todo'], alternates: [], loading: false })))

    // The way back of the list of parts, and then a click on the main content selects as ever.
    await back.click()
    await items.getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'] })
    await parts.getByRole('button', { name: 'back to todo' }).click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: [], highlighted: ['todo/title'], pins: 1 })
    await expect(apart).toHaveAttribute('aria-pressed', 'false')
    // The list has its parts again.
    await expect(parts.getByRole('button', { name: 'Select title', exact: true })).toBeVisible()

    // A build with no title has no alternate: the view goes back to the main content, and stays there when one has again.
    await apart.click()
    await expect.poll(() => drawnNow(page)).toMatchObject({ alternates: ['todo apart'] })
    writeFileSync(join(dir, 'todo', 'note.md'), 'milk\n')
    await built(3)
    await expect.poll(() => drawnNow(page)).toMatchObject({ drawn: ['todo'], alternates: [] })
    await expect(apart).toHaveAttribute('aria-pressed', 'false')
    expect((await call('look', { view: 'todo/scene', alternate: 'apart' })).content[0]!.text).toBe('todo has no alternate "apart": its newest good build has none.')
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n')
    await built(4)
    await expect.poll(() => drawnNow(page)).toMatchObject({ drawn: ['todo'], alternates: [] })
    await expect(apart).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})
