// A long build, with the fixture toolkit whose slow item says what it is doing, builds one at a time and ends when it is
// cancelled, or well once a file `finish` is in its folder (`pnpm build` first), and the stand-in agent: never the real
// claude.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { holds, newSession, openFolder, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/reader')

/**
 * A project called `name` with one slow item, `item`, of the fixture toolkit, which is the one toolkit there is: in the
 * toolkits folder given, or a new one.
 */
function slowProject(name = 'lamp', item = 'solve', toolkits?: string): { dir: string; toolkits: string } {
  if (!toolkits) {
    toolkits = tempFolder('toolkits')
    cpSync(FIXTURE, join(toolkits, 'reader'), { recursive: true })
  }
  const dir = tempProject()
  mkdirSync(join(dir, item))
  writeFileSync(join(dir, item, 'slow.txt'), 'first')
  const entry = { id: item, toolkit: 'reader', kind: 'slow', folder: item }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name, toolkits: ['reader'], items: [entry], links: [] }))
  return { dir, toolkits }
}

/** The records of the item's builds on disk; none while there is no file. */
function records(dir: string, item = 'solve'): string {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8')
  } catch {
    return ''
  }
}

/** The lines of those records. */
const lines = (dir: string, item = 'solve'): Array<{ number: number; status: string; verdict: string }> =>
  records(dir, item).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))

/** The project's card in the Projects room. */
const card = (page: Page, name: string) => page.getByRole('main', { name: 'Projects' }).locator('.project-row', { hasText: name })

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
/**
 * The person's quit: Cmd+Q's on a Mac, the window's close on Linux, where what comes to `before-quit` alone is a signal or
 * MOLDA's own quit, which asks nothing.
 */
const quitAsAPerson = (app: ElectronApplication): Promise<void> =>
  process.platform === 'darwin'
    ? app.evaluate(({ app: electronApp }) => electronApp.quit())
    : app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())

/** Whether MOLDA's process has ended within `ms`. */
function endsWithin(app: ElectronApplication, ms: number): Promise<boolean> {
  const child = app.process()
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
}

const leavingAsked = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { __moldaMain: { leaving: { asked: Array<{ label: string }> } } }).__moldaMain.leaving.asked.map(({ label }) => label))

test('a quit that would lose a long build asks first, of the open project or of one that goes on after a close', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  const status = page.locator('[data-region="status"]')
  const QUIT = 'solve is still building (solving, 50%). Quit and lose it?'
  await expect(status).toContainText('solving (50%)')

  // The test hook says no: MOLDA stays open, and the build runs on.
  await answerLeaving(app, false)
  await quitAsAPerson(app)
  await expect.poll(() => leavingAsked(app)).toEqual([QUIT])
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

  // A close asks nothing, though the hook would say no: the build goes on, and a quit asks of it in the same words.
  await answerLeaving(app, false)
  await page.getByRole('button', { name: 'Close project' }).click()
  await expect(page.getByRole('main', { name: 'Projects' })).toBeVisible()
  expect(await leavingAsked(app)).toEqual([QUIT, QUIT])
  await quitAsAPerson(app)
  await expect.poll(() => leavingAsked(app)).toEqual([QUIT, QUIT, QUIT])
  await expect(card(page, 'lamp').locator('.project-away')).toHaveText('solve #1 is still building: solving (50%)')

  // A yes quits, and the build is lost with no record.
  await answerLeaving(app, true)
  await quitAsAPerson(app)
  expect(await endsWithin(app, 15_000)).toBe(true)
  expect(records(dir)).toBe('')
})

test('a close leaves the long build going: its card shows it with Cancel, and opened again it is the same build', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    const status = page.locator('[data-region="status"]')
    await expect(status).toContainText('solving (50%)')
    await page.getByRole('button', { name: 'Close project' }).click()
    const lamp = card(page, 'lamp')
    await expect(lamp.locator('.project-away')).toHaveText('solve #1 is still building: solving (50%)')
    await expect(lamp.getByRole('button', { name: 'Cancel the build of solve' })).toBeVisible()
    expect(await leavingAsked(app)).toEqual([])
    expect(records(dir)).toBe('')

    // Opened again: the build that runs is found, with its progress and Cancel, and is not started a second time.
    await lamp.locator('.project-open').click()
    await expect(status).toContainText('Building solve #1')
    await expect(status).toContainText('solving (50%)')
    await expect(status.getByRole('button', { name: 'Cancel the build of solve' })).toBeVisible()
    writeFileSync(join(dir, 'solve', 'finish'), '')
    await expect(status).not.toContainText('solving')
    await expect.poll(() => lines(dir)).toEqual([expect.objectContaining({ number: 1, status: 'ok', verdict: 'Solved.' })])
  } finally {
    await app.close()
  }
})

