// The app's own pieces on a view, in the real window, with the example toolkit (`pnpm build` first): the tool bar at
// its left, and their keys. The agent is never run. No screenshot is taken: what is read is what the window says it
// draws, and each control is found by its name.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { composer, needsWebGL, newSession, say, status } from './helpers'
import { launch, tempProject } from './launch'

/** A project with two notes, `todo` at the origin and `ideas` beside it. */
function projectOfNotes(): string {
  const dir = tempProject()
  const items = [
    ['todo', [0, 0, 0]],
    ['ideas', [90, 0, 0]]
  ].map(([id, position]) => {
    mkdirSync(join(dir, id as string))
    writeFileSync(join(dir, id as string, 'note.md'), `# ${id as string}\nmilk\neggs\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position, rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

async function openAssembly(page: Page): Promise<Locator> {
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
  await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
  return page.getByRole('region', { name: 'Assembly' })
}

const toolsOf = (view: Locator) => {
  const bar = view.getByRole('toolbar', { name: 'Tools of the view' })
  return { select: bar.getByRole('button', { name: 'Select', exact: true }), pin: bar.getByRole('button', { name: 'Pin', exact: true }) }
}
const pressed = (button: Locator) => button.getAttribute('aria-pressed')

/** Where the middles of the two notes are in the view, in its pixels. */
const places = (page: Page): Promise<Array<{ x: number; y: number }>> => page.evaluate(() => ['todo', 'ideas'].map((ref) => window.__moldaTest!.point(ref)!))
/** Waits for the camera to stop, and answers where the notes then are. */
async function settled(page: Page): Promise<Array<{ x: number; y: number }>> {
  let before = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await places(page))
      const still = now === before
      before = now
      return still
    }, { intervals: [150] })
    .toBe(true)
  return places(page)
}

test('the cube, the projection and Fit move the camera of a scene, by a press and by their keys; a double click frames', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    const assembly = await openAssembly(page)
    needsWebGL((await scene(page))!.problem)
    const camera = assembly.getByRole('group', { name: 'Camera' })
    const named = (name: string) => camera.getByRole('button', { name, exact: true })
    const box = (await assembly.locator('.scene-view canvas').boundingBox())!

    // From the top the notes, side by side along X, are level with each other; ideas is to the right.
    await named('Top view').click()
    let [todo, ideas] = await settled(page)
    expect(Math.abs(todo!.y - ideas!.y)).toBeLessThan(2)
    expect(ideas!.x).toBeGreaterThan(todo!.x + 50)
    // From the right one is behind the other.
    await page.keyboard.press('3')
    ;[todo, ideas] = await settled(page)
    expect(Math.abs(todo!.x - ideas!.x)).toBeLessThan(2)
    // Back is turned away: it is not pressed by the pointer, and Tab reaches it, which the cube's outline shows.
    await named('Back view').focus()
    await page.keyboard.press('Enter')
    ;[todo, ideas] = await settled(page)
    expect(ideas!.x).toBeLessThan(todo!.x - 50)
    // The face looked at straight is filled, and no other; the cube turns with the camera.
    const on = camera.locator('.view-cube-face[data-on]')
    await expect(on).toHaveAttribute('aria-label', 'Back view')
    await page.keyboard.press('2')
    ;[todo, ideas] = await settled(page)
    expect(ideas!.x).toBeGreaterThan(todo!.x + 50)
    await expect(on).toHaveAttribute('aria-label', 'Front view')
    await expect(camera.locator('.view-cube-face[data-away]')).not.toHaveCount(0)
    // Tab takes all six, in the cube's order.
    await named('Iso view').focus()
    for (const name of ['Top view', 'Front view', 'Right view', 'Back view', 'Left view', 'Bottom view']) {
      await page.keyboard.press('Tab')
      await expect(named(name)).toBeFocused()
    }
    // From the corner no face is straight.
    await named('Iso view').click()
    await settled(page)
    await expect(on).toHaveCount(0)
    await page.keyboard.press('2')
    await settled(page)
    // The marker lies in the lower left, and takes no pointer.
    const marker = assembly.locator('.axis-marker')
    await expect(marker).toHaveAttribute('aria-hidden', 'true')
    expect(await marker.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none')
    // From the front Z is up and X to the right.
    const arm = (axis: string) => marker.locator(`[data-axis='${axis}'] line`).evaluate((line) => [Number(line.getAttribute('x2')), Number(line.getAttribute('y2'))])
    expect((await arm('z'))[1]).toBeLessThan(-20)
    expect((await arm('x'))[0]).toBeGreaterThan(20)

    // One press says the projection in use and turns to the other.
    const projection = camera.getByRole('button', { name: /^(Perspective|Ortho)$/ })
    await expect(projection).toHaveText(/^Perspective/)
    await page.keyboard.press('o')
    await expect(projection).toHaveText(/^Ortho/)
    // The choice holds from one view to another.
    await assembly.getByRole('button', { name: 'Back to the map' }).click()
    await openAssembly(page)
    await expect(projection).toHaveText(/^Ortho/)
    await projection.click()
    await expect(projection).toHaveText(/^Perspective/)

    // A double click frames what is under it; F with the note selected too, and again all of it.
    await page.keyboard.press('4')
    ;[todo, ideas] = await settled(page)
    const wide = ideas!.x - todo!.x
    await page.mouse.dblclick(box.x + ideas!.x, box.y + ideas!.y)
    ;[todo, ideas] = await settled(page)
    expect(Math.abs(ideas!.x - box.width / 2)).toBeLessThan(box.width / 6)
    expect(ideas!.x - todo!.x).toBeGreaterThan(wide * 1.3)
    await named('Fit').click()
    // The double click selected what it framed: Fit frames it, and pressed again frames all.
    await settled(page)
    await page.keyboard.press('f')
    ;[todo, ideas] = await settled(page)
    expect(ideas!.x - todo!.x).toBeLessThan(wide * 1.1)

    // Typed in the composer, none of them is a key of the view.
    const still = await settled(page)
    await composer(page).click()
    await page.keyboard.type('1f3o')
    expect(await settled(page)).toEqual(still)
    await expect(projection).toHaveText(/^Perspective/)
  } finally {
    await app.close()
  }
})

test('the parts of the Assembly are shown, hidden and shown alone through the scene controls', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const assembly = await openAssembly(page)
    // In the Assembly the tree is the panel of the left column, open at first.
    const list = assembly.getByRole('region', { name: 'Items' })
    await expect(list.getByRole('button', { name: 'Items', exact: true })).toHaveAttribute('aria-expanded', 'true')
    const show = (name: string) => list.getByRole('switch', { name: `Show ${name}`, exact: true })
    await expect(list.getByRole('switch')).not.toHaveCount(0)
    await expect(show('todo/body')).toBeChecked()
    const chips = assembly.getByRole('list', { name: 'Scene controls' })
    /** What a click where the middle of a ref was picks, of what is drawn now. */
    const middles = await page.evaluate(() => ['todo/body', 'ideas/body'].map((ref) => window.__moldaTest!.point(ref)!))
    const picked = () => page.evaluate((at) => at.map(({ x, y }) => window.__moldaTest!.pick(x, y)?.item ?? null), middles)
    expect(await picked()).toEqual(['todo', 'ideas'])

    // By the keys: the switch has them, and Space hides.
    await show('todo/body').focus()
    await page.keyboard.press('Space')
    await expect(show('todo/body')).not.toBeChecked()
    await expect(chips.getByRole('listitem')).toHaveText(['Hidden in todoShow all'])
    await show('todo/body').click()
    await expect(chips).toHaveCount(0)

    // Show only is a toggle: while it is on one chip says so, and pressed again all is as it was.
    const only = list.getByRole('button', { name: 'Show only ideas/body', exact: true })
    await only.click()
    await expect(only).toHaveAttribute('aria-pressed', 'true')
    await expect(show('todo/body')).not.toBeChecked()
    await expect(show('ideas/body')).toBeChecked()
    await expect(chips.getByRole('listitem')).toHaveText(['Only ideas/bodyShow all'])
    await expect.poll(async () => (await picked())[0]).toBeNull()
    expect((await picked())[1]).toBe('ideas')
    await only.click()
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', 'ideas'])

    // Escape, with Select in hand, goes back the same way.
    await only.click()
    await expect.poll(async () => (await picked())[0]).toBeNull()
    await page.keyboard.press('Escape')
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', 'ideas'])

    // An item drawn alone is one chip too, and its press again draws every item that was drawn.
    const drawOnly = list.getByRole('button', { name: 'Draw todo only', exact: true })
    await drawOnly.click()
    await expect(drawOnly).toHaveAttribute('aria-pressed', 'true')
    await expect(chips.getByRole('listitem')).toHaveText(['Only todoShow all'])
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    await drawOnly.click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    await expect(chips).toHaveCount(0)

    // A part of one item, then another item: that item is drawn alone and whole, and one Escape brings both back.
    await only.click()
    await expect.poll(async () => (await picked())[0]).toBeNull()
    await drawOnly.click()
    await expect(drawOnly).toHaveAttribute('aria-pressed', 'true')
    await expect(only).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', null])
    await page.keyboard.press('Escape')
    await expect(drawOnly).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', 'ideas'])
    await expect(only).toHaveAttribute('aria-pressed', 'false')

    // The chip's Show all shows everything, as the tree's does, and ends it.
    await only.click()
    await chips.getByRole('button', { name: 'Show all, and leave Only ideas/body', exact: true }).click()
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', 'ideas'])

    await only.click()
    await list.getByRole('button', { name: 'Show all', exact: true }).click()
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect(chips).toHaveCount(0)
    await expect.poll(picked).toEqual(['todo', 'ideas'])
    await expect(list.getByRole('button', { name: 'Show all', exact: true })).toHaveCount(0)

    // A press on a row selects its part, and the row is lit; a click on a part in the view lights its row.
    const name = (ref: string) => list.getByRole('button', { name: `Select ${ref}`, exact: true })
    const lit = list.locator('.parts-row[data-selected]')
    await name('todo/title').click()
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['todo/title'])
    await expect(name('todo/title')).toHaveAttribute('aria-pressed', 'true')
    await expect(lit).toHaveAttribute('data-ref', 'todo/title')
    await picked()
    await expect(lit).toHaveAttribute('data-ref', 'ideas/body')

    // The slider in a part's row draws that part alone to be seen through, which is no scene control.
    await list.getByRole('slider', { name: 'Opacity of todo/title', exact: true }).fill('0.4')
    await expect.poll(async () => (await scene(page))!.faded).toEqual({ 'todo/title': 0.4 })
    await expect(chips).toHaveCount(0)

    // Twice on a row brings its part to the middle of the view.
    needsWebGL((await scene(page))!.problem)
    const box = (await assembly.locator('.scene-view canvas').boundingBox())!
    const off = async () => Math.abs((await page.evaluate(() => window.__moldaTest!.point('ideas/body')!)).x - box.width / 2)
    const before = await off()
    await name('ideas/body').dblclick()
    await expect.poll(off).toBeLessThan(before / 3)
  } finally {
    await app.close()
  }
})

test("Escape goes back from Show only while Claude Code works, and the turn goes on", async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    const assembly = await openAssembly(page)
    await say(page, 'slow 20')
    await expect(status(page)).not.toHaveText('Idle')
    const only = assembly.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'Draw todo only', exact: true })
    await only.click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    await page.keyboard.press('Escape')
    await expect(only).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    await expect(status(page)).not.toHaveText('Idle')
  } finally {
    await app.close()
  }
})

test('the sheet of keys comes with ? or its button, keeps the keys while it is up, and gives the focus back', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    const assembly = await openAssembly(page)
    const sheet = page.getByRole('dialog', { name: 'Keys' })
    const button = assembly.getByRole('button', { name: 'Keys', exact: true })

    await toolsOf(assembly).pin.click()
    await page.keyboard.press('?')
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText('Fit what is selected', { ignoreCase: true })
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused()
    // While it is up no key of the view is heard, Tab stays in it, and Escape is the sheet's alone.
    await page.keyboard.press('v')
    await page.keyboard.press('Tab')
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(toolsOf(assembly).pin).toHaveAttribute('aria-pressed', 'true')

    await button.focus()
    await page.keyboard.press('Enter')
    await expect(sheet).toBeVisible()
    await page.keyboard.press('?')
    await expect(sheet).toHaveCount(0)
    await expect(button).toBeFocused()

    // In the composer ? is a character.
    await composer(page).click()
    await page.keyboard.type('?')
    await expect(composer(page)).toHaveValue('?')
    await expect(sheet).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('the tool bar holds one tool at a time, by a press or its key; Escape goes back to Select; a field keeps its keys', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes() })
  try {
    await newSession(page)
    const assembly = await openAssembly(page)
    const { select, pin } = toolsOf(assembly)
    expect([await pressed(select), await pressed(pin)]).toEqual(['true', 'false'])

    await pin.click()
    expect([await pressed(select), await pressed(pin)]).toEqual(['false', 'true'])
    await page.keyboard.press('Escape')
    await expect(select).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('p')
    await expect(pin).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('v')
    await expect(select).toHaveAttribute('aria-pressed', 'true')

    // By the keys alone, too.
    await pin.focus()
    await page.keyboard.press('Enter')
    await expect(pin).toHaveAttribute('aria-pressed', 'true')

    // Typed in the composer, a key is a letter, and Escape is the chat's.
    await composer(page).click()
    await page.keyboard.type('v')
    await page.keyboard.press('Escape')
    await expect(composer(page)).toHaveValue('v')
    await expect(pin).toHaveAttribute('aria-pressed', 'true')

    // An item's own page has the bar too, over a toolkit's view as over the app's.
    await assembly.getByRole('button', { name: 'Back to the map' }).click()
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item todo' })
    // The tool was put down with its page.
    await expect(toolsOf(item).select).toHaveAttribute('aria-pressed', 'true')
    await item.getByRole('tab', { name: 'Text', exact: true }).click()
    await page.keyboard.press('p')
    await expect(toolsOf(item).pin).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await app.close()
  }
})
