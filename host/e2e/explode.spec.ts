// The view's Explode in the real window (`pnpm build` first), with the example toolkit's notes, each of two parts: on an
// item's page its parts move apart, in the Assembly its items, each from the bench's lane at the foot, by the middle or
// along one axis. With Section on, the bars stay where things stand and the cut faces go with what they cut. A toolkit's
// cut or offsets turn the parts' Explode off. The agent is never run, the window is never shown, and no screenshot is
// taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

type Vec3 = [number, number, number]

function project(): string {
  const dir = tempProject()
  const items = ['todo', 'ideas'].map((id, i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n\nA line of the body.\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, 0, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const offsetsOf = async (page: Page, item: string): Promise<Record<string, Vec3>> =>
  (await page.evaluate((one) => window.__moldaTest!.controlsOf(one), item))?.offsets ?? {}
const bench = (page: Page) => page.getByRole('region', { name: 'Bench' })
/** Each of the Section's bars, by its words, where it lies along the ruler, in hundredths of the ruler's width. */
async function bars(page: Page): Promise<Record<string, [number, number]>> {
  const lane = bench(page).getByRole('group', { name: 'Section' })
  const rule = (await lane.locator('.bench-rule').boundingBox())!
  const all = await lane.locator('.bench-bar').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect()
      return [el.getAttribute('aria-label')!, box.x, box.width] as const
    })
  )
  return Object.fromEntries(all.map(([label, x, width]) => [label, [Math.round(((x - rule.x) / rule.width) * 100), Math.round((width / rule.width) * 100)]]))
}
const near = (a: Vec3, b: Vec3, by = 0.01): boolean => a.every((n, i) => Math.abs(n - b[i]!) <= by)
const plus = (a: Vec3, b: Vec3 = [0, 0, 0]): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

