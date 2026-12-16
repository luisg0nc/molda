// The person's camera in the real window (`pnpm build` first): a turn about what is under the pointer, the wheel's zoom
// towards it, and the camera of each view kept while the project is open. The example toolkit alone, with two notes.
// The agent is never run, the window is never shown, and no screenshot is taken: the specs ask the window.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { closeProject, needsWebGL, openFolder } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

function projectOfNotes(): { project: string; toolkits: string } {
  const toolkits = exampleToolkitAlone()
  const project = tempProject()
  for (const id of ['todo', 'ideas']) {
    mkdirSync(join(project, id))
    writeFileSync(join(project, id, 'note.md'), `# ${id}\n`)
  }
  const note = (id: string, x: number) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [x, 0, 0], rotation: [0, 0, 0] } })
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [note('todo', 0), note('ideas', 60)] }))
  return { project, toolkits }
}

const report = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const camera = (page: Page) => page.evaluate(() => window.__moldaTest!.camera())
const point = (page: Page, ref: string) => page.evaluate((one) => window.__moldaTest!.point(one), ref)
/** After the window has drawn twice. */
const settled = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

async function drawn(page: Page, ids: string[]): Promise<void> {
  await expect.poll(async () => (await report(page))?.drawn).toEqual(ids)
  await expect.poll(async () => (await report(page))?.loading).toBe(false)
  needsWebGL((await report(page))!.problem)
  await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
}

const assembly = (page: Page) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true })
/** The direction the camera looks from, to three places. */
const from = ({ position, target }: { position: number[]; target: number[] }) => {
  const d = position.map((n, i) => n - target[i]!)
  const length = Math.hypot(...d)
  return d.map((n) => Math.round((n / length) * 1000) / 1000)
}

test('a drag turns about what is under the pointer, and with Shift pans as before', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    // A whole pixel by the middle of the title: what is there, which a click selects.
    const middleOf = (await point(page, 'ideas/title'))!
    const at = { x: Math.round(middleOf.x), y: Math.round(middleOf.y) }
    const picked = (await page.evaluate(({ x, y }) => window.__moldaTest!.pick(x, y), at))!
    expect(picked.ref).toBe('ideas/title')
    const selected = () => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)
    await expect.poll(selected).toEqual(['ideas/title'])
    const before = (await camera(page))!
    await page.mouse.move(view.x + at.x, view.y + at.y)
    await page.mouse.down()
    await page.mouse.move(view.x + at.x + 70, view.y + at.y + 35, { steps: 6 })
    await settled(page)
    const turned = (await camera(page))!
    expect(from(turned)).not.toEqual(from(before))
    // It stayed where it was in the view, and the target stayed in the middle of it.
    const still = (await page.evaluate((one) => window.__moldaTest!.project(one), picked.point!))!
    expect(Math.hypot(still.x - at.x, still.y - at.y)).toBeLessThan(1)
    const middle = (await page.evaluate((target) => window.__moldaTest!.project(target), turned.target as [number, number, number]))!
    expect(Math.hypot(middle.x - view.width / 2, middle.y - view.height / 2)).toBeLessThan(1)
    await page.mouse.up()
    // A drag is no click: the selection is as it was.
    await settled(page)
    expect(await selected()).toEqual(['ideas/title'])

    // Shift and the first button pan, as the controls always did: the view looks the same way from elsewhere.
    const panned = (await camera(page))!
    await page.keyboard.down('Shift')
    await page.mouse.move(view.x + 40, view.y + view.height - 60)
    await page.mouse.down()
    await page.mouse.move(view.x + 120, view.y + view.height - 100, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await settled(page)
    const after = (await camera(page))!
    expect(after.target).not.toEqual(panned.target)
    expect(from(after)).toEqual(from(panned))
  } finally {
    await app.close()
  }
})

