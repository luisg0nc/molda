import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { goToRoom, mcpFor, newSession, openFolder, post, say, screen, status } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const EXAMPLE = resolve(__dirname, '../../toolkits/example')

const row = (page: Page, id: string) => page.locator(`.toolkit-row[data-toolkit="${id}"]`)
const words = (page: Page, id: string) => row(page, id).locator('.toolkit-status')
const question = (page: Page) => page.getByRole('alertdialog')

const toolkitsRoom = (page: Page) => goToRoom(page, 'Toolkits')

/** Asks to add the toolkit in a folder, with no dialog. What came of it is kept on the page, once it has. */
async function askToAdd(page: Page, folder: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__moldaTest !== undefined)).toBe(true)
  await page.evaluate((dir) => {
    const seen = window as unknown as { moldaAdded?: unknown }
    delete seen.moldaAdded
    void window.__moldaTest!.addToolkit({ folder: dir }).then((result) => (seen.moldaAdded = result))
  }, folder)
}
const added = (page: Page) => page.evaluate(() => (window as unknown as { moldaAdded?: unknown }).moldaAdded)

/**
 * Brings "Add a toolkit" into sight, which a person has to do to press it: the question stands beside that button, and
 * `askToAdd` asks without pressing it.
 */
const toTheButton = (page: Page) => page.getByRole('button', { name: 'Add a toolkit', exact: true }).scrollIntoViewIfNeeded()

