// A toolkit whose first-run step has not been done is not set up yet, which is no failure: the room says so and offers
// the step, the agent is told what to ask the person for, and the project may have it on all the same.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeToolkitList, goToRoom, mcpFor, newSession, openFolder, post, say, screen, status, toolkitList } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const MAIN = `export function activate(host) {
  let made = false
  const check = (id, label, more) => ({ id, label, ok: made, ...(made ? {} : more) })
  host.readiness.register(
    async () => [
      { id: 'tool', label: 'The tool is here', ok: true },
      check('second', 'The second cannot be judged', { waitsFor: 'base', fix: 'Never shown.' }),
      check('base', 'The base', { setup: true, fix: 'It takes a moment.', action: { id: 'make', label: 'Make it now' } }),
      check('extra', 'The extra', { waitsFor: 'second' })
    ],
    { optional: ['extra'] }
  )
  host.readiness.onAction('make', async () => void (made = true))
  host.tools.register({ name: 'go', description: 'Goes', input: {}, run: () => ({ text: 'gone' }) })
}
`

/** A folder of toolkits with one that is not set up. */
function toolkits(): string {
  const folder = tempFolder('toolkits')
  mkdirSync(join(folder, 'sample'))
  const manifest = { id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'Needs a first-run step', items: [], dependsOn: [], main: 'main.mjs' }
  writeFileSync(join(folder, 'sample', 'toolkit.json'), JSON.stringify(manifest))
  writeFileSync(join(folder, 'sample', 'main.mjs'), MAIN)
  return folder
}

const row = (page: Page) => page.locator('.toolkit-row[data-toolkit="sample"]')

/** The last of the stand-in's calls of a tool, once it has ended. */
async function called(page: Page, tool: string) {
  await say(page, `tool mcp__molda__${tool} {}`)
  await expect(status(page)).toHaveText('Idle')
  return screen(page).locator('.chat-tool[data-own]').last()
}

test('a toolkit not set up says so in the room, with its step first and what waits for it muted, until the step is done', async () => {
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits() } })
  try {
    await goToRoom(page, 'Toolkits')
    await expect(row(page).locator('.toolkit-status')).toHaveText('Not set up yet')
    await expect(row(page).locator('.toolkit-ready')).toHaveAttribute('data-tone', 'warn')
    const checks = row(page).locator('.toolkit-checks > li')
    await expect(checks.locator('.toolkit-check-label')).toHaveText(['○ The base', '✓ The tool is here', '· The second cannot be judged', '· The extra'])
    await expect(checks.nth(0)).toContainText('It takes a moment.')
    await expect(checks.nth(2)).toContainText('Waits for The base')
    await expect(checks.nth(3)).toContainText('Waits for The second cannot be judged')
    await expect(row(page)).not.toContainText('Never shown.')
    await expect(row(page)).not.toContainText('How to fix it')
    await expect(checks.getByRole('button')).toHaveText(['Make it now'])

    await row(page).getByRole('button', { name: 'Make it now', exact: true }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Ready')
    await expect(row(page)).not.toContainText('Waits for')
  } finally {
    await app.close()
  }
})

test('the agent is told it is not set up and what the person is to press, and the project may switch it on', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, env: { MOLDA_TOOLKITS: toolkits() } })
  try {
    await openFolder(page, project)
    const section = await toolkitList(page)
    const box = section.getByRole('checkbox', { name: 'Sample' })
    const light = section.getByRole('button', { name: 'Sample, not set up yet', exact: true })
    await expect(light).toBeVisible()
    await box.click()
    await expect(box).not.toBeChecked()
    await box.click()
    await expect(box).toBeChecked()
    await closeToolkitList(page)

    await newSession(page)
    const card = await called(page, 'sample_go')
    await expect(card).toHaveAttribute('data-state', 'error')
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText(
      'Sample is not set up yet: The base. It takes a moment. It is a first-run step that has not been done, with nothing to repair: ask the person to press "Make it now" in MOLDA\'s Toolkits room.'
    )

    const id = await page.evaluate(() => window.__moldaTest!.state().project!.id)
    const { url, token } = await mcpFor(app, id)
    const asked = await post(url, { 'X-Molda-Session': token }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'project', arguments: {} } })
    expect(asked.body).toContain('sample (not set up yet: ask the person to press \\"Make it now\\" in MOLDA\'s Toolkits room)')

    // The light leads to the toolkit in the room, with the project still open and its chat still there.
    await toolkitList(page)
    await light.click()
    // The list is gone, and the room has the page's place and the focus.
    await expect(section).toHaveCount(0)
    await expect(row(page)).toBeFocused()
    await expect(page.getByRole('region', { name: 'Items' })).toHaveCount(0)
    await expect(card).toBeVisible()
    await expect(status(page)).toHaveText('Idle')
    await row(page).getByRole('button', { name: 'Make it now', exact: true }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Ready')
    await page.getByRole('button', { name: 'Back to the project', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Items' })).toBeVisible()
    await expect((await toolkitList(page)).getByRole('img', { name: 'Sample, ready', exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})
