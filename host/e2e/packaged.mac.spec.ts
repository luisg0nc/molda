// The packaged app on a Mac (`pnpm package` first; run by `pnpm -C host test:package`, not by `test:e2e`): a copy of the
// `.app` whose resources nothing may write in, as an app opened where macOS put it aside has them. The window is hidden,
// the agent and the engines of the builds are stand-ins, and no screenshot is taken. The one real sync is pino's, whose
// engine needs little.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, needsToolkits, needsWebGL, newSession } from './helpers'
import { drawn, type Launched, type LaunchOptions, runEnv, tempFolder, tempProject } from './launch'

test.skip(process.platform !== 'darwin', 'the packaged app of a Mac')

needsToolkits('torno', 'pino')

const PACKAGED = resolve(__dirname, '../dist-package/mac-arm64/MOLDA.app')
// The package carries no toolkit's test folder: the stand-in engine is the fetched one of the repository.
const TORNO_STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

/** The copies of this test. */
const copies = new Set<string>()

/** A copy of the packaged app at a path of its own, with nothing to be written in its resources. */
function copyOfApp(label: string): string {
  if (!existsSync(PACKAGED)) throw new Error('there is no packaged app in host/dist-package: run pnpm package')
  const app = join(tempFolder(label), 'MOLDA.app')
  execFileSync('ditto', [PACKAGED, app])
  execFileSync('chmod', ['-R', 'a-w', join(app, 'Contents', 'Resources')])
  copies.add(app)
  return app
}

/** Lets a copy be written in and removes it: each is a few hundred megabytes. */
function discard(app: string): void {
  execFileSync('chmod', ['-R', 'u+w', app])
  execFileSync('rm', ['-rf', '--', app])
  copies.delete(app)
}

test.afterEach(() => {
  for (const app of [...copies]) discard(app)
})

async function launchCopy(copy: string, opts: LaunchOptions = {}): Promise<Launched> {
  const home = tempFolder('home')
  const config = opts.config ?? join(tempFolder('config'), 'config.json')
  const app = await electron.launch({ executablePath: join(copy, 'Contents', 'MacOS', 'MOLDA'), args: [], cwd: home, env: runEnv(opts, home, config) })
  return { app, page: await drawn(app), config, home }
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

test('the packaged app opens a project, a build ends and the scene draws', async () => {
  const copy = copyOfApp('packaged')
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launchCopy(copy, { agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: TORNO_STAND_IN } })
  try {
    expect(await app.evaluate(({ app: main }) => [main.isPackaged, main.getName()])).toEqual([true, 'MOLDA'])
    await newSession(page)
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    const records = join(dir, '.molda', 'builds', 'box.jsonl')
    const newest = () => (existsSync(records) ? (JSON.parse(readFileSync(records, 'utf8').trim().split('\n').at(-1)!) as { status: string }).status : null)
    await expect.poll(newest, { timeout: 60_000 }).toBe('ok')

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: 30_000 }).toEqual(['box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    needsWebGL((await scene(page))!.problem)
    expect(await page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(0)
  } finally {
    await app.close()
  }
})

// macOS runs a quarantined app from a read-only folder that is another at each start. What was made at one has to serve
// at the next, with nothing synced again.
test('started from a copy at a second path, the app uses the environment made at the first', async () => {
  // The sync fetches from the network, and a Python too on a computer with none that will do.
  test.setTimeout(15 * 60_000)
  const profile = tempFolder('profile')
  const toolkit = (page: Page) => page.evaluate(async () => (await window.molda.toolkits.list()).find((one) => one.id === 'pino'))
  const environment = async (page: Page) => (await toolkit(page))?.readiness.checks.find((check) => check.id === 'environment')
  const row = (page: Page) => page.locator('.toolkit-row[data-toolkit="pino"]')

  const first = copyOfApp('first')
  const made = await launchCopy(first, { profile })
  try {
    await goToRoom(made.page, 'Toolkits')
    await expect(row(made.page).locator('.toolkit-status')).toHaveText('Not set up yet', { timeout: 30_000 })
    await row(made.page).getByRole('button', { name: 'Make it now', exact: true }).click()
    await expect.poll(async () => (await toolkit(made.page))?.action?.running, { timeout: 10 * 60_000, intervals: [1000] }).toBe(false)
    const said = JSON.stringify((await toolkit(made.page))?.action)
    await expect.poll(async () => (await environment(made.page))?.ok, { message: said, timeout: 60_000 }).toBe(true)
  } finally {
    await made.app.close()
  }
  // Written when a sync ends well, and removed before one starts.
  const marker = join(profile, 'envs', 'pino', 'molda-synced.json')
  const synced = { words: readFileSync(marker, 'utf8'), at: statSync(marker).mtimeMs }

  const second = copyOfApp('second')
  discard(first)
  // Nothing MOLDA or the toolkit keeps names the folder the toolkit was in. `grep` ends with 1 when no file names it.
  const kept = ['envs', 'cache/toolkits'].map((under) => join(profile, under)).filter((folder) => existsSync(folder))
  expect(kept).toContain(join(profile, 'envs'))
  expect(() => execFileSync('grep', ['-rlF', '--', first, ...kept], { encoding: 'utf8' })).toThrow(expect.objectContaining({ status: 1 }))

  // With no network for uv and an empty cache of its own, a sync here could not end well.
  const again = await launchCopy(second, { profile, env: { UV_OFFLINE: '1', UV_CACHE_DIR: tempFolder('uv') } })
  try {
    await expect.poll(async () => (await environment(again.page))?.ok, { timeout: 60_000 }).toBe(true)
    // The check has asked the engine who it is, started with `sync: false`.
    expect((await environment(again.page))?.found).toMatch(/^pino-kernel \S+$/)
    expect((await toolkit(again.page))?.dir).toBe(join(second, 'Contents', 'Resources', 'toolkits', 'pino'))
  } finally {
    await again.app.close()
  }
  expect({ words: readFileSync(marker, 'utf8'), at: statSync(marker).mtimeMs }).toEqual(synced)
})
