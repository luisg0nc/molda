// A project's items end to end, with the example toolkit that comes with MOLDA (`pnpm build` first) and the stand-in
// agent: never the real claude.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { closeToolkitList, newItem, newItemForm, newSession, say, screen, status, toolkitList, tree, turn } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const items = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const row = (page: Page, id: string): Locator => items(page).locator(`[data-item="${id}"]`)
const listed = (dir: string): string[] =>
  existsSync(join(dir, 'molda.json')) ? (JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: Array<{ id: string }> }).items.map((i) => i.id) : []

/** The last card of a tool of MOLDA's, once it has ended, opened. */
async function ended(page: Page, state: 'done' | 'error'): Promise<Locator> {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', state)
  await expect(status(page)).toHaveText('Idle')
  await card.locator('.chat-tool-line').click()
  return card
}

test('the window makes an item, and the agent describes a ref of it and is told of it', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await expect(items(page)).toContainText('No items yet.')
    await newItem(page, 'todo')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'ready')
    await expect(row(page, 'todo')).toContainText('Note')
    expect(readFileSync(join(dir, 'todo', 'note.md'), 'utf8')).toBe('# todo\n')
    expect(listed(dir)).toEqual(['todo'])
    // The form goes once its item is made, and opens again with no id.
    await expect(page.getByRole('dialog', { name: 'New item' })).toHaveCount(0)
    await expect((await newItemForm(page)).getByRole('textbox', { name: 'Id of the new item' })).toHaveValue('')

    // A taken id and a kept one are refused in words as they are typed, and nothing can be pressed.
    const form = await newItemForm(page)
    for (const [id, words] of [['todo', 'The id "todo" is taken.'], ['map', '"map" is a name MOLDA keeps, so no item or link can have it.']] as const) {
      await form.getByRole('textbox', { name: 'Id of the new item' }).fill(id)
      await expect(form.getByRole('alert')).toHaveText(words)
      await expect(form.getByRole('button', { name: 'Make item', exact: true })).toBeDisabled()
    }
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'New item' })).toHaveCount(0)

    await newSession(page)
    await say(page, 'tool mcp__molda__describe {"ref":"todo/title"}')
    await expect(await ended(page, 'done')).toContainText('Title of todo')
    await say(page, 'tool mcp__molda__project {}')
    await expect(screen(page).locator('.chat-tool[data-own]')).toHaveCount(2)
    await expect(await ended(page, 'done')).toContainText('- todo: Note of example, ready.')

    // A folder deleted by hand: the item stays listed, and says so the next time the list is read.
    rmSync(join(dir, 'todo'), { recursive: true })
    await say(page, 'tool mcp__molda__item_place {"item":"todo","position":[60,0,0]}')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'folder-missing')
    await expect(row(page, 'todo')).toContainText('The folder todo is not there.')
  } finally {
    await app.close()
  }
})

/** The project as it is on disk, but for what the host keeps in `.molda/` (the chat's log among it). */
const kept = (dir: string) => ({
  files: tree(dir).filter((path) => path !== '.molda' && !path.startsWith('.molda/')),
  list: readFileSync(join(dir, 'molda.json'), 'utf8')
})

const itemNew = (id: string): string => `tool mcp__molda__item_new {"toolkit":"example","kind":"note","id":"${id}"}`

/** Chooses the session's mode, as the person does in the model's menu. */
async function chooseMode(page: Page, label: 'Ask before edits' | 'Accept edits' | 'Plan first'): Promise<void> {
  await page.locator('.session-model').click()
  await page.getByRole('combobox', { name: 'Edits' }).selectOption({ label })
  await expect(screen(page).locator('.chat-note').last()).toContainText('Edits:')
}

test('item_new asks the person first: refused it makes nothing, allowed it makes the item', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    // One item already, so that there is a molda.json to be left as it was.
    await newItem(page, 'todo')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'ready')
    await newSession(page)
    const before = kept(dir)
    const ask = itemNew('ideas')
    await say(page, ask)
    await screen(page).getByRole('button', { name: 'Deny', exact: true }).click()
    await expect(status(page)).toHaveText('Idle')
    expect(kept(dir)).toEqual(before)
    const card = screen(page).locator('.chat-tool[data-own]').last()
    await expect(card).toHaveAttribute('data-state', 'denied')
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText('no item was made, and nothing in the project changed')

    await say(page, ask)
    const allow = screen(page).getByRole('button', { name: 'Allow', exact: true })
    await expect(allow).toBeVisible()
    // Nothing is made while the question waits.
    expect(existsSync(join(dir, 'ideas'))).toBe(false)
    await allow.click()
    await expect(row(page, 'ideas')).toHaveAttribute('data-state', 'ready')
    await expect(status(page)).toHaveText('Idle')
    expect(listed(dir)).toEqual(['todo', 'ideas'])
  } finally {
    await app.close()
  }
})

test('item_new follows the mode of the session: no card in Accept edits, nothing made in Plan first', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newItem(page, 'todo')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'ready')
    await newSession(page)
    // The menu shows the mode once the CLI has said it, in a turn's `init`.
    await turn(page, 'say hello')

    await chooseMode(page, 'Plan first')
    const before = kept(dir)
    await turn(page, itemNew('planned'))
    expect(kept(dir)).toEqual(before)
    await expect(await ended(page, 'error')).toContainText('No item was made: this chat is in the mode Plan first')

    await chooseMode(page, 'Accept edits')
    await turn(page, itemNew('ideas'))
    await expect(row(page, 'ideas')).toHaveAttribute('data-state', 'ready')
    await expect(await ended(page, 'done')).toContainText('Made ideas')
    // Neither turn asked: there is no card of a request in the chat.
    await expect(screen(page).getByRole('button', { name: /^(Allow|Deny)$/ })).toHaveCount(0)
    await expect(screen(page).getByText(/Claude Code ask(s|ed) to use/)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("an item of a toolkit switched off says so, while the running session keeps what it was given", async () => {
  const dir = tempProject()
  // The example alone: with it switched off, no toolkit is left to make an item.
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newItem(page, 'todo')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'ready')
    await newSession(page)

    await (await toolkitList(page)).getByRole('checkbox', { name: 'Example' }).click()
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'toolkit-off')
    await expect(row(page, 'todo')).toContainText('Example is switched off in this project.')
    await expect(items(page).getByRole('button', { name: 'New item', exact: true })).toHaveCount(0)
    await closeToolkitList(page)

    await say(page, 'tool mcp__molda__project {}')
    await expect(await ended(page, 'done')).toContainText('- todo: Note of example, ready.')
  } finally {
    await app.close()
  }
})

test("a prompt names a selected ref with the label its toolkit gives it", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newItem(page, 'todo')
    await expect(row(page, 'todo')).toHaveAttribute('data-state', 'ready')
    await newSession(page)
    await say(page, 'tool mcp__molda__select {"refs":["todo/title"]}')
    // The card first: the status may still read Idle when the prompt has only just been sent.
    await ended(page, 'done')

    await say(page, 'say again')
    // The first prompt had the toolkit's lines alone; this one has the selection before them.
    await expect(screen(page).getByRole('button', { name: 'Show text' })).toHaveCount(2)
    await expect(status(page)).toHaveText('Idle')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText('Selected (agent): todo/title (Title of todo)')
  } finally {
    await app.close()
  }
})