test("Explode on an item's page: its parts apart from the lane, the cut faces with them and the bars still, and what turns it off", async () => {
  // At the smallest window, where the lane is narrowest.
  const { app, page } = await launch({ project: project(), env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SIZE: '1120x700' } })
  try {
    const call = await calls(app, page)
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #1 ok')
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    needsWebGL((await scene(page))!.problem)

    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    await bar.getByRole('button', { name: 'Section', exact: true }).click()
    await expect.poll(async () => Object.keys((await scene(page))!.cutAt).length).toBeGreaterThan(0)
    const together = (await scene(page))!.cutAt
    const stillBars = await bars(page)

    const explode = bar.getByRole('button', { name: 'Explode', exact: true })
    await explode.click()
    await expect(explode).toHaveAttribute('aria-pressed', 'true')
    const lane = bench(page).getByRole('group', { name: 'Explode' })
    // The lanes from the top down: Explode, then Section.
    expect(await bench(page).locator(':scope > [role="group"]').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual([
      'Explode',
      'Section'
    ])
    await expect(lane.getByRole('button', { name: 'Out from the middle' })).toHaveAttribute('aria-pressed', 'true')
    const amount = lane.getByRole('slider', { name: 'How far the parts move apart' })
    await expect(amount).toHaveValue('0.5')
    // Wide enough to be moved, though the lane is narrow: it goes under the ways where it must.
    expect((await amount.boundingBox())!.width).toBeGreaterThanOrEqual(100)

    // Both parts move, each by its offset, and each cut face by its part's.
    await expect.poll(async () => Object.keys(await offsetsOf(page, 'todo')).sort()).toEqual(['todo/body', 'todo/title'])
    const facesGo = async (): Promise<boolean> => {
      const offsets = await offsetsOf(page, 'todo')
      const at = (await scene(page))!.cutAt
      return Object.keys(together).every((ref) => at[ref] !== undefined && near(at[ref]!, plus(together[ref]!, offsets[ref])))
    }
    await expect.poll(facesGo).toBe(true)
    await expect.poll(() => bars(page)).toEqual(stillBars)
    // The switch says it on the item's own page: no chip.
    await expect(page.getByRole('list', { name: 'Scene controls' })).toHaveCount(0)

    // Further apart at the whole amount, and along Z alone by that way.
    const half = await offsetsOf(page, 'todo')
    await amount.fill('1')
    await expect.poll(async () => Math.hypot(...(await offsetsOf(page, 'todo'))['todo/title']!)).toBeGreaterThan(Math.hypot(...half['todo/title']!) * 1.5)
    await lane.getByRole('button', { name: 'Along Z' }).click()
    await expect.poll(async () => Object.values(await offsetsOf(page, 'todo')).every(([x, y]) => x === 0 && y === 0)).toBe(true)
    await expect.poll(facesGo).toBe(true)
    await expect.poll(() => bars(page)).toEqual(stillBars)

    // Escape lets go of nothing of it.
    await page.locator('.scene-view canvas').first().focus()
    await page.keyboard.press('Escape')
    await expect(explode).toHaveAttribute('aria-pressed', 'true')

    // In the Assembly the item is drawn apart too, and a chip says so there.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect(page.getByRole('list', { name: 'Scene controls' })).toContainText('Moved apart in todo')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'todo' }).click()
    await expect(explode).toHaveAttribute('aria-pressed', 'true')

    // Offsets a toolkit sets turn it off, and stay.
    await page.evaluate(() => window.__moldaTest!.offsets('todo', { 'todo/title': [0, 0, 9] }))
    await expect(explode).toHaveAttribute('aria-pressed', 'false')
    await expect(bench(page).getByRole('group', { name: 'Explode' })).toHaveCount(0)
    expect(await offsetsOf(page, 'todo')).toEqual({ 'todo/title': [0, 0, 9] })
    await expect(page.getByRole('list', { name: 'Scene controls' })).toContainText('Moved apart')

    // Turned on, it takes them over; a toolkit's cut then turns it off and puts the parts together.
    await explode.click()
    // Along Z still: the lowest part, body, stays, and the title goes up by its own amount.
    await expect.poll(async () => (await offsetsOf(page, 'todo'))['todo/title']?.[2] ?? 0).toBeGreaterThan(9)
    await page.evaluate(() => window.__moldaTest!.clip('todo', { at: [0, 0, 1], normal: [0, 0, 1] }))
    await expect(explode).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => offsetsOf(page, 'todo')).toEqual({})
    // And on again, the cut goes.
    await explode.click()
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.controlsOf('todo')))?.clip ?? null).toBeNull()
    await expect.poll(async () => (await offsetsOf(page, 'todo'))['todo/title']?.[2] ?? 0).toBeGreaterThan(9)

    // Turned off and the page left at once, before the parts are back: they are put back all the same.
    await explode.click()
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(() => offsetsOf(page, 'todo')).toEqual({})
    await expect(page.getByRole('list', { name: 'Scene controls' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('Explode in the Assembly with Section on: the items move whole, the bars stay, and the cut faces go with them', async () => {
  const { app, page } = await launch({ project: project(), env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    needsWebGL((await scene(page))!.problem)
    await expect.poll(async () => (await call('builds', { item: 'ideas' })).content[0]!.text).toContain('ideas #1 ok')

    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    await bar.getByRole('button', { name: 'Section', exact: true }).click()
    await expect.poll(async () => Object.keys((await scene(page))!.cutAt).length).toBeGreaterThan(0)
    const together = (await scene(page))!.cutAt
    const stillBars = await bars(page)
    expect(Object.keys(stillBars).sort()).toEqual(['ideas, whole', 'todo, whole'])

    await bar.getByRole('button', { name: 'Explode', exact: true }).click()
    const lane = bench(page).getByRole('group', { name: 'Explode' })
    await lane.getByRole('slider', { name: 'How far the items move apart' }).fill('1')
    await lane.getByRole('button', { name: 'Along X' }).click()
    // Items at 0 and 100: the middle is 50, so each goes 50 further out along X.
    await expect.poll(async () => (await scene(page))!.frames).toEqual({ todo: [-50, 0, 0], ideas: [150, 0, 0] })
    const moved = { todo: [-50, 0, 0] as Vec3, ideas: [50, 0, 0] as Vec3 }
    await expect
      .poll(async () => {
        const at = (await scene(page))!.cutAt
        return Object.keys(together).every((ref) => at[ref] !== undefined && near(at[ref]!, plus(together[ref]!, moved[ref.split('/')[0] as 'todo' | 'ideas'])))
      })
      .toBe(true)
    await expect.poll(() => bars(page)).toEqual(stillBars)
    // The Assembly's moves are no scene control of an item.
    await expect(page.getByRole('list', { name: 'Scene controls' })).toHaveCount(0)
    expect(await offsetsOf(page, 'todo')).toEqual({})

    // The agent's look draws both as the person has them, and says so.
    const said = (await call('look', { view: 'assembly' })).content[0]!.text!
    expect(said).toContain('the items that stand by themselves are moved apart along X')
    expect(said).toMatch(/The person's Section cuts the picture across [XYZ] at -?\d+\.\d mm/)
    const pictured = (await page.evaluate(() => window.__moldaTest!.pictured()))!
    expect(pictured.frames).toEqual({ todo: [-50, 0, 0], ideas: [150, 0, 0] })
    expect(Object.keys(pictured.cutAt).sort()).toEqual(Object.keys(together).sort())
  } finally {
    await app.close()
  }
})

test('With the tools off an item page works none of them out, and opened with Explode on its parts never come together while it is read', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #1 ok')
    const nav = page.getByRole('navigation', { name: 'Project' })
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    needsWebGL((await scene(page))!.problem)

    // A new build, and a part hidden: what the scene draws changes, and no tool of the view is worked out.
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n\nAnother line of the body.\n')
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #2 ok')
    const show = page.getByRole('switch', { name: 'Show title', exact: true })
    await show.uncheck()
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.controlsOf('todo')))?.hidden ?? []).toEqual(['todo/title'])
    await show.check()
    expect((await scene(page))!.worked).toEqual({ bars: 0, boxes: 0, cuts: 0 })

    // On, its parts move apart; then the page is left and opened again, every frame watched.
    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    await bar.getByRole('button', { name: 'Explode', exact: true }).click()
    await expect.poll(async () => Math.hypot(...((await offsetsOf(page, 'todo'))['todo/title'] ?? [0, 0, 0]))).toBeGreaterThan(1)
    await page.waitForTimeout(400)
    const apart = Math.hypot(...(await offsetsOf(page, 'todo'))['todo/title']!)
    await nav.getByRole('link', { name: 'Assembly', exact: true }).click()
    await page.evaluate(() => {
      const seen: number[] = []
      ;(window as unknown as { seen: number[] }).seen = seen
      const look = (): void => {
        const at = window.__moldaTest!.controlsOf('todo')?.offsets['todo/title'] ?? [0, 0, 0]
        seen.push(Math.hypot(...at))
        if (seen.length < 2000) requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await nav.getByRole('link', { name: 'todo' }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    await page.waitForTimeout(600)
    const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
    expect(seen.length).toBeGreaterThan(10)
    expect(Math.min(...seen)).toBeGreaterThan(apart * 0.99)
  } finally {
    await app.close()
  }
})
