// The view's Measure in the real window (`pnpm build` first), with the example toolkit's notes: a distance between the
// front faces of two items, exact since the toolkit says what those faces are, and one with `≈` where it says nothing;
// a wall from a front face; a size kept in the brief with a check and without one; a new build that drops the sizes
// on faces it has no like of and says so; and Escape, which lets go of a first face before it puts Measure down. The
// agent is never run, the window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

type Vec3 = [number, number, number]

/** Two notes: todo at the origin, ideas 100 along X and 40 back along Y, so that their front faces are 40 apart. */
function project(): string {
  const dir = tempProject()
  const items = ['todo', 'ideas'].map((id, i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n\nA line of the body.\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, i * 40, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

/** From above: todo's title bar on top, and ideas' sheet beside its own bar, 2 lower. */
const ABOVE: Vec3 = [50, -60, 200]
const TODO_TITLE: Vec3 = [0, 8, 4]
const IDEAS_SHEET: Vec3 = [100, 30, 2]

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const bench = (page: Page) => page.getByRole('region', { name: 'Bench' })
const lane = (page: Page) => bench(page).getByRole('group', { name: 'Measure' })
const tags = (page: Page) => lane(page).locator('.bench-size-name > b')

/** A press of the view at a point of the project, seen from a camera there. */
async function press(page: Page, from: Vec3, point: Vec3): Promise<void> {
  await expect.poll(async () => (await scene(page))?.loading).toBe(false)
  await page.evaluate(([position, target]) => window.__moldaTest!.look({ position, target, fov: 40 }), [from, point] as const)
  // The bench's height follows what was pressed before, and the view moves up by half of it: the point is pressed once
  // it stands still over a few frames.
  const where = () =>
    page.evaluate(async (p) => {
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
      return JSON.stringify(window.__moldaTest!.project(p))
    }, point)
  let before = ''
  await expect.poll(async () => before === (before = await where())).toBe(true)
  const at = JSON.parse(before) as { x: number; y: number }
  const view = (await page.locator('.scene-view canvas').first().boundingBox())!
  await page.mouse.click(view.x + at.x, view.y + at.y)
}

/** Looking straight at the fronts, low, from in front of both. */
const FRONT: Vec3 = [50, -160, 1]
const TODO_FRONT: Vec3 = [0, -15, 1]
const IDEAS_FRONT: Vec3 = [100, 25, 1]
/** Another place on todo's front: where the first size's tag is not. */
const TODO_FRONT_LEFT: Vec3 = [-14, -15, 1]

async function open(dir: string) {
  const launched = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  const { app, page } = launched
  const call = await calls(app, page)
  for (const id of ['todo', 'ideas']) await expect.poll(async () => (await call('builds', { item: id })).content[0]!.text).toContain(`${id} #1 ok`)
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
  await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
  needsWebGL((await scene(page))!.problem)
  return { ...launched, call }
}

const measureButton = (page: Page) => page.getByRole('toolbar', { name: 'Tools of the view' }).locator('[data-group="view"]').getByRole('button', { name: 'Measure', exact: true })

test('Measure in the Assembly: exact between named faces, ≈ elsewhere, a wall, and Escape lets go of a first face first', async () => {
  const { app, page } = await open(project())
  try {
    const measure = measureButton(page)
    await measure.click()
    await expect(measure).toHaveAttribute('aria-pressed', 'true')
    await expect(lane(page)).toContainText('Press a face, or a round one for its diameter')

    // Two front faces the toolkit names: their distance is exact.
    await press(page, FRONT, TODO_FRONT)
    await expect(lane(page)).toContainText('Now a second face, on any item')
    await press(page, FRONT, IDEAS_FRONT)
    await expect(tags(page)).toHaveText(['40.00 mm'])
    // Its value is drawn over the model too, as a tag of its own.
    await expect(page.locator('.size-tag')).toHaveText(['40.00 mm'])
    await expect(lane(page)).toContainText('Nothing checks this one')
    // Its line goes from todo's front to ideas' plane, level with the press, and follows the model wherever it is drawn:
    // the bench growing under the view moves it up, with no move of the camera.
    const follows = async (): Promise<boolean> => {
      const [line, a, b] = await page.evaluate(async () => {
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
        const el = document.querySelector('.size-lines g line:not(.size-halo)')!
        const ends = ['x1', 'y1', 'x2', 'y2'].map((name) => Number(el.getAttribute(name)))
        return [ends, window.__moldaTest!.project([0, -15, 1])!, window.__moldaTest!.project([0, 25, 1])!] as const
      })
      return Math.hypot(line[0]! - a.x, line[1]! - a.y) < 1 && Math.hypot(line[2]! - b.x, line[3]! - b.y) < 1
    }
    await expect.poll(follows).toBe(true)
    const before = (await page.locator('.size-tag').boundingBox())!
    await page.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Section', exact: true }).click()
    await expect(bench(page).getByRole('group', { name: 'Section' })).toBeVisible()
    await expect.poll(async () => (await page.locator('.size-tag').boundingBox())!.y).toBeLessThan(before.y - 5)
    await expect.poll(follows).toBe(true)
    await page.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Section', exact: true }).click()
    await expect(bench(page).getByRole('group', { name: 'Section' })).toHaveCount(0)

    // A wall from the front: the face behind it is the mesh's, so it is about.
    await press(page, FRONT, TODO_FRONT_LEFT)
    await lane(page).getByRole('button', { name: /^Wall here: / }).click()
    await expect(tags(page)).toHaveText(['40.00 mm', '≈ 30.0 mm'])

    // Two faces the toolkit says nothing of, tops: their distance is about.
    await press(page, ABOVE, TODO_TITLE)
    await press(page, ABOVE, IDEAS_SHEET)
    await expect(tags(page)).toHaveText(['40.00 mm', '≈ 30.0 mm', '≈ 2.0 mm'])

    // Escape: the first face first, then Measure, and the sizes stay.
    await press(page, FRONT, [15, -15, 1])
    await expect(lane(page)).toContainText('Now a second face')
    await page.locator('.scene-view canvas').first().focus()
    await page.keyboard.press('Escape')
    await expect(lane(page)).toContainText('Press a face, or a round one')
    await expect(measure).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(measure).toHaveAttribute('aria-pressed', 'false')
    await expect(tags(page)).toHaveCount(3)
    // M takes it again.
    await page.keyboard.press('m')
    await expect(measure).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await app.close()
  }
})

test('Measure: a size is kept with a check and without; a new build drops the sizes on faces it has no like of, saying so, and keeps the rest', async () => {
  const dir = project()
  const { app, page, call } = await open(dir)
  try {
    await measureButton(page).click()
    await press(page, FRONT, TODO_FRONT)
    await press(page, FRONT, IDEAS_FRONT)
    await press(page, FRONT, TODO_FRONT_LEFT)
    await lane(page).getByRole('button', { name: /^Wall here: / }).click()
    // On ideas alone: its front to the top of its sheet, an angle.
    await press(page, FRONT, [112, 25, 1])
    await press(page, ABOVE, IDEAS_SHEET)
    await expect(tags(page)).toHaveText(['40.00 mm', '≈ 30.0 mm', '≈ 90°'])

    // The wall from the front is what the toolkit's Depth check holds.
    await lane(page).getByRole('button', { name: /^Wall ≈ 30\.0 mm/ }).click()
    await expect(lane(page)).toContainText('Checked by Depth')
    await lane(page).getByRole('button', { name: 'Keep as a requirement' }).click()
    await lane(page).getByRole('textbox', { name: 'Target' }).fill('30')
    await lane(page).getByRole('textbox', { name: 'Tolerance' }).fill('0.5')
    await lane(page).getByRole('button', { name: 'Add to the brief' }).click()
    await expect(lane(page)).toContainText(/In the brief: E\d+/)

    // The distance between the items: nothing checks it, and it is kept as words.
    await lane(page).getByRole('button', { name: /^Distance 40\.00 mm/ }).click()
    await expect(lane(page)).toContainText('Nothing checks this one')
    await lane(page).getByRole('button', { name: 'Keep as a requirement' }).click()
    await lane(page).getByRole('button', { name: 'Add to the brief' }).click()
    await expect(lane(page)).toContainText(/In the brief: E\d+/)

    const brief = (await call('brief', {})).content[0]!.text
    // A face is named as the ref map names it best: `front`, the alias of F2.
    expect(brief).toContain('"Wall of todo/front: ≈ 30.0 mm" Check: example_depth {"mm":30,"tolerance":0.5}')
    expect(brief).toContain('requirement on project, by the person: "Distance from todo/front to ideas/front: 40.00 mm"')
    // One with a face that has no name cannot be kept.
    await lane(page).getByRole('button', { name: /^Angle ≈ 90°/ }).click()
    await expect(lane(page)).toContainText('Measured on a face with no name, so it cannot be kept.')
    await expect(lane(page).getByRole('button', { name: 'Keep as a requirement' })).toHaveCount(0)

    // A change of todo's note builds it again. The example's notes give the front face no like in a new build, so
    // the two sizes on todo's front go, and the lane says so; the one on ideas stays.
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n\nAnother line.\n')
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #2 ok')
    await expect(tags(page)).toHaveText(['≈ 90°'])
    await expect(lane(page)).toContainText('2 sizes were on faces the new build no longer has')
    await expect(page.locator('.size-tag')).toHaveText(['≈ 90°'])
  } finally {
    await app.close()
  }
})
