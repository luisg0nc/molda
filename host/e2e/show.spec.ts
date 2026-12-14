// `show` in the real window, called by the stand-in agent (never the real claude) with the example toolkit
// (`pnpm build` first): the page it takes the view to, the pill and the way back, and the offer made while the person
// is typing. The window is never shown.
import { expect, type Locator, type Page, test } from '@playwright/test'
import { composer, needsWebGL, newItem, newSession, say, screen, status } from './helpers'
import { launch, tempProject } from './launch'

const items = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const pill = (page: Page): Locator => page.locator('.show-pill')
const selection = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))

async function newReadyItem(page: Page, id: string): Promise<void> {
  await newItem(page, id)
  await expect(items(page).locator(`[data-item="${id}"]`)).toHaveAttribute('data-state', 'ready')
}

/** The text of the last card of a tool of MOLDA's, once there are this many and it has ended. */
async function result(page: Page, count: number, state: 'done' | 'error'): Promise<Locator> {
  const cards = screen(page).locator('.chat-tool[data-own]')
  await expect(cards).toHaveCount(count)
  await expect(cards.last()).toHaveAttribute('data-state', state)
  await expect(status(page)).toHaveText('Idle')
  await cards.last().locator('.chat-tool-line').click()
  return cards.last()
}

/** A prompt that calls `show` at once: sending it ends the person's typing. */
const sayShow = (page: Page, args: object): Promise<void> => say(page, `tool mcp__molda__show ${JSON.stringify(args)}`)

/**
 * A prompt that calls `show` while the person writes the next one: a key in the box once this is sent, and the stand-in
 * calls a second later, within the 2 s the person is busy for.
 */
async function sayShowWhileTyping(page: Page, args: object): Promise<void> {
  await say(page, `slow 1\ntool mcp__molda__show ${JSON.stringify(args)}`)
  await composer(page).press('x')
}

test("show takes the person to an item's view, says so, and Back to my view returns to the Map", async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newReadyItem(page, 'todo')
    await newSession(page)

    await sayShow(page, { view: 'todo/text', ref: 'todo/title' })
    const item = page.getByRole('region', { name: 'Item todo' })
    await expect(item.getByRole('tab', { name: 'Text', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(item.getByRole('tabpanel').locator('pre')).toHaveText('# todo\n', { useInnerText: false })
    await expect(pill(page)).toContainText('Claude is showing todo/title')
    await expect(await result(page, 1, 'done')).toContainText('Showing todo/text with todo/title framed.')
    expect(await selection(page)).toEqual({ refs: ['todo/title'], from: 'agent' })

    await pill(page).getByRole('button', { name: 'Back to my view', exact: true }).click()
    await expect(items(page)).toBeVisible()
    await expect(pill(page)).toHaveCount(0)

    // The prompt is told what the person looks at.
    await say(page, 'say where')
    await expect(screen(page).getByRole('button', { name: 'Show text' })).toHaveCount(2)
    await expect(status(page)).toHaveText('Idle')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText('Looking at: map')

    await sayShow(page, { view: 'todo/plan' })
    await expect(await result(page, 2, 'error')).toContainText('todo has no view "plan". Its views are scene, text, stage.')
    await sayShow(page, { view: 'assembly', ref: 'todo/nothing' })
    await expect(await result(page, 3, 'error')).toContainText("todo/nothing is not one of todo's.")
    await expect(items(page)).toBeVisible()
  } finally {
    await app.close()
  }
})

test('while the person types, show is offered under the chat, and Show takes it up', async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newReadyItem(page, 'todo')
    // The Assembly frames only what is placed in it.
    await page.evaluate(() => window.molda.items.place(window.__moldaTest!.state().project!.id, 'todo'))
    await newSession(page)
    const offer = page.locator('.show-offer')

    await sayShowWhileTyping(page, { view: 'assembly', ref: 'todo/title' })
    await expect(offer).toContainText('Claude wants to show todo/title')
    await expect(await result(page, 1, 'done')).toContainText('The person is busy in the view; it is offered to them: "Claude wants to show assembly".')
    await expect(items(page)).toBeVisible()
    await offer.getByRole('button', { name: 'Not now', exact: true }).click()
    await expect(offer).toHaveCount(0)
    await expect(items(page)).toBeVisible()

    await composer(page).fill('')
    await sayShowWhileTyping(page, { view: 'assembly', ref: 'todo/title' })
    await offer.getByRole('button', { name: 'Show', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Assembly' })).toBeVisible()
    await expect(pill(page)).toContainText('Claude is showing todo/title')
    await expect(offer).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("show of an alias of the example's ref map frames the triangles it leads to", async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newReadyItem(page, 'todo')
    await newSession(page)
    await sayShow(page, { view: 'todo', ref: 'todo/front' })
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn).toEqual(['todo'])
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.loading).toBe(false)
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
    // Framed: the middle of its triangles is in the middle of the view (a show selects nothing).
    await expect
      .poll(() =>
        page.evaluate(() => {
          const at = window.__moldaTest!.point('todo/front')!
          const box = document.querySelector('.scene-canvas')!.getBoundingClientRect()
          return Math.hypot(at.x - box.width / 2, at.y - box.height / 2)
        })
      )
      .toBeLessThan(2)
  } finally {
    await app.close()
  }
})

test('show frames a ref in a 3D view, and Back to my view puts the camera back', async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newReadyItem(page, 'todo')
    await newReadyItem(page, 'ideas')
    await newSession(page)
    // Sent with the button, which counts no more than Enter does.
    await composer(page).fill('tool mcp__molda__show {"view":"todo","ref":"todo/title"}')
    await screen(page).getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Item todo' }).getByRole('tab', { name: '3D', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn).toEqual(['todo'])
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.loading).toBe(false)
    const problem = (await page.evaluate(() => window.__moldaTest!.scene()))!.problem
    needsWebGL(problem)

    // The title is framed: its middle is in the middle of the view.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const at = window.__moldaTest!.point('todo/title')!
          const box = document.querySelector('.scene-canvas')!.getBoundingClientRect()
          return Math.hypot(at.x - box.width / 2, at.y - box.height / 2)
        })
      )
      .toBeLessThan(2)

    await pill(page).getByRole('button', { name: 'Back to my view', exact: true }).click()
    await expect(items(page)).toBeVisible()
  } finally {
    await app.close()
  }
})
