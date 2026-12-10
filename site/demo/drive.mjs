// What `build.mjs` and `build-car.mjs` share: the run folder, the app's environment, a start of the built app in a
// hidden window, the Toolkits room's buttons and the build records. Run by hand, never by a test or CI.
//
// The app is started as the specs start it (`MOLDA_TEST=1`), with a home, a profile and a uv cache of its own under the
// run folder, so nothing of the person's is read or written. No agent is run, and pino asks the network nothing.

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../..', import.meta.url))
export const host = join(root, 'host')
// One place, which git ignores: the run folder fills with about 1 GB of environments and an app's profile.
export const run = join(root, 'site', '.demo-run')

const required = createRequire(join(host, 'package.json'))

/** The app's environment: the person's own, less MOLDA's and the specs' variables, with a home of the run's own. */
export function appEnv({ config, more = {} }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(MOLDA_|FAKE_AGENT_|ELECTRON_RENDERER_URL)/.test(key)))
  return Object.assign(env, {
    XAUTHORITY: process.env.XAUTHORITY ?? join(homedir(), '.Xauthority'),
    HOME: join(run, 'home'),
    XDG_CONFIG_HOME: join(run, 'home', '.config'),
    XDG_DATA_HOME: join(run, 'home', '.local', 'share'),
    XDG_CACHE_HOME: join(run, 'home', '.cache'),
    HISTFILE: '/dev/null',
    UV_CACHE_DIR: join(run, 'uv-cache'),
    UV_PYTHON_INSTALL_DIR: join(run, 'python'),
    PINO_PARTS_OFFLINE: '1',
    MOLDA_TEST: '1',
    MOLDA_TEST_PROFILE: join(run, 'profile'),
    MOLDA_CONFIG: config,
    MOLDA_AGENT_CMD: '/nonexistent/claude',
    ...more
  })
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export async function until(what, answer, ms) {
  const end = Date.now() + ms
  for (;;) {
    const found = await answer()
    if (found) return found
    if (Date.now() > end) throw new Error(`gave up waiting for ${what}`)
    await sleep(1000)
  }
}

/** Every line of an item's build records, oldest first. */
export function records(project, item) {
  const file = join(project, '.molda', 'builds', `${item}.jsonl`)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

/** The newest line of an item's build records, or null. */
export function newest(project, item) {
  return records(project, item).at(-1) ?? null
}

/** Starts the built app in a hidden window, and answers it with its first page once that page is drawn. */
export async function launch(env) {
  const { _electron: electron } = required('@playwright/test')
  const app = await electron.launch({ executablePath: required('electron'), args: ['.'], cwd: host, env })
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('[data-region]')
    const shown = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => win.isVisible() || win.isFocused()).length)
    if (shown !== 0) throw new Error('a window is visible or focused')
    return { app, page }
  } catch (e) {
    await app.close()
    throw e
  }
}

/**
 * Makes each toolkit ready in the Toolkits room, by the button a person would press: "Make it now" for an environment,
 * and for an engine in a container "Get the image".
 */
export async function makeReady(page, ids, ms = 900_000) {
  await page.getByRole('navigation', { name: 'Rooms' }).getByRole('link').filter({ hasText: 'Toolkits' }).click()
  for (const id of ids) {
    const row = page.locator(`.toolkit-row[data-toolkit="${id}"]`)
    await row.waitFor()
    await until(`${id} to be ready`, async () => {
      const status = (await row.locator('.toolkit-status').innerText()).trim()
      if (status === 'Ready') return true
      for (const name of ['Make it now', /^Get the image/]) {
        const press = row.getByRole('button', { name, exact: typeof name === 'string' })
        if ((await press.count()) === 1 && (await press.isEnabled())) await press.click()
      }
      return false
    }, ms)
    console.log(`${id}: ready`)
  }
}

/** Opens a folder as the person would, with no dialog. */
export async function openProject(page, folder) {
  await until('the window to take a folder', () => page.evaluate(() => window.__moldaTest !== undefined), 10_000)
  await page.evaluate((dir) => window.__moldaTest.open(dir), folder)
}
