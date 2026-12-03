import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { mcpFor, newSession, post, say, screen, status } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

// The toolkits are those that come with MOLDA: the repository's `toolkits/`, which has to be built (`pnpm build`).

/** Has the stand-in call a tool of MOLDA's in a new session, and gives its card, opened. */
async function called(page: Page, name: string, input: object) {
  await newSession(page)
  await say(page, `tool mcp__molda__${name} ${JSON.stringify(input)}`)
  const card = screen(page).locator('.chat-tool[data-own]')
  await expect(card).toHaveAttribute('data-state', /^(done|error)$/)
  await expect(status(page)).toHaveText('Idle')
  await card.locator('.chat-tool-line').click()
  return card
}

test("the agent calls MOLDA's project tool through the real MCP server, and its card shows the answer", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newSession(page)
    await say(page, 'tool mcp__molda__project {}')
    const card = screen(page).locator('.chat-tool[data-own]')
    await expect(card).toHaveAttribute('data-state', 'done')
    await expect(card.locator('.chat-tool-label')).toContainText('project')
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText(`Project lamp in ${dir}. Toolkits: example (ready).`)
    await expect(status(page)).toHaveText('Idle')
  } finally {
    await app.close()
  }
})

test('the MCP address answers 404 without the session header, and serves with it', async () => {
  const { app, page } = await launch({ project: tempProject() })
  try {
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')).not.toBe('')
    const id = await page.evaluate(() => window.__moldaTest!.state().project!.id)
    const { url, token } = await mcpFor(app, id)
    expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/mcp/${id}$`))
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
    expect((await post(url, {}, list)).status).toBe(404)
    expect((await post(url, { 'X-Molda-Session': 'not-the-token' }, list)).status).toBe(404)
    expect((await post(url, { 'X-Molda-Session': token, origin: 'https://example.com' }, list)).status).toBe(403)
    const listed = await post(url, { 'X-Molda-Session': token }, list)
    expect(listed.status).toBe(200)
    expect(listed.body).toContain('"name":"project"')
  } finally {
    await app.close()
  }
})

test("a toolkit's tool answers the agent", async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    const card = await called(page, 'example_echo', { text: 'hi' })
    await expect(card).toHaveAttribute('data-state', 'done')
    await expect(card).toContainText('You said: hi')
  } finally {
    await app.close()
  }
})

test("a toolkit's engine is started and answers", async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    const card = await called(page, 'example_engine_ping', {})
    await expect(card).toHaveAttribute('data-state', 'done')
    await expect(card).toContainText('The engine answered: pong')
  } finally {
    await app.close()
  }
})

test('a toolkit that is not ready has its tools answered with why', async () => {
  const { app, page } = await launch({ agent: true, project: tempProject(), env: { MOLDA_EXAMPLE_MISSING: '1' } })
  try {
    const card = await called(page, 'example_echo', { text: 'hi' })
    await expect(card).toHaveAttribute('data-state', 'error')
    await expect(card).toContainText('Example is not ready: The thing was not found. Unset MOLDA_EXAMPLE_MISSING, then check again.')
    await expect(card).not.toContainText('You said')
  } finally {
    await app.close()
  }
})

test("the first prompt is given the toolkit's lines, under its name", async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newSession(page)
    await say(page, 'say hello')
    await expect(status(page)).toHaveText('Idle')
    await screen(page).getByRole('button', { name: 'Show text' }).first().click()
    await expect(screen(page).locator('.chat-added-text')).toContainText('Example:\nThe example toolkit is loaded.')
  } finally {
    await app.close()
  }
})

test("the session is given the toolkit's skill and sub-agent, and its prompt names the sub-agent", async () => {
  const profile = tempFolder('profile')
  const { app, page } = await launch({ agent: true, project: tempProject(), profile })
  try {
    await newSession(page)
    // What the agent was started with.
    await say(page, 'argv')
    const argv = screen(page).locator('.chat-text').last()
    const plugin = join(profile, 'agent', 'plugin')
    await expect(argv).toContainText(`"--plugin-dir",${JSON.stringify(plugin)}`)
    await expect(argv).toContainText('Example: Shows what a toolkit can do')
    await expect(argv).toContainText('molda:example:counter: Counts the words of a text and reports the number.')
    for (const file of ['agents/example/counter.md', 'skills/example-example-notes/SKILL.md']) {
      expect(existsSync(join(plugin, file)), file).toBe(true)
    }
  } finally {
    await app.close()
  }
})

// The toolkit's own copy of zod made these schemas, and the app's lists them and holds the arguments to them.
test("a toolkit's tool is listed with its input's schema, and an input that does not fit is refused in words", async () => {
  const { app, page } = await launch({ project: tempProject() })
  try {
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')).not.toBe('')
    const id = await page.evaluate(() => window.__moldaTest!.state().project!.id)
    const { url, token } = await mcpFor(app, id)
    /** The `result` of a request, whether it came as JSON or as an event. */
    const rpc = async (method: string, params: object) => {
      const { body } = await post(url, { 'X-Molda-Session': token }, { jsonrpc: '2.0', id: 1, method, params })
      const data = /^(event|data):/.test(body) ? body.split('\n').filter((l) => l.startsWith('data:')).at(-1)!.slice(5) : body
      return (JSON.parse(data) as { result: Record<string, any> }).result
    }
    const tools = (await rpc('tools/list', {})).tools as Array<{ name: string; inputSchema: object }>
    expect(tools.find((t) => t.name === 'example_echo')?.inputSchema).toMatchObject({
      type: 'object', properties: { text: { type: 'string', maxLength: 2000 } }, required: ['text'], additionalProperties: false
    })
    for (const [args, why] of [
      [{ text: 'x'.repeat(2001) }, /2000/],
      [{ text: 'hi', loud: true }, /loud/]
    ] as const) {
      const answer = await rpc('tools/call', { name: 'example_echo', arguments: args })
      expect(answer.isError).toBe(true)
      expect(answer.content[0].text).toMatch(why)
      expect(answer.content[0].text).not.toContain('You said')
    }
    const taken = await rpc('tools/call', { name: 'example_echo', arguments: { text: 'x'.repeat(2000) } })
    expect(taken.isError).toBeUndefined()
  } finally {
    await app.close()
  }
})