test('a long build that ends while its project is closed writes its record, and says so in a notice and on the card', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
    await page.getByRole('button', { name: 'Close project' }).click()
    const lamp = card(page, 'lamp')
    await expect(lamp.locator('.project-away')).toHaveText('solve #1 is still building: solving (50%)')
    writeFileSync(join(dir, 'solve', 'finish'), '')
    await expect(lamp.locator('.project-away')).toHaveText('solve #1 built: Solved.')
    await expect(lamp.getByRole('button', { name: 'Cancel the build of solve' })).toHaveCount(0)
    await expect(page.locator('.notice-text', { hasText: 'solve in lamp has built #1: Solved.' })).toBeVisible()
    await expect.poll(() => lines(dir)).toEqual([expect.objectContaining({ number: 1, status: 'ok', verdict: 'Solved.' })])

    // Opened, the mark has been seen: it is gone, and nothing is built again.
    await lamp.locator('.project-open').click()
    await expect(page.getByRole('button', { name: 'Close project' })).toBeVisible()
    await page.getByRole('button', { name: 'Close project' }).click()
    await expect(lamp).toBeVisible()
    await expect(lamp.locator('.project-away')).toHaveCount(0)
    expect(lines(dir)).toHaveLength(1)
  } finally {
    await app.close()
  }
})

test('a long build that asks for another item, where it stands and the folder of its build after the close is answered, and ends well', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  mkdirSync(join(dir, 'part'))
  writeFileSync(join(dir, 'part', 'reads.txt'), '')
  writeFileSync(join(dir, 'solve', 'asks.txt'), 'part')
  const items = [
    { id: 'solve', toolkit: 'reader', kind: 'slow', folder: 'solve' },
    { id: 'part', toolkit: 'reader', kind: 'note', folder: 'part', frame: { position: [10, 20, 30], rotation: [0, 0, 0] } }
  ]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['reader'], items, links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
    await expect.poll(() => lines(dir, 'part')).toEqual([expect.objectContaining({ number: 1, status: 'ok' })])
    await page.getByRole('button', { name: 'Close project' }).click()
    const lamp = card(page, 'lamp')
    await expect(lamp.locator('.project-away')).toHaveText('solve #1 is still building: solving (50%)')
    writeFileSync(join(dir, 'solve', 'finish'), '')
    // Its place is the one molda.json gives, read while the project was open: none would be read after the close.
    await expect(lamp.locator('.project-away')).toHaveText('solve #1 built: Solved with part #1 at 10, 20, 30.')
    await expect.poll(() => lines(dir)).toEqual([expect.objectContaining({ number: 1, status: 'ok', verdict: 'Solved with part #1 at 10, 20, 30.' })])
  } finally {
    await app.close()
  }
})

test("Cancel on the card stops the build that goes on, with no record", async () => {
  test.setTimeout(60_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
    await page.getByRole('button', { name: 'Close project' }).click()
    const lamp = card(page, 'lamp')
    await lamp.getByRole('button', { name: 'Cancel the build of solve' }).click()
    await expect(lamp.locator('.project-away')).toHaveCount(0)
    expect(records(dir)).toBe('')
  } finally {
    await app.close()
  }
})

test('a build of the same kind in the next project waits behind the one that goes on, and says for what and where', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const desk = slowProject('desk', 'wing', toolkits)
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    const status = page.locator('[data-region="status"]')
    await expect(status).toContainText('solving (50%)')
    await page.getByRole('button', { name: 'Close project' }).click()
    await expect(card(page, 'lamp').locator('.project-away')).toBeVisible()
    await openFolder(page, desk.dir)
    await expect(status).toContainText('wing waits for solve, still building in lamp')
    // Its turn comes when that one ends.
    writeFileSync(join(dir, 'solve', 'finish'), '')
    await expect(status).toContainText('Building wing #1')
    await expect(page.locator('.notice-text', { hasText: 'solve in lamp has built #1: Solved.' })).toBeVisible()
    expect(lines(dir)).toHaveLength(1)
  } finally {
    await app.close()
  }
})

test('a signal ends MOLDA while a long build runs, and asks nothing', async () => {
  test.skip(process.platform === 'darwin', "on a Mac a signal comes to before-quit as Cmd+Q does, and asks")
  test.setTimeout(60_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
  // The window would be asked, and would answer: a signal goes on all the same.
  await answerLeaving(app, 'window')
  // MOLDA's own process alone, by its id, as a logout's SIGTERM reaches it.
  app.process().kill('SIGTERM')
  expect(await endsWithin(app, 15_000)).toBe(true)
})

test("a window whose page is gone does not hold the quit: there is nobody to ask", async () => {
  test.setTimeout(60_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
  await answerLeaving(app, 'window')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer())
  await quitAsAPerson(app)
  expect(await endsWithin(app, 15_000)).toBe(true)
})

test('a window whose page hangs does not hold the quit for longer than it takes to say so', async () => {
  test.setTimeout(60_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  await expect(page.locator('[data-region="status"]')).toContainText('solving (50%)')
  await answerLeaving(app, 'window')
  // The page's one thread is held for good, after this call has answered.
  await page.evaluate(() => void setTimeout(() => {
    for (;;) {}
  }, 0))
  await quitAsAPerson(app)
  expect(await endsWithin(app, 15_000)).toBe(true)
})
