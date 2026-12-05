// What only the packaged app can say, run from a copy of it whose resources nothing may write in (`launch.ts`). It
// carries the toolkits of toolkits.lock.json, torno, pino and limite among them. The window is hidden, the agent is
// never run and no screenshot is taken.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { THREE_VERSION } from '../../sdk/src/version'
import { calls, goToRoom } from '../e2e/helpers'
import { silentShell, tempFolder, tempProject } from '../e2e/launch'
import { discard, unpacked } from './launch'

// The package carries no toolkit's test folder: the stand-in engine is the fetched one of the repository.
const TORNO_STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

test.afterEach(discard)

/** The `file:` address of a folder, as the window writes it: the space in a run's folder is `%20` there. */
const urlOf = (folder: string): string => pathToFileURL(folder).href

/** A toolkit as main tells the window of it. */
const toolkit = (page: Page, id: string) => page.evaluate(async (wanted) => (await window.molda.toolkits.list()).find((one) => one.id === wanted), id)

const status = (page: Page, id: string) => page.locator(`.toolkit-row[data-toolkit="${id}"] .toolkit-status`)

/** A project with torno switched on. */
function tornoProject(): string {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  return dir
}

test("three loads through the import map from the window's own origin", async () => {
  const packaged = unpacked()
  // The panel below proves nothing of the map unless the module it comes from asks for a bare name of three's. torno's
  // asks for an addon, which asks for `three` in its turn.
  expect(readFileSync(join(packaged.resources, 'toolkits', 'torno', 'dist', 'ui.js'), 'utf8')).toMatch(/\bfrom\s*["']three\/addons\/loaders\/GLTFLoader\.js["']/)
  const dir = tornoProject()
  const { app, page } = await packaged.launch({ project: dir, env: { MOLDA_TORNO_KERNEL: TORNO_STAND_IN } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    writeFileSync(join(dir, 'box', 'box.py'), `# stand-in: fine\n# stand-in-params: ${JSON.stringify([{ name: 'width', default: 40, doc: null }])}\n`)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'box' }).click()
    const panel = page.getByRole('region', { name: 'Item box' }).getByRole('region', { name: 'Parameters', exact: true })
    await expect(panel.locator('[data-param]')).toHaveCount(1, { timeout: 30_000 })
    expect((await toolkit(page, 'torno'))?.ui).toEqual({ state: 'loaded' })

    // As a string, so that nothing between here and the window rewrites `import()`.
    expect(
      await page.evaluate(`(async () => {
        const at = (path) => new URL(path, document.baseURI).href
        const [bare, file] = await Promise.all([import('three'), import(at('./three/three.module.js'))])
        const [addon, addonFile] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import(at('./three/addons/loaders/GLTFLoader.js'))])
        return { same: bare.Group === file.Group, sameAddon: addon.GLTFLoader === addonFile.GLTFLoader, revision: bare.REVISION, from: at('./three/three.module.js') }
      })()`)
    ).toEqual({
      same: true,
      sameAddon: true,
      revision: THREE_VERSION.split('.')[1],
      from: `${urlOf(packaged.resources)}/app.asar/out/renderer/three/three.module.js`
    })
  } finally {
    await app.close()
  }
})

test('the two protocols answer', async () => {
  const packaged = unpacked()
  const dir = tornoProject()
  mkdirSync(join(dir, '.molda', 'torno'), { recursive: true })
  writeFileSync(join(dir, '.molda', 'torno', 'note.json'), '"kept"')
  writeFileSync(join(dir, 'private.json'), '"no"')
  const { app, page } = await packaged.launch({ project: dir })
  try {
    await expect.poll(async () => (await toolkit(page, 'torno'))?.status).toBe('loaded')
    const id = await page.evaluate(async () => (await window.molda.projects.current())!.id)
    const answers = await page.evaluate(async (urls) => Promise.all(urls.map(async (url) => (await fetch(url)).status)), [
      'molda-toolkit://torno/toolkit.json',
      // The window's own URL parser takes a plain `..` out, so it is asked for with its slash escaped.
      'molda-toolkit://torno/..%2f..%2fLICENSE',
      `molda-project://${id}/torno/note.json`,
      `molda-project://${id}/torno/..%2f..%2fprivate.json`
    ])
    expect(answers).toEqual([200, 404, 200, 404])
  } finally {
    await app.close()
  }
})

test('the fonts are the bundled ones', async () => {
  const packaged = unpacked()
  const { app, page } = await packaged.launch()
  try {
    // Every request from here, and a reload, so that what the page asks for as it starts is heard too.
    await app.evaluate(({ session }) => {
      const asked: string[] = []
      session.defaultSession.webRequest.onBeforeRequest((details, done) => {
        asked.push(details.url)
        done({})
      })
      Object.assign(globalThis, { asked })
    })
    await page.reload()
    await page.waitForSelector('[data-region]')
    const faces = ['600 16px "Barlow Semi Condensed"', '400 16px "Barlow"', '400 16px "IBM Plex Mono"']
    const fonts = await page.evaluate(async (wanted) => {
      const loaded: Array<[number, boolean]> = []
      for (const face of wanted) {
        const count = (await document.fonts.load(face, 'a')).filter((one) => one.status === 'loaded').length
        loaded.push([count, document.fonts.check(face, 'a')])
      }
      // Where each face's file is, as its rule names it.
      const sources = [...document.styleSheets].flatMap((sheet) =>
        [...sheet.cssRules]
          .filter((rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule)
          .flatMap((rule) => [...rule.style.getPropertyValue('src').matchAll(/url\("?([^")]+)"?\)/g)].map((match) => new URL(match[1], sheet.href ?? document.baseURI).href))
      )
      return { loaded, sources }
    }, faces)
    for (const [count, there] of fonts.loaded) expect([count > 0, there]).toEqual([true, true])
    expect(fonts.sources.length).toBeGreaterThan(0)
    expect(fonts.sources.filter((url) => !url.startsWith(`${urlOf(packaged.resources)}/app.asar/`) && !url.startsWith('data:'))).toEqual([])
    const asked = await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)
    // The page itself was heard, so an empty list below is not a listener that heard nothing.
    expect(asked.filter((url) => url.startsWith(`${urlOf(packaged.resources)}/app.asar/out/renderer/index.html`))).not.toEqual([])
    expect(asked.filter((url) => /^(https?|wss?|ftp):/.test(url))).toEqual([])
    expect(await page.evaluate(() => performance.getEntriesByType('resource').map((one) => one.name).filter((name) => /^(https?|wss?):/.test(name)))).toEqual([])
  } finally {
    await app.close()
  }
})

/** Where each platform's folders are under a home, whose XDG folders are the usual ones (`e2e/launch.ts`). */
const PARENTS = ['.config', '.local/share', '.cache']

test("paths are the platform's", async () => {
  const packaged = unpacked()
  const profile = tempFolder('profile')
  const { app, page, home } = await packaged.launch({ project: tornoProject(), profile, unnamedConfig: true })
  try {
    expect(await app.evaluate(({ app: main }) => [main.isPackaged, process.resourcesPath])).toEqual([true, packaged.resources])
    // Under test Electron's own folders are the run's profile, all of them.
    expect(await app.evaluate(({ app: main }) => [main.getPath('userData'), main.getPath('sessionData'), main.getPath('crashDumps')])).toEqual([profile, profile, join(profile, 'crashes')])
    const carried = readdirSync(join(packaged.resources, 'toolkits')).sort()
    expect(carried).toEqual(expect.arrayContaining(['limite', 'pino', 'torno']))
    const found = await page.evaluate(async () => (await window.molda.toolkits.list()).map((one) => ({ id: one.id, dir: one.dir, builtIn: one.builtIn, status: one.status })))
    expect(found.sort((a, b) => a.id.localeCompare(b.id))).toEqual(carried.map((id) => ({ id, dir: join(packaged.resources, 'toolkits', id), builtIn: true, status: 'loaded' })))
  } finally {
    await app.close()
  }
  // Nothing of MOLDA's was put where a person's would be.
  expect(PARENTS.flatMap((parent) => (existsSync(join(home, parent)) ? readdirSync(join(home, parent)).filter((name) => /^molda$/i.test(name)) : []))).toEqual([])
})

test("pino's engine syncs from read-only resources, then starts after the folder moves", async () => {
  // The sync fetches from the network, and a Python too on a computer with none that will do.
  test.setTimeout(15 * 60_000)
  const packaged = unpacked()
  const profile = tempFolder('profile')
  const environment = async (page: Page) => (await toolkit(page, 'pino'))?.readiness.checks.find((check) => check.id === 'environment')

  const first = await packaged.launch({ profile })
  try {
    await goToRoom(first.page, 'Toolkits')
    await expect(status(first.page, 'pino')).toHaveText('Not set up yet', { timeout: 30_000 })
    await first.page.locator('.toolkit-row[data-toolkit="pino"]').getByRole('button', { name: 'Make it now', exact: true }).click()
    await expect.poll(async () => (await toolkit(first.page, 'pino'))?.action?.running, { timeout: 10 * 60_000, intervals: [1000] }).toBe(false)
    const said = JSON.stringify((await toolkit(first.page, 'pino'))?.action)
    await expect.poll(async () => (await environment(first.page))?.ok, { message: said, timeout: 60_000 }).toBe(true)
  } finally {
    await first.app.close()
  }

  const made = packaged.dir
  packaged.move()
  // Nothing MOLDA or the toolkit keeps names the folder the toolkit was in: not the environment, and not the toolkit's
  // cache. The rest of the profile is Chromium's, whose caches name the files it loaded. One file is passed over: where
  // KiCad is installed, kicad-cli writes the folder it was last run in into its own settings in pino's cache, and reads
  // nothing back from it that a build or a start needs. `grep` ends with 1 when no file names the folder, and with 2 for
  // a folder that is not there.
  const kept = ['envs', 'cache/toolkits'].map((under) => join(profile, under)).filter((folder) => existsSync(folder))
  expect(kept).toContain(join(profile, 'envs'))
  expect(() => execFileSync('grep', ['-rlF', '--exclude=kicad_common.json', '--', made, ...kept], { encoding: 'utf8' })).toThrow(expect.objectContaining({ status: 1 }))

  const again = await packaged.launch({ profile })
  try {
    await expect.poll(async () => (await environment(again.page))?.ok, { timeout: 60_000 }).toBe(true)
    // The check has asked the engine who it is, started with `sync: false`.
    expect((await environment(again.page))?.found).toMatch(/^pino-kernel \S+$/)
    expect((await toolkit(again.page, 'pino'))?.dir).toBe(join(packaged.resources, 'toolkits', 'pino'))
  } finally {
    await again.app.close()
  }
})

// A start from a desktop entry may have a bare PATH and a login shell that is too slow to say more.
test('with a bare PATH and a login shell that gives no answer, the usual folders are added', async () => {
  const packaged = unpacked()
  const home = tempFolder('home')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  const bare = ['/usr/bin', '/bin']
  const { app } = await packaged.launch({ env: { HOME: home, PATH: bare.join(delimiter), SHELL: silentShell(), MOLDA_TEST_LOGIN_PATH: '1' } })
  try {
    // `/usr/local/bin` is there on any Linux, and the person's own `~/.claude/local` is not under this home.
    expect(await app.evaluate(() => process.env.PATH)).toBe([...bare, join(home, '.local', 'bin'), '/usr/local/bin'].join(delimiter))
  } finally {
    await app.close()
  }
})

test('with no claude on PATH and no network for uv, each toolkit says Not set up yet, never failed', async () => {
  const packaged = unpacked()
  const path = (process.env.PATH ?? '').split(delimiter).filter((dir) => dir !== '' && !existsSync(join(dir, 'claude')))
  const { app, page } = await packaged.launch({ env: { PATH: path.join(delimiter), UV_OFFLINE: '1', UV_CACHE_DIR: tempFolder('uv') } })
  try {
    await goToRoom(page, 'Toolkits')
    for (const id of ['torno', 'pino', 'limite']) {
      await expect(status(page, id)).toHaveText('Not set up yet', { timeout: 30_000 })
      const state = await toolkit(page, id)
      expect([id, state?.status, state?.readiness.state]).toEqual([id, 'loaded', 'needs'])
    }
    // The first setup, with the network not there: it says so, and the step can be taken again.
    for (const id of ['torno', 'pino', 'limite']) {
      const make = page.locator(`.toolkit-row[data-toolkit="${id}"]`).getByRole('button', { name: 'Make it now', exact: true })
      await make.click()
      await expect.poll(async () => (await toolkit(page, id))?.action?.running, { timeout: 60_000 }).toBe(false)
      await expect.poll(async () => (await toolkit(page, id))?.readiness.checks.find((check) => check.id === 'environment')?.fix, { timeout: 30_000 }).toMatch(/could not.*(network|offline)/is)
      await expect(status(page, id)).toHaveText('Not set up yet')
      await expect(make).toBeEnabled()
    }
  } finally {
    await app.close()
  }
})
