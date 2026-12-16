// The chat's width in the real window: its handle by keyboard and by the pointer, the width kept for this computer, and
// the open page at either end. `pnpm build` first. The window is never shown, and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, turn } from './helpers'
import { launch, tempProject } from './launch'

function projectOfOneNote(name = 'lamp'): string {
  const dir = tempProject(name)
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\n')
  const items = [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name, toolkits: ['example'], items }))
  return dir
}

const chat = (page: Page): Locator => page.locator('.project-chat')
const handle = (page: Page): Locator => page.getByRole('separator', { name: 'Chat width' })
const width = async (of: Locator): Promise<number> => Math.round((await of.boundingBox())!.width)
const kept = (config: string): unknown => (JSON.parse(readFileSync(config, 'utf8')) as { chatWidth?: unknown }).chatWidth

/** What of the window, the chat and the open page has more across than it shows. */
const across = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    ['html', '.project-screen', '.project-page', '.project-chat', '.session-head', '.session-body', '.item-page-body'].filter((one) => {
      const el = document.querySelector(one)
      return el !== null && el.scrollWidth > el.clientWidth
    })
  )

/** Takes the handle and lets go of it `by` pixels further left. */
async function drag(page: Page, by: number): Promise<void> {
  const box = (await handle(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - by, y, { steps: 8 })
  await page.mouse.up()
}

test("the chat's handle moves it by keyboard and pointer, within its least and greatest, and the width is this computer's", async () => {
  const env = { MOLDA_TEST_SIZE: '1280x800' }
  const first = await launch({ agent: true, project: projectOfOneNote(), env })
  const { page, config } = first
  try {
    await newSession(page)
    await turn(page, 'say hello')
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '330')
    await expect(handle(page)).toHaveAttribute('aria-valuemin', '300')
    await expect(handle(page)).toHaveAttribute('aria-valuemax', '640')

    await handle(page).focus()
    await page.keyboard.press('ArrowLeft')
    expect(await width(chat(page))).toBe(346)
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('ArrowRight')
    expect(await width(chat(page))).toBe(300)
    await expect(handle(page)).toHaveAttribute('aria-valuenow', '300')
    expect(await across(page)).toEqual([])
    await page.keyboard.press('Home')
    expect(await width(chat(page))).toBe(330)

    await drag(page, 120)
    await expect.poll(() => width(chat(page))).toBe(450)
    await expect(handle(page)).toBeFocused()
    await expect.poll(() => kept(config)).toBe(450)

    await drag(page, 2000)
    await expect.poll(() => width(chat(page))).toBe(640)
    expect(await across(page)).toEqual([])
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    expect(await across(page)).toEqual([])

    await handle(page).dblclick()
    await expect.poll(() => width(chat(page))).toBe(330)
    await expect.poll(() => kept(config)).toBeUndefined()
    // A click alone chooses no width.
    await handle(page).click()
    await handle(page).press('Tab')
    expect(kept(config)).toBeUndefined()

    await drag(page, 90)
    await expect.poll(() => kept(config)).toBe(420)
  } finally {
    await first.app.close()
  }

  // Another project, the same computer.
  const next = await launch({ project: projectOfOneNote('shade'), config, env })
  try {
    await expect.poll(() => width(chat(next.page))).toBe(420)
    await expect(handle(next.page)).toHaveAttribute('aria-valuenow', '420')
  } finally {
    await next.app.close()
  }
})

/** From now on: the window's own resize events, and the most of them there were between two frames. */
const countResizes = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen = { told: 0, mostInAFrame: 0, inThisFrame: 0 }
    window.addEventListener('resize', () => {
      seen.told += 1
      seen.mostInAFrame = Math.max(seen.mostInAFrame, (seen.inThisFrame += 1))
    })
    const frame = (): void => {
      seen.inThisFrame = 0
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    Object.assign(window, { resizes: seen })
  })
const resizes = (page: Page): Promise<{ told: number; mostInAFrame: number }> => page.evaluate(() => (window as unknown as { resizes: { told: number; mostInAFrame: number } }).resizes)

test('as the chat moves, what listens for the window to be resized is told, once a frame at most, and the scene takes its new room', async () => {
  const { app, page } = await launch({ project: projectOfOneNote(), env: { MOLDA_TEST_SIZE: '1440x900' } })
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    const scene = page.locator('.scene-canvas')
    await expect(scene).toBeVisible()
    await expect.poll(() => width(chat(page))).toBe(372)
    await countResizes(page)
    const before = await width(scene)

    // Many moves of the pointer, faster than the frames.
    const box = (await handle(page).boundingBox())!
    await page.mouse.move(box.x + 3, box.y + 200)
    await page.mouse.down()
    await page.mouse.move(box.x + 3 - 200, box.y + 200, { steps: 60 })
    await expect.poll(() => width(chat(page))).toBe(572)
    const dragged = await resizes(page)
    expect(dragged.told).toBeGreaterThan(0)
    expect(dragged.mostInAFrame).toBe(1)
    await page.mouse.up()
    await expect.poll(() => width(chat(page))).toBe(572)
    expect(await width(scene)).toBe(before - 200)

    // Letting go draws at once where the pointer is, and here it was drawn there already.
    const after = await resizes(page)
    expect(after.told).toBe(dragged.told)

    await handle(page).press('Home')
    await expect.poll(async () => (await resizes(page)).told).toBe(after.told + 1)
  } finally {
    await app.close()
  }
})

/** What the chat's heading reads as, and the size its picture was drawn from; 0 while there is none. */
const heading = (page: Page) => chat(page).getByRole('heading', { level: 1, name: 'Claude Code', exact: true })
const pictured = (page: Page): Promise<number> => heading(page).evaluate((el) => el.querySelector('img')?.naturalWidth ?? 0)

test("the chat's head has Claude Code's mark for its name, and the words when the agent command is replaced", async () => {
  // No stand-in is named: the command is Claude Code's own, and under test no session is started with it.
  const own = await launch({ project: projectOfOneNote(), env: { MOLDA_AGENT_CMD: '' } })
  try {
    // Loaded, under the window's own policy.
    await expect.poll(() => pictured(own.page)).toBeGreaterThan(0)
    await expect(heading(own.page).getByRole('img', { name: 'Claude Code' })).toHaveAttribute('title', 'Claude Code')
    expect(Math.round((await heading(own.page).locator('img').boundingBox())!.height)).toBe(22)
    // The chat alone: none of MOLDA's own marks is it.
    await expect(own.page.locator('.agent-mark')).toHaveCount(1)
  } finally {
    await own.app.close()
  }

  const replaced = await launch({ agent: true, project: projectOfOneNote() })
  try {
    await expect(heading(replaced.page)).toHaveText('Claude Code')
    await newSession(replaced.page)
    await expect(replaced.page.locator('.agent-mark')).toHaveCount(0)
  } finally {
    await replaced.app.close()
  }
})
