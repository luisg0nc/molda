// How a 3D view looks in the real window, with the example toolkit (`pnpm build` first): the styles and backgrounds of
// the Display card, the floor grid, and the ghosts of what "Only" took away. The agent is never run, the window is never
// shown and no screenshot is taken: what is compared is the canvas the window draws, read by the window itself.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { launch, tempProject } from './launch'

/** A project with two notes, `todo` at the origin and `ideas` beside it, a little lower. */
function projectOfNotes(): string {
  const dir = tempProject()
  const items = [
    ['todo', [0, 0, 0]],
    ['ideas', [90, 0, -10]]
  ].map(([id, position]) => {
    mkdirSync(join(dir, id as string))
    writeFileSync(join(dir, id as string, 'note.md'), `# ${id as string}\nmilk\neggs\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position, rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const report = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const drawnNow = (page: Page) => page.evaluate(() => window.__moldaTest!.drawn())
const floorNow = (page: Page) => page.evaluate(() => window.__moldaTest!.floor())

async function openAssembly(page: Page): Promise<Locator> {
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
  await expect.poll(async () => (await report(page))?.drawn).toEqual(['todo', 'ideas'])
  await expect.poll(async () => (await report(page))?.loading).toBe(false)
  needsWebGL((await report(page))!.problem)
  await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
  return page.getByRole('region', { name: 'Assembly' })
}

const choice = (view: Locator, row: string, words: string) =>
  view.getByRole('group', { name: 'Display', exact: true }).getByRole('group', { name: row, exact: true }).getByRole('button', { name: words, exact: true })

/** Chooses one, and waits for the view to draw otherwise than each drawing before. */
async function drawsOtherwise(page: Page, button: Locator, before: string[]): Promise<string> {
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  let now = ''
  await expect.poll(async () => (now = (await drawnNow(page)) ?? '') !== '' && !before.includes(now)).toBe(true)
  return now
}

test('each style and each background draws otherwise, the floor says its step, and look draws as before', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const call = await calls(app, page)
    const assembly = await openAssembly(page)
    const lookOf = async (): Promise<string> => (await call('look', { view: 'assembly' })).content[1]!.data!
    const before = await lookOf()

    // The floor lies on the lowest of the notes, and says its step beside the axis marker.
    await expect.poll(async () => (await floorNow(page))?.z).toBe(-10)
    await expect(assembly.locator('.floor-step')).toHaveText(/^grid \d+(\.\d+)? mm$/)

    await assembly.getByRole('button', { name: 'Display', exact: true }).click()
    const seen: string[] = []
    for (const style of ['Shaded', 'Edges', 'See-through', 'Wireframe']) seen.push(await drawsOtherwise(page, choice(assembly, 'Style', style), seen))
    const grounds: string[] = []
    for (const ground of ['Plain', 'Pattern', 'Floor grid']) grounds.push(await drawsOtherwise(page, choice(assembly, 'Background', ground), grounds))
    await choice(assembly, 'Background', 'Plain').click()
    await expect(assembly.locator('.floor-step')).toHaveCount(0)
    expect(await floorNow(page)).toBeNull()

    // A picture is drawn as before, whatever the view shows.
    expect(await lookOf()).toBe(before)
  } finally {
    await app.close()
  }
})

test('showing one item only, and going back, moves no floor', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const assembly = await openAssembly(page)
    await expect.poll(() => floorNow(page)).not.toBeNull()
    const floor = await floorNow(page)
    const items = assembly.getByRole('region', { name: 'Items' })
    await items.getByRole('button', { name: 'Draw ideas only', exact: true }).click()
    await expect.poll(async () => (await report(page))?.drawn).toEqual(['ideas'])
    expect(await floorNow(page)).toEqual(floor)
    await items.getByRole('button', { name: 'Draw ideas only', exact: true }).click()
    await expect.poll(async () => (await report(page))?.drawn).toEqual(['todo', 'ideas'])
    expect(await floorNow(page)).toEqual(floor)
  } finally {
    await app.close()
  }
})

test('with "Only", what it took away is drawn as ghosts, which are never picked or framed, and Escape brings all back', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const assembly = await openAssembly(page)
    const items = assembly.getByRole('region', { name: 'Items' })
    const all = await drawnNow(page)
    await items.getByRole('button', { name: 'Draw todo only', exact: true }).click()
    // The ghost is in no status, and a click where it is takes nothing.
    await expect.poll(async () => (await report(page))?.drawn).toEqual(['todo'])
    let ghosts = ''
    await expect.poll(async () => (ghosts = (await drawnNow(page)) ?? '') !== all).toBe(true)
    const at = await page.evaluate(() => window.__moldaTest!.project([90, 0, -10]))
    expect(await page.evaluate(({ x, y }) => window.__moldaTest!.pick(x, y), at!)).toMatchObject({ item: null })

    // Hidden: the others are not drawn at all.
    await assembly.getByRole('button', { name: 'Display', exact: true }).click()
    let hidden = ''
    await choice(assembly, 'With "Only", the others are', 'Hidden').click()
    await expect.poll(async () => (hidden = (await drawnNow(page)) ?? '') !== ghosts).toBe(true)
    await choice(assembly, 'With "Only", the others are', 'Ghosts').click()
    await expect.poll(() => drawnNow(page)).not.toBe(hidden)

    // Fit frames what is shown alone.
    await page.keyboard.press('f')
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.__moldaTest!.camera()))!.target[0]!)).toBeLessThan(20)

    // The card goes first, with the focus in it; then Escape is Only's.
    await page.keyboard.press('d')
    await expect(assembly.getByRole('group', { name: 'Display', exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await report(page))?.drawn).toEqual(['todo', 'ideas'])
    await expect(items.getByRole('button', { name: 'Draw todo only', exact: true })).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})

test('the pointer over a part lights it and its row, a row pointed at lights its part, and leaving puts both out', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const assembly = await openAssembly(page)
    const tree = assembly.getByRole('region', { name: 'What is drawn' })
    const canvas = assembly.locator('canvas').first()
    const box = (await canvas.boundingBox())!
    const at = (await page.evaluate(() => window.__moldaTest!.project([0, 0, 0])))!
    const still = await drawnNow(page)

    await page.mouse.move(box.x + at.x, box.y + at.y)
    await expect(tree.locator('.parts-row[data-pointed]')).toHaveCount(1)
    await expect(tree.locator('.parts-row[data-pointed]')).toHaveAttribute('data-ref', /^todo\//)
    await expect.poll(() => drawnNow(page)).not.toBe(still)
    // Nothing is selected by it.
    expect((await report(page))!.highlighted).toEqual([])

    await page.mouse.move(box.x - 40, box.y + 10)
    await expect(tree.locator('.parts-row[data-pointed]')).toHaveCount(0)
    await expect.poll(() => drawnNow(page)).toBe(still)

    await tree.getByRole('button', { name: 'Select ideas/body', exact: true }).hover()
    await expect(tree.locator('.parts-row[data-pointed]')).toHaveAttribute('data-ref', 'ideas/body')
    await expect.poll(() => drawnNow(page)).not.toBe(still)
    await page.mouse.move(box.x - 40, box.y + 10)
    await expect(tree.locator('.parts-row[data-pointed]')).toHaveCount(0)
    await expect.poll(() => drawnNow(page)).toBe(still)
  } finally {
    await app.close()
  }
})
