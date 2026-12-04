// A project's toolkits are switched on and off in the list that the button at the head of the chat opens, and a session
// is given those that are on when it starts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeToolkitList, composer, mcpFor, newSession, openFolder, post, say, screen, status, toolkitList, toolkitsButton } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const section = (page: Page) => page.getByRole('region', { name: 'Toolkits' })
const box = (page: Page, name: string) => section(page).getByRole('checkbox', { name })
const offer = (page: Page) => section(page).getByRole('button', { name: 'Restart the chat to use it' })
const newChat = (page: Page) => section(page).getByRole('button', { name: 'New chat', exact: true })
const KEPT = 'Claude keeps its tools until this chat ends'
const NEXT = 'Claude gets it in the next chat'
const onDisk = (project: string) => (JSON.parse(readFileSync(join(project, 'molda.json'), 'utf8')) as { toolkits: string[] }).toolkits

/** What the stand-in says it has of MOLDA's tools, asked now, with the list put away. */
async function toolsOf(page: Page): Promise<string> {
  await closeToolkitList(page)
  const lines = screen(page).locator('.chat-text', { hasText: 'tools: ' })
  const before = await lines.count()
  await say(page, 'tools')
  await expect(lines).toHaveCount(before + 1)
  await expect(status(page)).toHaveText('Idle')
  // The text of the node, not the drawn text: a group of the chat that Chromium has not drawn yet
  // (`content-visibility: auto`) has an empty `innerText`.
  return (await lines.last().textContent()) ?? ''
}

test('a toolkit switched off is not given to the next session, and the one that runs keeps it, which the list says', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await toolkitList(page)
    await expect(box(page, 'Example')).toBeChecked()
    // One green light, which says it in words and is nothing to press.
    await expect(section(page).getByRole('img', { name: 'Example, ready', exact: true })).toBeVisible()
    await expect(section(page).getByRole('button', { name: /^Example, / })).toHaveCount(0)
    await closeToolkitList(page)
    await newSession(page)
    await toolkitList(page)
    await expect(offer(page)).toHaveCount(0)
    await expect(newChat(page)).toHaveCount(0)
    expect(await toolsOf(page)).toContain('mcp__molda__example_echo')

    await toolkitList(page)
    await box(page, 'Example').click()
    await expect(box(page, 'Example')).not.toBeChecked()
    await expect(offer(page)).toBeVisible()
    await expect(section(page).getByText(KEPT)).toBeVisible()
    await expect(newChat(page)).toBeVisible()
    await expect(toolkitsButton(page)).toHaveAccessibleName('Toolkits: none switched on')
    expect(onDisk(project)).toEqual([])
    // The session that runs keeps what it was started with: its tools are listed, and a call to one runs.
    expect(await toolsOf(page)).toContain('mcp__molda__example_echo')
    await say(page, 'tool mcp__molda__example_echo {"text":"hi"}')
    await expect(screen(page).locator('.chat-tool[data-own]').last()).toHaveAttribute('data-state', 'done')
    await expect(status(page)).toHaveText('Idle')

    // Switched on again it is as the chat has it, and neither line shows.
    await toolkitList(page)
    await box(page, 'Example').click()
    await expect(section(page).getByText(KEPT)).toHaveCount(0)
    await expect(newChat(page)).toHaveCount(0)
    await box(page, 'Example').click()

    // A new chat is another conversation, which is given what is on now.
    await newChat(page).click()
    await expect(section(page).getByText(KEPT)).toHaveCount(0)
    await expect(newChat(page)).toHaveCount(0)
    await expect(offer(page)).toHaveCount(0)
    await expect(status(page)).toHaveText('Idle')
    await expect(screen(page).locator('.chat-turn')).toHaveCount(0)
    const tools = await toolsOf(page)
    expect(tools).toContain('mcp__molda__project')
    expect(tools).not.toContain('mcp__molda__example_')

    // A call to one of its tools, and nothing of it added to a prompt.
    await say(page, 'tool mcp__molda__example_echo {"text":"hi"}')
    const last = screen(page).locator('.chat-tool[data-own]').last()
    await expect(last).toHaveAttribute('data-state', 'error')
    await last.locator('.chat-tool-line').click()
    await expect(last).toContainText('Example is switched off in this project.')
    await expect(status(page)).toHaveText('Idle')
    await say(page, 'argv')
    await expect(screen(page).locator('.chat-text').last()).toContainText('Every loaded toolkit is switched off in this project.')

    // Switched on in a chat that began without it: the next one gets it, and so does the restart.
    await toolkitList(page)
    await box(page, 'Example').click()
    await expect(section(page).getByText(NEXT)).toBeVisible()
    await expect(newChat(page)).toBeVisible()
    await offer(page).click()
    await expect(section(page).getByText(NEXT)).toHaveCount(0)
    await expect(offer(page)).toHaveCount(0)
    await expect(status(page)).toHaveText('Idle')
    expect(await toolsOf(page)).toContain('mcp__molda__example_echo')

    // It is the file's: left and opened again, the project has it on.
    await page.evaluate(() => window.molda.projects.close())
    await openFolder(page, project)
    await toolkitList(page)
    await expect(box(page, 'Example')).toBeChecked()
  } finally {
    await app.close()
  }
})

test('the button opens the list on a press, not under the pointer, and Escape and a press outside put it away', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const button = toolkitsButton(page)
    await expect(button).toHaveAccessibleName('Toolkits: 1 switched on, ready')
    await expect(button).toHaveAttribute('title', 'Toolkits: 1 switched on, ready')
    await button.hover()
    await expect(section(page)).toHaveCount(0)

    await button.click()
    await expect(section(page)).toBeVisible()
    await expect(box(page, 'Example')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(section(page)).toHaveCount(0)
    await expect(button).toBeFocused()

    // With the focus gone from the switch as it was set, too.
    await button.click()
    await box(page, 'Example').click()
    await expect(box(page, 'Example')).not.toBeChecked()
    await expect(box(page, 'Example')).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(section(page)).toHaveCount(0)

    await button.click()
    await expect(section(page)).toBeVisible()
    await page.getByRole('region', { name: 'Items' }).click({ position: { x: 5, y: 5 } })
    await expect(section(page)).toHaveCount(0)

    await newSession(page)
    await button.click()
    await composer(page).click()
    await expect(section(page)).toHaveCount(0)
    await expect(composer(page)).toBeFocused()

    // The link at its foot leads to the room, in the page's place, with the chat still there.
    await button.click()
    await section(page).getByRole('link', { name: 'Toolkits room', exact: true }).click()
    await expect(section(page)).toHaveCount(0)
    await expect(page.locator('.toolkit-row[data-toolkit="example"]')).toBeVisible()
    await expect(composer(page)).toBeVisible()
    await page.getByRole('button', { name: 'Back to the project', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Items' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('with no session a change offers nothing, and holds for what asks about the project at once', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await toolkitList(page)
    await box(page, 'Example').click()
    await expect(box(page, 'Example')).not.toBeChecked()
    await expect(offer(page)).toHaveCount(0)
    await expect(newChat(page)).toHaveCount(0)
    const id = await page.evaluate(async () => (await window.molda.projects.current())!.id)
    const { url, token } = await mcpFor(app, id)
    const listed = await post(url, { 'x-molda-session': token }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    expect(listed.body).toContain('"project"')
    expect(listed.body).not.toContain('example_echo')
  } finally {
    await app.close()
  }
})
