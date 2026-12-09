// A long build, with the fixture toolkit whose slow item says what it is doing and ends only when it is cancelled
// (`pnpm build` first) and the stand-in agent: never the real claude.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type ElectronApplication, expect, test } from '@playwright/test'
import { holds, newSession, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/reader')

/** A project with one slow item, `solve`, of the fixture toolkit, which is the one toolkit there is. */
function slowProject(): { dir: string; toolkits: string } {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'reader'), { recursive: true })
  const dir = tempProject()
  mkdirSync(join(dir, 'solve'))
  writeFileSync(join(dir, 'solve', 'slow.txt'), 'first')
  const item = { id: 'solve', toolkit: 'reader', kind: 'slow', folder: 'solve' }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['reader'], items: [item], links: [] }))
  return { dir, toolkits }
}

/** The records of `solve`'s builds on disk; none while there is no file. */
function records(dir: string): string {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'solve.jsonl'), 'utf8')
  } catch {
    return ''
  }
}

test('a long build shows its progress with Cancel, holds no turn past the wait, and Cancel leaves no record', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: toolkits, MOLDA_DEBUG: '1' } })
  const held = holds(app)
  try {
    const status = page.locator('[data-region="status"]')
    await expect(status).toContainText('Building solve #1')
    await expect(status).toContainText('solving (50%)')
    await newSession(page)

    // The turn saves a source, so it started the build that runs on, and ends all the same.
    const asked = Date.now()
    await turn(page, 'write solve/slow.txt second', 45_000)
    expect(Date.now() - asked).toBeGreaterThanOrEqual(15_000)
    expect(held()).toEqual([])
    await expect(status).toContainText('solving (50%)')

    await turn(page, 'tool mcp__molda__builds {"item":"solve"}')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    const added = screen(page).locator('.chat-added-text').last()
    await expect(added).toContainText('Building: solve #1')
    await expect(added).toContainText('solving (50%). It is a long build: call mcp__molda__build_wait again')

    await status.getByRole('button', { name: 'Cancel the build of solve' }).click()
    await expect(status).not.toContainText('solving')
    await expect(status.getByRole('button', { name: 'Cancel the build of solve' })).toHaveCount(0)
    expect(records(dir)).toBe('')
  } finally {
    await app.close()
  }
})

/** What main's test hook answers the question before a long build is lost: yes, no, or `window` to ask the window. */
const answerLeaving = (app: ElectronApplication, answer: boolean | 'window'): Promise<void> =>
  app.evaluate((_electron, given) => void ((globalThis as unknown as { __moldaMain: { leaving: { answer: unknown } } }).__moldaMain.leaving.answer = given), answer)
/** The labels of the questions asked so far. */
const leavingAsked = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { __moldaMain: { leaving: { asked: Array<{ label: string }> } } }).__moldaMain.leaving.asked.map(({ label }) => label))

test('a quit or a close that would lose a long build asks first: a no keeps it building, a yes goes on', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  const status = page.locator('[data-region="status"]')
  const closeProject = page.getByRole('button', { name: 'Close project' })
  const QUIT = 'solve is still building (solving, 50%). Quit and lose it?'
  const CLOSE = 'solve is still building (solving, 50%). Close and lose it?'
  await expect(status).toContainText('solving (50%)')

  // The test hook says no: the project stays open, and MOLDA with it, and the build runs on.
  await answerLeaving(app, false)
  await closeProject.click()
  await expect.poll(() => leavingAsked(app)).toEqual([CLOSE])
  await expect(closeProject).toBeVisible()
  await app.evaluate(({ app: electronApp }) => electronApp.quit())
  await expect.poll(() => leavingAsked(app)).toEqual([CLOSE, QUIT])
  await expect(status).toContainText('Building solve #1')
  await expect(status).toContainText('solving (50%)')

  // Asked in the window: "Keep building" keeps MOLDA open.
  await answerLeaving(app, 'window')
  if (process.platform === 'darwin') await app.evaluate(({ app: electronApp }) => electronApp.quit())
  else await page.locator('.window-control[aria-label="Close"]').click()
  const question = page.getByRole('alertdialog', { name: QUIT })
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Keep building' }).click()
  await expect(question).toHaveCount(0)
  await expect(status).toContainText('solving (50%)')

  // "Close" closes the project, and the build is lost with no record.
  await closeProject.click()
  const closing = page.getByRole('alertdialog', { name: CLOSE })
  await closing.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('main', { name: 'Projects' })).toBeVisible()
  expect(records(dir)).toBe('')

  // With no long build running, a quit asks nothing, though the hook would say no.
  await answerLeaving(app, false)
  const asked = (await leavingAsked(app)).length
  expect(asked).toBe(4)
  await app.close()
})
