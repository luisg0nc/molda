// The packaged app on a Mac (`pnpm package` first; run by `pnpm -C host test:package`, not by `test:e2e`): a copy of the
// `.app` whose resources nothing may write in, as an app opened where macOS put it aside has them. The window is hidden,
// the agent and the engines of the builds are stand-ins, and no screenshot is taken. The real syncs are of pino's and
// limite's engines, which need little beside torno's. The last test needs KiCad and CalculiX installed as the manual
// says (`scripts/outside-programs.mjs`), and runs their real programs through the two engines' own checks.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, type Page, test } from '@playwright/test'
import { ccxLink, hasKicad, heldWords, outsideStanding } from '../../scripts/outside-programs.mjs'
import { calls, goToRoom, needsToolkits, needsWebGL, newSession, toolkitList } from './helpers'
import { drawn, type Launched, type LaunchOptions, runEnv, silentShell, tempFolder, tempProject } from './launch'

test.skip(process.platform !== 'darwin', 'the packaged app of a Mac')

needsToolkits('torno', 'pino', 'limite')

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

/** Starts a copy in the environment of a run, or in what `from` makes of it. */
async function launchCopy(copy: string, opts: LaunchOptions = {}, home = tempFolder('home'), from = (env: Record<string, string>) => env): Promise<Launched> {
  const config = opts.config ?? join(tempFolder('config'), 'config.json')
  const app = await electron.launch({ executablePath: join(copy, 'Contents', 'MacOS', 'MOLDA'), args: [], cwd: home, env: from(runEnv(opts, home, config)) })
  return { app, page: await drawn(app), config, home }
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

const toolkit = (page: Page, id: string) => page.evaluate(async (wanted) => (await window.molda.toolkits.list()).find((one) => one.id === wanted), id)
const checkOf = async (page: Page, id: string, check: string) => (await toolkit(page, id))?.readiness.checks.find((one) => one.id === check)
const row = (page: Page, id: string) => page.locator(`.toolkit-row[data-toolkit="${id}"]`)

/** Makes a toolkit's environment in the Toolkits room, as a person does: it fetches from the network. */
async function makeEnvironment(page: Page, id: string): Promise<void> {
  await expect(row(page, id).locator('.toolkit-status')).toHaveText('Not set up yet', { timeout: 30_000 })
  await row(page, id).getByRole('button', { name: 'Make it now', exact: true }).click()
  await expect.poll(async () => (await toolkit(page, id))?.action?.running, { timeout: 10 * 60_000, intervals: [1000] }).toBe(false)
  const said = JSON.stringify((await toolkit(page, id))?.action)
  await expect.poll(async () => (await checkOf(page, id, 'environment'))?.ok, { message: said, timeout: 60_000 }).toBe(true)
}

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

/** How pino's two checks of KiCad stand, with what each found. */
const ofKicad = (page: Page) =>
  Promise.all(
    ['kicad', 'libraries'].map(async (check) => {
      const state = await checkOf(page, 'pino', check)
      return { check, ok: state?.ok, found: state?.found }
    })
  )

/** The folder KiCad last wrote down that kicad-cli ran in, in each of its settings in pino's cache. */
function kicadRanIn(profile: string): string[] {
  const config = join(profile, 'cache', 'toolkits', 'pino', 'kicad', 'config')
  return readdirSync(config)
    .map((version) => join(config, version, 'kicad_common.json'))
    .filter((file) => existsSync(file))
    .map((file) => (JSON.parse(readFileSync(file, 'utf8')) as { system: { working_dir: string } }).system.working_dir)
}

// macOS runs a quarantined app from a read-only folder that is another at each start. What was made at one has to serve
// at the next, with nothing synced again, and with nothing at the first path any more. Where KiCad is installed, its
// checks have to pass from the second path too, and under CI the outside programs have to be there.
test('started from a copy at a second path, the app uses the environment made at the first', async () => {
  const standing = outsideStanding({ home: homedir(), env: process.env, exists: existsSync })
  if (standing.fail !== undefined) throw new Error(standing.fail)
  // The environment's half needs none of them, so it runs where KiCad's is passed over.
  const kicad = hasKicad(existsSync)
  if (!kicad) console.log(`pino's checks of KiCad skipped, asked of neither copy: ${standing.skip}`)
  // The sync fetches from the network, and a Python too on a computer with none that will do.
  test.setTimeout(15 * 60_000)
  const profile = tempFolder('profile')
  const environment = (page: Page) => checkOf(page, 'pino', 'environment')

  let said: Awaited<ReturnType<typeof ofKicad>> = []

  const first = copyOfApp('first')
  const made = await launchCopy(first, { profile })
  try {
    await goToRoom(made.page, 'Toolkits')
    await makeEnvironment(made.page, 'pino')
    if (kicad) {
      await expect.poll(async () => (await ofKicad(made.page)).map((one) => one.ok), { timeout: 60_000 }).toEqual([true, true])
      said = await ofKicad(made.page)
    }
  } finally {
    await made.app.close()
  }
  // Written when a sync ends well, and removed before one starts.
  const marker = join(profile, 'envs', 'pino', 'molda-synced.json')
  const synced = { words: readFileSync(marker, 'utf8'), at: statSync(marker).mtimeMs }

  const second = copyOfApp('second')
  discard(first)
  expect(existsSync(first)).toBe(false)
  // So the second copy starts with KiCad's own note of where kicad-cli ran pointing at nothing.
  if (kicad) expect(kicadRanIn(profile)).toEqual([expect.stringContaining(first)])
  // Nothing MOLDA or the toolkit keeps names the folder the toolkit was in, but for one value of one file: KiCad writes
  // the folder kicad-cli ran in into its own settings in pino's cache. pino never reads it and kicad-cli does not use it
  // (luisg0nc/pino#31). The rest of that file is held too (`heldWords`). `grep` ends with 1 when no file names the
  // folder, with 0 when one does and with 2 for a folder that is not there.
  const kept = ['envs', 'cache/toolkits'].map((under) => join(profile, under)).filter((folder) => existsSync(folder))
  expect(kept).toContain(join(profile, 'envs'))
  const grep = spawnSync('grep', ['-rlF', '--', first, ...kept], { encoding: 'utf8' })
  expect([0, 1]).toContain(grep.status)
  // A failure says which files, and what is around the first mention in each.
  const naming = grep.stdout
    .split('\n')
    .filter(Boolean)
    .map((file) => ({ file: file.slice(profile.length), words: heldWords(file.slice(profile.length), readFileSync(file, 'utf8')) }))
    .filter(({ words }) => words.includes(first))
  const around = naming.slice(0, 8).map(({ file, words }) => {
    const at = words.indexOf(first)
    return `${file}: ${JSON.stringify(words.slice(Math.max(0, at - 160), at + first.length + 80))}`
  })
  expect({ files: naming.length, around }).toEqual({ files: 0, around: [] })

  // With no network for uv and an empty cache of its own, a sync here could not end well.
  const again = await launchCopy(second, { profile, env: { UV_OFFLINE: '1', UV_CACHE_DIR: tempFolder('uv') } })
  try {
    await expect.poll(async () => (await environment(again.page))?.ok, { timeout: 60_000 }).toBe(true)
    // The check has asked the engine who it is, started with `sync: false`.
    expect((await environment(again.page))?.found).toMatch(/^pino-kernel \S+$/)
    expect((await toolkit(again.page, 'pino'))?.dir).toBe(join(second, 'Contents', 'Resources', 'toolkits', 'pino'))
    // The same words as from the first: kicad-cli answers as it did, with the folder it noted gone.
    if (kicad) await expect.poll(() => ofKicad(again.page), { timeout: 60_000 }).toEqual(said)
  } finally {
    await again.app.close()
  }
  expect({ words: readFileSync(marker, 'utf8'), at: statSync(marker).mtimeMs }).toEqual(synced)
})

// What an app opened from Finder is started with: the system's folders on PATH, and nothing a shell's files add.
const FINDER_PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin']
const FINDER_KEEPS = /^(MOLDA_.*|HOME|TMPDIR|USER|LOGNAME|HISTFILE|__CF_USER_TEXT_ENCODING)$/

test('opened as from Finder, with a login shell that gives no answer, the toolkits find KiCad and CalculiX', async () => {
  const standing = outsideStanding({ home: homedir(), env: process.env, exists: existsSync })
  if (standing.fail !== undefined) throw new Error(standing.fail)
  if (standing.skip !== undefined) console.log(`skipped: ${standing.skip}`)
  test.skip(standing.skip !== undefined, standing.skip)
  // Two environments are made, from the network.
  test.setTimeout(20 * 60_000)

  // A home of this run, with the manual's link to ccx in it, to the one this computer has.
  const home = tempFolder('home')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  symlinkSync(ccxLink(homedir()), ccxLink(home))
  const shell = silentShell()
  const finder = (env: Record<string, string>) => ({
    ...Object.fromEntries(Object.entries(env).filter(([name]) => FINDER_KEEPS.test(name))),
    PATH: FINDER_PATH.join(':'),
    SHELL: shell
  })

  const dir = tempProject()
  const ids = ['torno', 'pino', 'limite']
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ids, items: [], links: [] }))
  const { app, page } = await launchCopy(copyOfApp('finder'), { project: dir, env: { MOLDA_TEST_LOGIN_PATH: '1' } }, home, finder)
  try {
    // The shell was asked and gave nothing: what is on PATH beyond Finder's are MOLDA's usual folders.
    const path = (await app.evaluate(() => process.env.PATH ?? '')).split(':')
    expect(path.slice(0, FINDER_PATH.length)).toEqual(FINDER_PATH)
    expect(path).toEqual(expect.arrayContaining([join(home, '.local', 'bin'), '/opt/homebrew/bin']))

    const lights = await toolkitList(page)
    await lights.getByRole('button', { name: 'pino, not set up yet', exact: true }).click()
    const locked = (JSON.parse(readFileSync(resolve(__dirname, '../../toolkits.lock.json'), 'utf8')) as { toolkits: Record<string, { version: string }> }).toolkits
    for (const id of ids) await expect(row(page, id).locator('.toolkit-version')).toHaveText(locked[id].version)

    await makeEnvironment(page, 'pino')
    await makeEnvironment(page, 'limite')
    // Each check with all it says, so that a failure tells why.
    const passes = async (id: string, check: string, found: RegExp) => {
      await expect.poll(() => checkOf(page, id, check), { message: `${id} ${check}`, timeout: 60_000 }).toMatchObject({ ok: true, found: expect.stringMatching(found) })
    }
    await passes('pino', 'kicad', /^10\.\S*.*, with its libraries$/)
    await passes('pino', 'libraries', /^symbols in .*\/SharedSupport\/symbols$/)
    await passes('limite', 'calculix', /^2\.\d+$/)

    await page.getByRole('button', { name: 'Back to the project', exact: true }).click()
    const after = await toolkitList(page)
    // pino's router is not installed, which is an optional check.
    await expect(after.getByRole('button', { name: 'pino, ready, an optional check failed', exact: true })).toBeVisible()
    await expect(after.getByRole('img', { name: 'limite, ready', exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})
