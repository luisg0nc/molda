// The view's Section in the real window (`pnpm build` first), with the example toolkit's notes: the bar's switch and
// its key, the bench at the foot with a bar for each part (in the Assembly each item), the needle by the pointer and the
// keys, a part left whole, Off keeping where it was, and a toolkit's cut taking its place. The agent is never run, the
// window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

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
/** The parts whose cut faces are drawn, filled or not. */
const faces = async (page: Page): Promise<string[]> => [...new Set(((await scene(page))?.cutFaces ?? []).map((one) => one.ref ?? one.item))].sort()
const bench = (page: Page) => page.getByRole('region', { name: 'Bench' })

test('Section on an item: the bar and S, a bar for each part, the needle by keys and pointer, a part left whole, Off and on again', async () => {
  const { app, page } = await launch({ project: project(), env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #1 ok')
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    needsWebGL((await scene(page))!.problem)

    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const section = bar.getByRole('button', { name: 'Section', exact: true })
    await expect(section).toHaveAttribute('aria-pressed', 'false')
    await expect(bench(page)).toHaveCount(0)
    await section.click()
    await expect(section).toHaveAttribute('aria-pressed', 'true')
    const lane = bench(page).getByRole('group', { name: 'Section' })
    await expect(lane).toBeVisible()
    // A bar for each part, each a press that leaves it whole.
    const bars = lane.locator('.bench-bar')
    await expect(bars).toHaveCount(2)
    expect(await bars.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')).sort())).toEqual(['body, whole', 'title, whole'])
    // The cut is through the middle, and crosses something: its faces are drawn.
    await expect.poll(() => faces(page)).not.toEqual([])

    // No more than two fifths of the view high, and the scene moves what it draws up for it.
    const view = (await page.locator('.scene-view').boundingBox())!
    const box = (await bench(page).boundingBox())!
    expect(box.height).toBeLessThanOrEqual(view.height * 0.4 + 1)
    expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height)

    // The needle: a slider, a millimetre a key, ten with Shift, the ends with Home and End.
    const needle = lane.getByRole('slider')
    const now = async (): Promise<number> => Number(await needle.getAttribute('aria-valuenow'))
    const min = Number(await needle.getAttribute('aria-valuemin'))
    const max = Number(await needle.getAttribute('aria-valuemax'))
    await needle.focus()
    await page.keyboard.press('Home')
    await expect.poll(now).toBe(min)
    await page.keyboard.press('ArrowRight')
    await expect.poll(now).toBeCloseTo(min + 1, 5)
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(now).toBeCloseTo(min + 11, 5)
    await page.keyboard.press('End')
    await expect.poll(now).toBe(max)
    // Typed, with a comma for the point.
    const field = lane.getByRole('textbox', { name: /^Cut at/ })
    const middle = ((min + max) / 2).toFixed(1).replace('.', ',')
    await field.fill(middle)
    await field.press('Enter')
    await expect.poll(now).toBeCloseTo((min + max) / 2, 1)
    // By the pointer: pressed at the ruler's left end, it goes to the least.
    const rule = (await lane.locator('.bench-rule').boundingBox())!
    await page.mouse.click(rule.x + 2, rule.y + rule.height - 4)
    await expect.poll(now).toBe(min)
    await field.fill(middle)
    await field.press('Enter')

    // The arrow on the model drags it too, the way the axis goes on screen.
    const grab = page.locator('.bench-grab')
    await expect(grab).toBeVisible()
    const knob = (await grab.boundingBox())!
    const before = await now()
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2)
    await page.mouse.down()
    await page.mouse.move(knob.x + knob.width / 2 + 40, knob.y + knob.height / 2 - 40, { steps: 4 })
    await page.mouse.move(knob.x + knob.width / 2 - 40, knob.y + knob.height / 2 + 40, { steps: 4 })
    await page.mouse.up()
    await expect.poll(now).not.toBe(before)
    await field.fill(middle)
    await field.press('Enter')

    // Flip opens it the other way: still cut, from the other side.
    const flip = lane.getByRole('button', { name: 'Flip', exact: true })
    // The first cut opens towards the camera, which may be flipped already.
    const flipped = await flip.getAttribute('aria-pressed')
    await flip.click()
    await expect(flip).toHaveAttribute('aria-pressed', flipped === 'true' ? 'false' : 'true')
    await expect.poll(() => faces(page)).not.toEqual([])
    await flip.click()

    // A part left whole has no face, and says so on its bar.
    const cutNow = await faces(page)
    const first = cutNow[0]!
    const name = first.split('/')[1]!
    const one = lane.getByRole('button', { name: `${name}, whole`, exact: true })
    await one.click()
    await expect(one).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => faces(page)).not.toContain(first)

    // Off keeps the axis, the place and what is whole for the next on, which S does.
    await lane.getByRole('button', { name: 'Off', exact: true }).click()
    await expect(bench(page)).toHaveCount(0)
    await expect.poll(() => faces(page)).toEqual([])
    await page.locator('.scene-view canvas').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('s')
    await expect(section).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(now).toBeCloseTo((min + max) / 2, 1)
    await expect(lane.getByRole('button', { name: `${name}, whole`, exact: true })).toHaveAttribute('aria-pressed', 'true')

    // An axis of its own place: across X it begins in the middle of what is drawn along X.
    await lane.getByRole('button', { name: 'Across X', exact: true }).click()
    await expect(lane.getByRole('slider')).toHaveAttribute('aria-label', 'Cut along X')
  } finally {
    await app.close()
  }
})

test('another project opened starts with no Section', async () => {
  const first = project()
  const { app, page } = await launch({ project: first, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    needsWebGL((await scene(page))!.problem)
    const section = (): ReturnType<Page['getByRole']> => page.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Section', exact: true })
    await section().click()
    await expect(bench(page)).toBeVisible()

    await page.evaluate((dir) => window.__moldaTest!.open(dir), project())
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    await expect(section()).toHaveAttribute('aria-pressed', 'false')
    await expect(bench(page)).toHaveCount(0)
    await expect.poll(() => faces(page)).toEqual([])
  } finally {
    await app.close()
  }
})

test("Section in the Assembly has a bar for each item, and a toolkit's cut turns it off", async () => {
  const { app, page } = await launch({ project: project(), env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    await expect.poll(async () => (await call('builds', { item: 'ideas' })).content[0]!.text).toContain('ideas #1 ok')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    needsWebGL((await scene(page))!.problem)

    const section = page.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Section', exact: true })
    await section.click()
    const lane = bench(page).getByRole('group', { name: 'Section' })
    const bars = lane.locator('.bench-bar')
    await expect(bars).toHaveCount(2)
    expect(await bars.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')).sort())).toEqual(['ideas, whole', 'todo, whole'])

    // A cut of the toolkit's (`scene.controls.set`): the Section gives way, and the toolkit's cut is said.
    await page.evaluate(() => window.__moldaTest!.clip('todo', { at: [0, 0, 1], normal: [0, 0, 1] }))
    await expect(section).toHaveAttribute('aria-pressed', 'false')
    await expect(bench(page)).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'Scene controls' }).getByText('Cut in todo')).toBeVisible()
    // Turned on again, it empties that cut: one cut at a time.
    await section.click()
    await expect(section).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('list', { name: 'Scene controls' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})
