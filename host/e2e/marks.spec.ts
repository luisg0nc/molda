// Marks end to end in the real window, with the example toolkit (`pnpm build` first) and the stand-in agent: never the
// real claude. No screenshot is taken: the specs ask the window what it drew.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { needsWebGL, newSession, say, screen, status } from './helpers'
import { launch, tempProject } from './launch'

/** A project with one note, `todo`. */
function projectOfANote(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\neggs\n')
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }] }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const marks = (page: Page) => page.evaluate(() => window.molda.marks.list(window.__moldaTest!.state().project!.id))
/**
 * How many pixels of the scene on show have the colour of a pin's disc: drawn, and read from its canvas in the same
 * task, before the browser lets go of what was drawn.
 */
const pinPixels = (page: Page): Promise<number> =>
  page.evaluate(() => {
    window.__moldaTest!.painted()
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-canvas canvas')!
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const on = copy.getContext('2d')!
    on.drawImage(canvas, 0, 0)
    const { data } = on.getImageData(0, 0, copy.width, copy.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - 0xd9) < 8 && Math.abs(data[i + 1] - 0x2b) < 8 && Math.abs(data[i + 2] - 0x6a) < 8) count++
    }
    return count
  })
const list = (page: Page): Locator => page.getByRole('region', { name: 'Marks' })

/** The last card of a tool of MOLDA's, once it is done, opened. */
async function done(page: Page, cards: number): Promise<Locator> {
  const all = screen(page).locator('.chat-tool[data-own]')
  await expect(all).toHaveCount(cards)
  await expect(all.last()).toHaveAttribute('data-state', 'done')
  await expect(status(page)).toHaveText('Idle')
  await all.last().locator('.chat-tool-line').click()
  return all.last()
}

/** What the last prompt that had something added to it was told, once there are `count` such prompts. */
async function told(page: Page, count: number): Promise<Locator> {
  const added = screen(page).locator('.chat-added')
  await expect(added).toHaveCount(count)
  await expect(status(page)).toHaveText('Idle')
  await added.last().getByRole('button', { name: 'Show text' }).click()
  return added.last().locator('.chat-added-text')
}