/** A toolkit of its own made from the example, as built, with the id `second`. */
function second(): string {
  const folder = join(tempFolder('second'), 'second')
  cpSync(EXAMPLE, folder, { recursive: true, filter: (from) => !from.endsWith('node_modules') })
  const manifest = JSON.parse(readFileSync(join(folder, 'toolkit.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(folder, 'toolkit.json'), JSON.stringify({ ...manifest, id: 'second', name: 'Second' }))
  return folder
}

test('the room lists Example as Ready, with what it brings, and no way to remove it', async () => {
  const { app, page } = await launch()
  try {
    await toolkitsRoom(page)
    await expect(words(page, 'example')).toHaveText('Ready')
    await expect(row(page, 'example')).toContainText('Brings: Note')
    await expect(row(page, 'example')).toContainText('✓ Node is here')
    await expect(row(page, 'example').getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0)
    await row(page, 'example').getByRole('button', { name: 'Check again', exact: true }).click()
    await expect(words(page, 'example')).toHaveText('Ready')
  } finally {
    await app.close()
  }
})

test('with a thing missing, Example needs 1 thing, and the room says how to fix it', async () => {
  const { app, page } = await launch({ env: { MOLDA_EXAMPLE_MISSING: '1' } })
  try {
    await toolkitsRoom(page)
    await expect(words(page, 'example')).toHaveText('Needs 1 thing')
    await expect(row(page, 'example')).toContainText('✗ The thing was not found')
    await expect(row(page, 'example')).toContainText('Unset MOLDA_EXAMPLE_MISSING, then check again.')
  } finally {
    await app.close()
  }
})

test('a toolkit added from a folder is there at once, its tool answers, and removed it is gone', async () => {
  const folder = second()
  const profile = tempFolder('profile')
  const { app, page } = await launch({ agent: true, profile })
  try {
    // Cancel adds nothing.
    await askToAdd(page, folder)
    await expect(question(page).getByRole('heading')).toHaveText(/^Add Second \d+\.\d+\.\d+\?$/)
    await toTheButton(page)
    await expect(question(page)).toContainText('A toolkit runs code on this computer, as an editor extension does. Add one only if you trust who made it.')
    await question(page).getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => added(page)).toBeNull()
    await expect(row(page, 'second')).toHaveCount(0)

    await askToAdd(page, folder)
    await expect(question(page)).toBeVisible()
    await toTheButton(page)
    await question(page).getByRole('button', { name: 'Add', exact: true }).click()
    await expect.poll(() => added(page)).toEqual({ ok: true, id: 'second' })
    await expect(words(page, 'second')).toHaveText('Ready')
    expect(readFileSync(join(profile, 'toolkits', 'second', 'toolkit.json'), 'utf8')).toContain('"second"')

    const project = tempProject()
    await openFolder(page, project)
    await newSession(page)
    await say(page, 'tool mcp__molda__second_echo {"text":"hi"}')
    const card = screen(page).locator('.chat-tool[data-own]')
    await expect(card).toHaveAttribute('data-state', 'done')
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText('You said: hi')
    await expect(status(page)).toHaveText('Idle')

    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await toolkitsRoom(page)
    // Remove asks first, and Cancel keeps it.
    const remove = row(page, 'second').getByRole('button', { name: 'Remove', exact: true })
    await remove.click()
    await expect(question(page).getByRole('heading')).toHaveText(/^Remove Second \d+\.\d+\.\d+\?$/)
    await expect(question(page)).toContainText('deletes its folder')
    await question(page).getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(question(page)).toHaveCount(0)
    await expect(words(page, 'second')).toHaveText('Ready')
    expect(readFileSync(join(profile, 'toolkits', 'second', 'toolkit.json'), 'utf8')).toContain('"second"')

    await remove.click()
    await question(page).getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(row(page, 'second')).toHaveCount(0)
    await expect(row(page, 'example')).toHaveCount(1)
    expect(() => readFileSync(join(profile, 'toolkits', 'second', 'toolkit.json'))).toThrow()

    await openFolder(page, project)
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.state().project?.dir)).toBe(project)
    const id = await page.evaluate(() => window.__moldaTest!.state().project!.id)
    const { url, token } = await mcpFor(app, id)
    const listed = await post(url, { 'X-Molda-Session': token }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    expect(listed.status).toBe(200)
    expect(listed.body).toContain('"name":"example_echo"')
    expect(listed.body).not.toContain('second_')
  } finally {
    await app.close()
  }
})

/** A copy of the example, as built, of this version, among the added toolkits of a run's profile. */
function addedExample(profile: string, folder: string, version: string): string {
  const to = join(profile, 'toolkits', folder)
  cpSync(EXAMPLE, to, { recursive: true, filter: (from) => !from.endsWith('node_modules') })
  const manifest = JSON.parse(readFileSync(join(to, 'toolkit.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(to, 'toolkit.json'), JSON.stringify({ ...manifest, version }))
  return to
}

test('a higher added version runs; an added copy that is not in use goes after a yes, and with none left the built-in one is back', async () => {
  const profile = tempFolder('profile')
  const old = addedExample(profile, 'example-old', '0.0.1')
  const newer = addedExample(profile, 'example', '9.0.0')
  const { app, page } = await launch({ profile })
  try {
    await toolkitsRoom(page)
    await expect(words(page, 'example')).toHaveText('Ready')
    await expect(row(page, 'example')).toContainText('In use: 9.0.0, added')
    await expect(row(page, 'example')).toContainText('Also here: 0.0.1, added')
    await expect(row(page, 'example')).toContainText('0.0.1 was added; 9.0.0, added, is in use')
    await expect(row(page, 'example')).toContainText('came with MOLDA; 9.0.0, added, is in use')
    // The one that came with MOLDA has none, so there is one for the added copy alone.
    const others = row(page, 'example').getByRole('button', { name: /which is not in use$/ })
    await expect(others).toHaveCount(1)

    await others.click()
    await expect(question(page).getByRole('heading')).toHaveText('Remove Example 0.0.1?')
    await question(page).getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(question(page)).toHaveCount(0)
    expect(readFileSync(join(old, 'toolkit.json'), 'utf8')).toContain('0.0.1')

    await others.click()
    await question(page).getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(row(page, 'example')).not.toContainText('0.0.1')
    expect(() => readFileSync(join(old, 'toolkit.json'))).toThrow()
    await expect(row(page, 'example')).toContainText('In use: 9.0.0, added')

    // The row's own Remove, of the added one in use: the built-in one starts in its place, with no restart.
    await row(page, 'example').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(question(page).getByRole('heading')).toHaveText('Remove Example 9.0.0?')
    await question(page).getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(row(page, 'example')).not.toContainText('Also here')
    await expect(words(page, 'example')).toHaveText('Ready')
    await expect(row(page, 'example').getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0)
    expect(() => readFileSync(join(newer, 'toolkit.json'))).toThrow()
  } finally {
    await app.close()
  }
})

test('a folder with a bad manifest is refused in its words, and nothing is added', async () => {
  const folder = join(tempFolder('bad'), 'bad')
  mkdirSync(folder)
  writeFileSync(join(folder, 'toolkit.json'), JSON.stringify({ id: 'bad', name: 'Bad', version: 'one', sdk: '^1.0.0', description: 'Not whole', items: [], dependsOn: [] }))
  const { app, page } = await launch()
  try {
    await toolkitsRoom(page)
    await expect(row(page, 'example')).toHaveCount(1)
    const rows = await page.locator('.toolkit-row').count()
    await askToAdd(page, folder)
    await expect(page.getByRole('alert')).toContainText('version must be a semver version, such as 1.0.0')
    await expect(question(page)).toHaveCount(0)
    await expect(page.locator('.toolkit-row')).toHaveCount(rows)
  } finally {
    await app.close()
  }
})
