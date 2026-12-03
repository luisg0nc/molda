// Removing an item, in the real window and by the agent's tool, with the example toolkit (`pnpm build` first) and the
// stand-in agent: never the real claude. The window is never shown, and no screenshot is taken. Nothing on disk goes:
// only `molda.json` and the brief change.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, say, screen, status, turn } from './helpers'
import { launch, tempProject } from './launch'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

/** A project with three notes, `a`, `b` and `c`, and a link `a-b` between the first two. */
function projectOfThreeNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b', 'c']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ['a', 'b', 'c'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links: [{ id: 'a-b', a: 'a', b: 'b', says: 'sits in' }] }))
  return dir
}

const filed = (dir: string): { items: string[]; links: string[] } => {
  const file = JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: Array<{ id: string }>; links: Array<{ id: string }> }
  return { items: file.items.map((one) => one.id), links: file.links.map((one) => one.id) }
}
const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
/** The scopes of the entries the brief holds, as `item a` or `link a-b`. */
const scopes = async (page: Page): Promise<string[]> =>
  (await page.evaluate((id) => window.molda.brief.list(id), await projectId(page))).map((entry) => (entry.scope.on === 'item' ? `item ${entry.scope.item}` : entry.scope.on === 'link' ? `link ${entry.scope.link}` : 'project'))

const itemPage = (page: Page, id: string): Locator => page.getByRole('region', { name: `Item ${id}` })
const open = (page: Page, id: string): Promise<void> => page.getByRole('region', { name: 'Items' }).getByRole('button', { name: id, exact: true }).click()

/** The last card of a tool of MOLDA's, once it has ended, opened. */
async function ended(page: Page, state: 'done' | 'error' | 'denied'): Promise<Locator> {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', state)
  await expect(status(page)).toHaveText('Idle')
  await card.locator('.chat-tool-line').click()
  return card
}

const remove = (item: string): string => `tool mcp__molda__item_remove {"item":"${item}"}`

test('the window removes an item after a yes that says what stays and what goes, and keeps its folder', async () => {
  const dir = projectOfThreeNotes()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    const id = await projectId(page)
    await page.evaluate((at) => window.molda.brief.add(at, { kind: 'words', scope: { on: 'item', item: 'a' }, text: 'About a' }), id)
    await page.evaluate((at) => window.molda.brief.add(at, { kind: 'decision', scope: { on: 'link', link: 'a-b' }, text: 'Snug' }), id)
    await page.evaluate((at) => window.molda.brief.add(at, { kind: 'words', scope: { on: 'item', item: 'c' }, text: 'About c' }), id)
    await open(page, 'a')
    await itemPage(page, 'a').getByRole('button', { name: 'Remove item' }).click()

    const question = page.getByRole('alertdialog')
    await expect(question.getByRole('heading')).toHaveText('Remove the item a?')
    await expect(question).toContainText('Its folder and files stay as they are.')
    await expect(question).toContainText('It is taken out of molda.json. Its 1 link goes with it. Its 2 entries go with it.')

    // "Keep it" changes nothing.
    await question.getByRole('button', { name: 'Keep it' }).click()
    await expect(question).toHaveCount(0)
    expect(filed(dir)).toEqual({ items: ['a', 'b', 'c'], links: ['a-b'] })
    expect(await scopes(page)).toHaveLength(3)

    await itemPage(page, 'a').getByRole('button', { name: 'Remove item' }).click()
    await question.getByRole('button', { name: 'Remove', exact: true }).click()
    // Back at the Map, where the item is no more.
    await expect(itemPage(page, 'a')).toHaveCount(0)
    expect(filed(dir)).toEqual({ items: ['b', 'c'], links: [] })
    expect(await scopes(page)).toEqual(['item c'])
    // The folder and its files are untouched.
    expect(readFileSync(join(dir, 'a', 'note.md'), 'utf8')).toBe('# a\nmilk\n')
    await expect(page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'a', exact: true })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('item_remove asks the person first, is refused while they have an entry on the item, and follows the mode', async () => {
  const dir = projectOfThreeNotes()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await page.evaluate(async () => window.molda.brief.add(window.__moldaTest!.state().project!.id, { kind: 'words', scope: { on: 'item', item: 'b' }, text: 'About b' }))
    await newSession(page)

    // Denied: nothing changes, and Claude is told so.
    await say(page, remove('c'))
    await screen(page).getByRole('button', { name: 'Deny', exact: true }).click()
    await expect(status(page)).toHaveText('Idle')
    await expect(await ended(page, 'denied')).toContainText('the item was not removed, and nothing in the project changed')
    expect(filed(dir)).toEqual({ items: ['a', 'b', 'c'], links: ['a-b'] })

    // Allowed, but the person has an entry on it: refused in words, nothing changes.
    await say(page, remove('b'))
    await expect(screen(page).getByRole('button', { name: 'Allow', exact: true })).toBeVisible()
    expect(filed(dir).items).toEqual(['a', 'b', 'c'])
    await screen(page).getByRole('button', { name: 'Allow', exact: true }).click()
    await expect(await ended(page, 'error')).toContainText("The item b has 1 entry of the person's: ask them before it goes.")
    expect(filed(dir)).toEqual({ items: ['a', 'b', 'c'], links: ['a-b'] })

    // Allowed, with nothing of the person's on it: it goes, and its folder stays.
    await say(page, remove('c'))
    await screen(page).getByRole('button', { name: 'Allow', exact: true }).click()
    await expect(await ended(page, 'done')).toContainText('Removed c from molda.json')
    expect(filed(dir)).toEqual({ items: ['a', 'b'], links: ['a-b'] })
    expect(existsSync(join(dir, 'c', 'note.md'))).toBe(true)

    // Plan first changes nothing, whoever lets the call through.
    await page.locator('.session-model').click()
    await page.getByRole('combobox', { name: 'Edits' }).selectOption({ label: 'Plan first' })
    await expect(screen(page).locator('.chat-note').last()).toContainText('Edits:')
    await turn(page, remove('a'))
    await expect(await ended(page, 'error')).toContainText('No item was removed: this chat is in the mode Plan first')
    expect(filed(dir).items).toEqual(['a', 'b'])
    await expect(screen(page).getByRole('button', { name: /^(Allow|Deny)$/ })).toHaveCount(0)
  } finally {
    await app.close()
  }
})