test('the wheel does nothing while a turn is under way, so the turn never jumps, and zooms again once it ends', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    const far = ({ position, target }: { position: number[]; target: number[] }) => Math.hypot(...position.map((n, i) => n - target[i]!))
    const start = { x: view.x + view.width / 2 + 40, y: view.y + view.height / 2 + 20 }
    const before = (await camera(page))!
    for (const ends of ['up', 'blur'] as const) {
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(start.x + 30, start.y + 10, { steps: 3 })
      await settled(page)
      const turning = (await camera(page))!
      await page.mouse.wheel(0, -360)
      await settled(page)
      // Nothing zoomed, and the next move goes on from where the turn was.
      expect(far((await camera(page))!)).toBeCloseTo(far(turning), 6)
      await page.mouse.move(start.x + 45, start.y + 15, { steps: 2 })
      await settled(page)
      expect(far((await camera(page))!)).toBeCloseTo(far(before), 6)
      // However it ends, the wheel zooms again.
      if (ends === 'up') await page.mouse.up()
      else await page.evaluate(() => window.dispatchEvent(new Event('blur')))
      const ended = (await camera(page))!
      await page.mouse.wheel(0, -120)
      await expect.poll(async () => far((await camera(page))!)).toBeLessThan(far(ended) - 1e-3)
      if (ends === 'blur') await page.mouse.up()
      await settled(page)
      before.position = (await camera(page))!.position
      before.target = (await camera(page))!.target
    }
  } finally {
    await app.close()
  }
})

test('the wheel zooms towards what is under the pointer, in both projections, with the target in the middle', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    for (const projection of ['perspective', 'ortho'] as const) {
      if (projection === 'ortho') {
        await page.locator('.scene-view canvas').focus()
        await page.keyboard.press('o')
        await expect.poll(async () => (await camera(page))?.zoom).toBeDefined()
      }
      const middleOf = (await point(page, 'ideas/title'))!
      const at = { x: Math.round(middleOf.x), y: Math.round(middleOf.y) }
      const picked = (await page.evaluate(({ x, y }) => window.__moldaTest!.pick(x, y), at))!
      expect(picked.ref).toBe('ideas/title')
      const before = (await camera(page))!
      await page.mouse.move(view.x + at.x, view.y + at.y)
      for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120)
      await expect.poll(async () => JSON.stringify(await camera(page))).not.toBe(JSON.stringify(before))
      await settled(page)
      const after = (await camera(page))!
      // Nearer, or larger: what is under the pointer stays there, within a pixel.
      if (projection === 'ortho') expect(after.zoom!).toBeGreaterThan(before.zoom!)
      else expect(Math.hypot(...after.position.map((n, i) => n - picked.point![i]!))).toBeLessThan(Math.hypot(...before.position.map((n, i) => n - picked.point![i]!)))
      const still = (await page.evaluate((one) => window.__moldaTest!.project(one), picked.point!))!
      expect(Math.hypot(still.x - at.x, still.y - at.y)).toBeLessThan(1)
      const middle = (await page.evaluate((target) => window.__moldaTest!.project(target), after.target as [number, number, number]))!
      expect(Math.hypot(middle.x - view.width / 2, middle.y - view.height / 2)).toBeLessThan(1)
    }
  } finally {
    await app.close()
  }
})

test('with reduced motion asked for, the camera goes where it is sent at once; else it swings', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    /** The way the camera looks from, as a view key is pressed, before anything is drawn. */
    const asItIsPressed = (key: string) =>
      page.evaluate((one) => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: one, bubbles: true }))
        const { position, target } = window.__moldaTest!.camera()!
        const d = position.map((n, i) => n - target[i]!)
        const length = Math.hypot(...d)
        return d.map((n) => Math.round((n / length) * 1000) / 1000)
      }, key)
    const fromFront = [0, -1, 0]
    // It swings: the camera has not moved yet as the key is heard.
    expect(await asItIsPressed('2')).not.toEqual(fromFront)
    await expect.poll(async () => from((await camera(page))!)).toEqual(fromFront)
    await asItIsPressed('1')
    await expect.poll(async () => from((await camera(page))!)).not.toEqual(fromFront)
    await settled(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await asItIsPressed('2')).toEqual(fromFront)
    // Asked at each move.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    expect(await asItIsPressed('4')).not.toEqual([0, 0, 1])
  } finally {
    await app.close()
  }
})

