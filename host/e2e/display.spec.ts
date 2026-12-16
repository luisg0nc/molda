// The Display card in the real window, with the example toolkit (`pnpm build` first): how a 3D view looks. The agent is
// never run. No screenshot is taken: what is read is what the window says it draws, and the config file it keeps.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { composer, newSession } from './helpers'
import { launch, tempProject } from './launch'

/** A project with two notes, `todo` at the origin and `ideas` beside it. */
function projectOfNotes(name?: string): string {
  const dir = tempProject(name)
  const items = [
    ['todo', [0, 0, 0]],
    ['ideas', [90, 0, 0]]
  ].map(([id, position]) => {
    mkdirSync(join(dir, id as string))
    writeFileSync(join(dir, id as string, 'note.md'), `# ${id as string}\nmilk\neggs\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position, rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: name ?? 'lamp', toolkits: ['example'], items }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const kept = (config: string): unknown => (JSON.parse(readFileSync(config, 'utf8')) as { display?: unknown }).display

async function openAssembly(page: Page): Promise<Locator> {
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
  await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
  return page.getByRole('region', { name: 'Assembly' })
}

const partsOf = (view: Locator) => ({
  camera: view.getByRole('group', { name: 'Camera' }),
  display: view.getByRole('group', { name: 'Camera' }).getByRole('button', { name: 'Display', exact: true }),
  card: view.getByRole('group', { name: 'Display', exact: true }),
  drawn: view.locator('.scene-view'),
  only: view.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'Draw todo only', exact: true }),
  chips: view.getByRole('list', { name: 'Scene controls' })
})

const choice = (card: Locator, row: string, words: string) => card.getByRole('group', { name: row, exact: true }).getByRole('button', { name: words, exact: true })
const image = (view: Locator) => view.evaluate((el) => getComputedStyle(el).backgroundImage)

test('D opens and closes the card, G steps the background, and neither is heard from the composer', async () => {
  const { app, page, config } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    const assembly = await openAssembly(page)
    const { display, card, drawn } = partsOf(assembly)
    await expect(card).toHaveCount(0)
    await expect(display).toHaveAttribute('aria-expanded', 'false')
    await expect(drawn).toHaveAttribute('data-ground', 'floor')
    expect(await image(drawn)).toBe('none')

    await page.keyboard.press('d')
    await expect(card).toBeVisible()
    await expect(display).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('d')
    await expect(card).toHaveCount(0)
    await display.click()
    await expect(card).toBeVisible()
    await expect(choice(card, 'Background', 'Floor grid')).toHaveAttribute('aria-pressed', 'true')

    await page.keyboard.press('g')
    await expect(drawn).toHaveAttribute('data-ground', 'pattern')
    await expect(choice(card, 'Background', 'Pattern')).toHaveAttribute('aria-pressed', 'true')
    expect(await image(drawn)).toContain('linear-gradient')
    await expect.poll(() => kept(config)).toEqual({ ground: 'pattern' })
    await page.keyboard.press('g')
    await expect(drawn).toHaveAttribute('data-ground', 'plain')
    expect(await image(drawn)).toBe('none')
    await page.keyboard.press('g')
    await expect(drawn).toHaveAttribute('data-ground', 'floor')
    await expect.poll(() => kept(config)).toBeUndefined()

    // With the focus on one of its buttons, D closes it and the focus goes to the card's own.
    await choice(card, 'Style', 'Shaded').click()
    await expect(choice(card, 'Style', 'Shaded')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('d')
    await expect(card).toHaveCount(0)
    await expect(display).toBeFocused()

    // Typed in the composer they are letters.
    await composer(page).click()
    await page.keyboard.type('dg')
    await expect(composer(page)).toHaveValue('dg')
    await expect(card).toHaveCount(0)
    await expect(drawn).toHaveAttribute('data-ground', 'floor')
  } finally {
    await app.close()
  }
})

test('the card stays up while the view is worked in; Escape closes it from within it and is Show only\'s elsewhere', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const assembly = await openAssembly(page)
    const { display, card, drawn, only, chips } = partsOf(assembly)
    await display.click()
    await only.click()
    await expect(chips.getByRole('listitem')).toHaveText(['Only todoShow all'])

    // A press on the view leaves it up.
    const box = (await drawn.boundingBox())!
    await page.mouse.click(box.x + box.width / 3, box.y + box.height - 60)
    await expect(card).toBeVisible()

    // Escape in the view goes back from Show only, and the card stays.
    await page.keyboard.press('Escape')
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect(card).toBeVisible()

    // With the focus in the card, Escape closes the card and no more.
    await only.click()
    await choice(card, 'Style', 'Wireframe').focus()
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await expect(display).toBeFocused()
    await expect(only).toHaveAttribute('aria-pressed', 'true')
    await expect(chips.getByRole('listitem')).toHaveText(['Only todoShow all'])
    // With the focus on its button and the card away, Escape is Show only's again.
    await page.keyboard.press('Escape')
    await expect(only).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})

test('what is chosen is there after a restart, and in another project; whether the card is up is not', async () => {
  const first = await launch({ project: projectOfNotes() })
  const { config } = first
  try {
    const assembly = await openAssembly(first.page)
    const { display, card } = partsOf(assembly)
    await display.click()
    await choice(card, 'Background', 'Plain').click()
    await choice(card, 'Style', 'See-through').click()
    await choice(card, 'With "Only", the others are', 'Hidden').click()
    await expect.poll(() => kept(config)).toEqual({ ground: 'plain', style: 'see-through', others: 'hidden' })
    // Open or closed is remembered for the run, from one view to another.
    await assembly.getByRole('button', { name: 'Back to the map' }).click()
    await openAssembly(first.page)
    await expect(card).toBeVisible()
  } finally {
    await first.app.close()
  }

  const next = await launch({ project: projectOfNotes('box'), config })
  try {
    const assembly = await openAssembly(next.page)
    const { display, card, drawn } = partsOf(assembly)
    await expect(drawn).toHaveAttribute('data-ground', 'plain')
    await expect(card).toHaveCount(0)
    await display.click()
    await expect(choice(card, 'Background', 'Plain')).toHaveAttribute('aria-pressed', 'true')
    await expect(choice(card, 'Style', 'See-through')).toHaveAttribute('aria-pressed', 'true')
    await expect(choice(card, 'With "Only", the others are', 'Hidden')).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await next.app.close()
  }
})

test('at the smallest window the card stays within the view, over neither the cube nor the chips', async () => {
  const { app, page } = await launch({ project: projectOfNotes(), env: { MOLDA_TEST_SIZE: '1120x700' } })
  try {
    const assembly = await openAssembly(page)
    const { camera, display, card, drawn, only, chips } = partsOf(assembly)
    await display.click()
    await only.click()
    await expect(chips).toBeVisible()

    type Box = { x: number; y: number; width: number; height: number }
    const apart = (a: Box, b: Box): boolean => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
    const boxOf = async (one: Locator): Promise<Box> => (await one.boundingBox())!
    // The card takes no room from the chips: they stand as they do with it closed.
    await display.click()
    await expect(card).toHaveCount(0)
    const without = await boxOf(chips)
    await display.click()
    expect(await boxOf(chips)).toEqual(without)
    const [view, cube, list, shown] = await Promise.all([drawn, camera.locator('.view-cube'), chips, card].map(boxOf))
    expect(apart(shown!, cube!)).toBe(true)
    expect(apart(shown!, list!)).toBe(true)
    expect(apart(list!, await boxOf(camera))).toBe(true)
    expect(shown!.y + shown!.height).toBeLessThanOrEqual(view!.y + view!.height)
    expect(shown!.x).toBeGreaterThanOrEqual(view!.x)
    expect(await card.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto')
  } finally {
    await app.close()
  }
})