test("the agent's mark is listed and drawn, and the person's draft goes with the next prompt", async () => {
  const dir = projectOfANote()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newSession(page)
    await say(page, 'tool mcp__molda__mark_add {"ref":"todo/title","note":"here"}')
    await expect(await done(page, 1)).toContainText('Put mark #1 on todo/title')
    await expect(list(page).getByRole('listitem')).toContainText(['#1 todo/title here'])
    await say(page, 'tool mcp__molda__marks {}')
    await expect(await done(page, 2)).toContainText('#1 sent, by the agent, on todo/title')

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    await expect.poll(async () => (await scene(page))?.pins).toBe(1)
    needsWebGL((await scene(page))!.problem)
    // And really painted.
    await expect.poll(() => pinPixels(page)).toBeGreaterThan(50)

    // The person's pin, at the point they click with the pin tool.
    const assembly = page.getByRole('region', { name: 'Assembly' })
    const tool = assembly.getByRole('button', { name: 'Pin', exact: true })
    // On the scene, in its bar: within what the view takes up, not in the head over it.
    const within = await assembly.locator('.scene-view').boundingBox()
    const bar = await assembly.getByRole('toolbar', { name: 'Tools of the view' }).boundingBox()
    // Down its left edge, taller than it is wide.
    expect(bar!.y).toBeGreaterThanOrEqual(within!.y)
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(within!.y + within!.height)
    expect(bar!.x).toBeGreaterThanOrEqual(within!.x)
    expect(bar!.x + bar!.width).toBeLessThan(within!.x + within!.width / 4)
    expect(bar!.height).toBeGreaterThan(bar!.width)
    await tool.click()
    await expect(tool).toHaveAttribute('aria-pressed', 'true')
    const picked = await page.evaluate(() => {
      const at = window.__moldaTest!.point('todo/body')!
      return window.__moldaTest!.pick(at.x, at.y)
    })
    expect(picked?.ref).toBe('todo/body')
    await expect.poll(async () => (await scene(page))?.pins).toBe(2)
    await tool.click()
    // A click with the tool held selects nothing.
    expect(await page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))).toMatchObject({ refs: [] })

    const field = list(page).getByRole('textbox', { name: 'Note of mark #2' })
    await expect(list(page)).toContainText('Goes with your next prompt')
    await field.fill('move it')
    // Sent as the person sends it: leaving the field for the composer saves the note.
    const before = await screen(page).locator('.chat-added').count()
    await say(page, 'say again')
    await expect(await told(page, before + 1)).toContainText('Marks with this prompt: #2 on todo/body: "move it"')
    await expect(screen(page).getByRole('list', { name: 'Marks with this prompt' }).last()).toHaveText('#2 move it')
    await expect(field).toHaveCount(0)
    expect((await marks(page)).map((m) => [m.id, m.status, m.by, m.note])).toEqual([
      ['1', 'sent', 'agent', 'here'],
      ['2', 'sent', 'person', 'move it']
    ])
    expect((JSON.parse(readFileSync(join(dir, '.molda', 'marks.json'), 'utf8')) as { marks: unknown[] }).marks).toEqual(await marks(page))

    // A draft goes once.
    await say(page, 'say once more')
    await expect(await told(page, before + 2)).not.toContainText('Marks with this prompt')

    await say(page, 'tool mcp__molda__mark_resolve {"id":"1","note":"done"}')
    await expect.poll(async () => (await scene(page))?.pins).toBe(1)
    await list(page).getByRole('button', { name: 'Resolve mark #2' }).click()
    await expect.poll(async () => (await scene(page))?.pins).toBe(0)
    if ((await scene(page))!.problem === null) await expect.poll(() => pinPixels(page)).toBe(0)
    await expect(list(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("a toolkit's view takes a pin on a line and draws it; marks are kept, and a broken file is moved aside", async () => {
  const dir = projectOfANote()
  const first = await launch({ project: dir })
  try {
    const { page } = first
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item todo' })
    await item.getByRole('tab', { name: 'Text', exact: true }).click()
    const lines = item.getByRole('tabpanel').locator('pre > span')
    await expect(lines).toHaveCount(3)
    // Without the tool a click is no pin.
    await lines.nth(2).click()
    await item.getByRole('button', { name: 'Pin', exact: true }).click()
    await lines.nth(1).click()
    await expect(lines.nth(1)).toHaveText('milk  ● #1\n', { useInnerText: false })
    expect(await marks(page)).toMatchObject([{ id: '1', status: 'draft', by: 'person', anchor: { in: 'view', view: 'todo/text', data: { line: 2 } } }])
    await expect(list(page)).toContainText('todo/text')
  } finally {
    await first.app.close()
  }

  const again = await launch({ project: dir })
  try {
    await expect(list(again.page).getByRole('textbox', { name: 'Note of mark #1' })).toBeVisible()
  } finally {
    await again.app.close()
  }

  writeFileSync(join(dir, '.molda', 'marks.json'), '{ nope')
  const broken = await launch({ project: dir })
  try {
    await expect(broken.page.locator('[data-region="notices"]')).toContainText('marks.json cannot be read')
    expect(await marks(broken.page)).toEqual([])
  } finally {
    await broken.app.close()
  }
})

test('with a part selected, "Applies to" its item offers a pinned note there, whose words are asked for', async () => {
  const dir = projectOfANote()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1440x900' } })
  try {
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()
    const applies = page.getByRole('region', { name: 'Item todo' }).getByRole('complementary', { name: 'Applies to todo' })
    await expect(applies.getByRole('heading', { name: 'Applies to todo' })).toBeVisible()
    const pin = applies.getByRole('button', { name: 'Pin a note here' })
    await expect(pin).toHaveCount(0)
    expect(await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['todo/body'], 'scene'))).toEqual({ ok: true })
    await pin.click()
    const field = list(page).getByRole('textbox', { name: 'Note of mark #1' })
    await expect(field).toBeFocused()
    expect(await marks(page)).toMatchObject([{ id: '1', item: 'todo', status: 'draft', by: 'person', anchor: { in: 'scene', ref: 'todo/body', point: [expect.any(Number), expect.any(Number), expect.any(Number)] } }])
  } finally {
    await app.close()
  }
})