test('the cube and the axis marker turn with a drag, and show the camera a view is opened again with', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  /** How the cube's faces are turned and where the marker's arms end, as the page has them, to a thousandth. */
  const shown = () =>
    page.locator('.scene-view').evaluate((view) => {
      // A nought is a nought, whichever side of it the sums came down on.
      const round = (n: number) => Math.round(n * 1000) / 1000 + 0
      return {
        cube: [...view.querySelectorAll<HTMLElement>('.view-cube-face')].map((face) => [...new DOMMatrix(face.style.transform).toFloat64Array()].map(round)),
        marker: ['x', 'y', 'z'].map((axis) => {
          const line = view.querySelector(`.axis-marker [data-axis='${axis}'] line`)!
          return [round(Number(line.getAttribute('x2'))), round(Number(line.getAttribute('y2')))]
        })
      }
    })
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    await settled(page)
    const framed = await shown()
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    await page.mouse.move(view.x + 60, view.y + view.height - 120)
    await page.mouse.down()
    await page.mouse.move(view.x + 150, view.y + view.height - 140, { steps: 5 })
    await settled(page)
    // While the drag is still held.
    const turning = await shown()
    for (const part of ['cube', 'marker'] as const) expect(turning[part]).not.toEqual(framed[part])
    await page.mouse.up()
    await settled(page)
    const left = await shown()

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'todo' }).click()
    await drawn(page, ['todo'])
    await settled(page)
    // A view never seen is framed, and so is what stands over it.
    expect(await shown()).toEqual(framed)
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    await settled(page)
    expect(await shown()).toEqual(left)
  } finally {
    await app.close()
  }
})

test('the camera of each view is as it was left until the project is closed, and then all is framed', async () => {
  const { project, toolkits } = projectOfNotes()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  /** A drag over the view, which turns it, let go once the window has drawn it. */
  const turn = async (dx: number): Promise<void> => {
    const view = (await page.locator('.scene-view canvas').boundingBox())!
    await page.mouse.move(view.x + 60, view.y + view.height - 80)
    await page.mouse.down()
    await page.mouse.move(view.x + 60 + dx, view.y + view.height - 100, { steps: 5 })
    await page.mouse.up()
    await settled(page)
  }
  /** The camera, to a thousandth. */
  const now = async () => {
    const { position, target, zoom } = (await camera(page))!
    const round = (n: number) => Math.round(n * 1000) / 1000
    return { position: position.map(round), target: target.map(round), zoom }
  }
  const bar = page.getByRole('navigation', { name: 'Project' })
  const toItem = async (id: string) => {
    // Its name says how it stands after its id.
    await bar.getByRole('link', { name: id }).click()
    await expect(page.getByRole('region', { name: `Item ${id}` }).getByRole('tab', { name: '3D', exact: true })).toHaveAttribute('aria-selected', 'true')
    await drawn(page, [id])
  }
  try {
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    const framed = await now()
    await turn(90)
    const assemblyLeft = await now()
    expect(assemblyLeft).not.toEqual(framed)

    // An item's view the first time: all of it framed, as ever. Turned, and left.
    await toItem('todo')
    const itemFramed = await now()
    await turn(-70)
    const itemLeft = await now()
    expect(itemLeft).not.toEqual(itemFramed)

    // Back in the Assembly, it is as it was left; in the item's view, the same.
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    expect(await now()).toEqual(assemblyLeft)
    await toItem('todo')
    expect(await now()).toEqual(itemLeft)
    // Another item's, never seen, is framed.
    await toItem('ideas')
    expect(await now()).not.toEqual(itemLeft)

    // Left in orthographic, the projection turned back elsewhere: the same target, in the projection now in use.
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    await page.locator('.scene-view canvas').focus()
    await page.keyboard.press('o')
    await expect.poll(async () => (await camera(page))?.zoom).toBe(1)
    const ortho = await now()
    await toItem('todo')
    await page.locator('.scene-view canvas').focus()
    await page.keyboard.press('o')
    await expect.poll(async () => (await camera(page))?.zoom).toBeUndefined()
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    const back = await now()
    expect(back.zoom).toBeUndefined()
    expect(back.target).toEqual(ortho.target)
    expect(from(back)).toEqual(from(ortho))

    // Closed and opened again: all is framed, as at first.
    await closeProject(page)
    await expect(bar).toHaveCount(0)
    await openFolder(page, project)
    await assembly(page).click()
    await drawn(page, ['todo', 'ideas'])
    expect(await now()).toEqual(framed)
  } finally {
    await app.close()
  }
})
