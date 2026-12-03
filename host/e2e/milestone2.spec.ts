// The stage 2 milestone, walked in one run with the stand-in agent (never the real claude) and the example toolkit
// (`pnpm build` first): a folder is opened, two items are made with the person's yes, one is placed, the Assembly draws
// both, and the agent selects, shows and pictures a part of one. The window is never shown and no screenshot is taken.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsWebGL, newSession, openFolder, say, screen, sizeOf, status } from './helpers'
import { launch, tempProject } from './launch'

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

/** A prompt that has the stand-in call a tool of MOLDA's. */
const sayTool = (page: Page, tool: string, args: object): Promise<void> => say(page, `tool mcp__molda__${tool} ${JSON.stringify(args)}`)

/** The card of the call that makes this many of MOLDA's tools, once it has ended well and the turn with it, opened. */
async function done(page: Page, count: number): Promise<Locator> {
  const cards = screen(page).locator('.chat-tool[data-own]')
  await expect(cards).toHaveCount(count)
  // Longer than `look` is given by the app: its first picture is drawn with no GPU, and can take seconds.
  await expect(cards.last()).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
  await expect(status(page)).toHaveText('Idle')
  await cards.last().locator('.chat-tool-line').click()
  return cards.last()
}

test('the stage 2 milestone: two items made, placed, drawn together, selected, shown and pictured', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true })
  try {
    await openFolder(page, dir)
    await newSession(page)

    // The agent makes two items. Each waits for the person's yes.
    for (const [i, id] of ['todo', 'ideas'].entries()) {
      await sayTool(page, 'item_new', { toolkit: 'example', kind: 'note', id })
      const allow = screen(page).getByRole('button', { name: 'Allow', exact: true })
      await expect(allow).toBeVisible()
      expect(existsSync(join(dir, id))).toBe(false)
      await allow.click()
      await expect(await done(page, i + 1)).toContainText(`Made ${id}`)
      expect(readFileSync(join(dir, id, 'note.md'), 'utf8')).toBe(`# ${id}\n`)
    }

    // A new item is not placed: the agent places each.
    await sayTool(page, 'item_place', { item: 'todo', position: [0, 0, 0] })
    await expect(await done(page, 3)).toContainText('Placed todo at [0, 0, 0] mm')
    await sayTool(page, 'item_place', { item: 'ideas', position: [60, 0, 0] })
    await expect(await done(page, 4)).toContainText('Placed ideas at [60, 0, 0] mm')

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    await expect(assembly).toBeVisible()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo', 'ideas'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    const problem = (await scene(page))!.problem
    needsWebGL(problem)

    await sayTool(page, 'select', { refs: ['ideas/title'] })
    await expect(await done(page, 5)).toContainText('Selected ideas/title.')
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ideas/title'])

    await sayTool(page, 'show', { view: 'assembly', ref: 'ideas/title' })
    await expect(await done(page, 6)).toContainText('Showing assembly with ideas/title framed.')
    await expect(page.locator('.show-pill')).toContainText('Claude is showing ideas/title')
    await expect(assembly).toBeVisible()

    await sayTool(page, 'look', { view: 'assembly' })
    await expect(await done(page, 7)).toContainText('assembly, 1280x800.')
    // A card shows no picture: the same call over the server the stand-in uses gives its bytes to be read.
    const looked = await (await calls(app, page))('look', { view: 'assembly' })
    expect(looked.isError).toBeFalsy()
    expect(looked.content[0]).toEqual({ type: 'text', text: 'assembly, 1280x800.' })
    expect(looked.content[1].mimeType).toBe('image/png')
    expect(sizeOf(Buffer.from(looked.content[1].data!, 'base64'))).toEqual({ width: 1280, height: 800 })
    expect(await page.evaluate(() => window.__moldaTest!.pictured())).toMatchObject({ view: 'assembly', drawn: ['todo', 'ideas'], highlighted: ['ideas/title'] })

    const note = (id: string, x: number) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [x, 0, 0], rotation: [0, 0, 0] } })
    expect((JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: unknown[] }).items).toEqual([note('todo', 0), note('ideas', 60)])
  } finally {
    await app.close()
  }
})
