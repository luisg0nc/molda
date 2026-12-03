// Has MOLDA build the demo project, and says where each build's folder is. Run by hand, never by a test or CI: it needs
// uv, KiCad 10 and CalculiX, and a first run fetches the toolkits' Python environments (about 1 GB). See README.md.
//
// It drives the built app as the specs do, in a hidden window (`MOLDA_TEST=1`), on a copy of the project. The app has a
// home, a profile and a uv cache of its own under the run folder, so nothing of the person's is read or written. No
// agent is run, and pino asks the network nothing.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const host = join(root, 'host')
// One place, which git ignores: the run folder fills with about 1 GB of environments and an app's profile.
const run = join(root, 'site', '.demo-run')
const project = join(run, 'sim-panel')

const { _electron: electron } = createRequire(join(host, 'package.json'))('@playwright/test')

mkdirSync(join(run, 'home'), { recursive: true })
// A copy each time, so that what MOLDA keeps in a project never lands in the repository.
rmSync(project, { recursive: true, force: true })
// With the config of an earlier run, MOLDA would open that project at start, before the environments are looked at.
rmSync(join(run, 'config.json'), { force: true })
cpSync(fileURLToPath(new URL('./sim-panel', import.meta.url)), project, { recursive: true })

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(MOLDA_|FAKE_AGENT_|ELECTRON_RENDERER_URL)/.test(key)))
Object.assign(env, {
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
  MOLDA_CONFIG: join(run, 'config.json'),
  MOLDA_AGENT_CMD: '/nonexistent/claude'
})

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** The newest line of an item's build records, or null. */
function newest(item) {
  const file = join(project, '.molda', 'builds', `${item}.jsonl`)
  if (!existsSync(file)) return null
  const lines = readFileSync(file, 'utf8').trim().split('\n')
  return JSON.parse(lines.at(-1))
}

async function until(what, answer, ms) {
  const end = Date.now() + ms
  for (;;) {
    const found = await answer()
    if (found) return found
    if (Date.now() > end) throw new Error(`gave up waiting for ${what}`)
    await sleep(1000)
  }
}

const app = await electron.launch({ executablePath: createRequire(join(host, 'package.json'))('electron'), args: ['.'], cwd: host, env })
try {
  const page = await app.firstWindow()
  await page.waitForSelector('[data-region]')
  const shown = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => win.isVisible() || win.isFocused()).length)
  if (shown !== 0) throw new Error('a window is visible or focused')

  // The environments, each made by the button a person would press.
  await page.getByRole('navigation', { name: 'Rooms' }).getByRole('link').filter({ hasText: 'Toolkits' }).click()
  for (const id of ['torno', 'pino', 'limite']) {
    const row = page.locator(`.toolkit-row[data-toolkit="${id}"]`)
    await row.waitFor()
    await until(`${id} to be ready`, async () => {
      const status = (await row.locator('.toolkit-status').innerText()).trim()
      if (status === 'Ready') return true
      const make = row.getByRole('button', { name: 'Make it now', exact: true })
      if ((await make.count()) && (await make.isEnabled())) await make.click()
      return false
    }, 900_000)
    console.log(`${id}: ready`)
  }

  await until('the window to take a folder', () => page.evaluate(() => window.__moldaTest !== undefined), 10_000)
  await page.evaluate((folder) => window.__moldaTest.open(folder), project)

  for (const item of ['box', 'arm', 'buttons', 'arm-load']) {
    const record = await until(`a build of ${item}`, () => newest(item), 600_000)
    console.log(`${item}: build #${record.number}, ok ${record.ok}: ${record.verdict}`)
  }
  // The checks of the brief run after the builds are looked at.
  await sleep(5000)
  const state = join(project, '.molda', 'brief-state.json')
  const verdicts = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')).verdicts : {}
  console.log('verdicts:', JSON.stringify(verdicts))
  writeFileSync(join(run, 'verdicts.json'), `${JSON.stringify(verdicts, null, 2)}\n`)
  for (const toolkit of ['torno', 'pino', 'limite']) {
    const builds = join(project, '.molda', toolkit, 'builds')
    if (!existsSync(builds)) continue
    for (const item of readdirSync(builds)) console.log(`${builds}/${item}: ${readdirSync(join(builds, item)).join(' ')}`)
  }
} finally {
  await app.close()
}
