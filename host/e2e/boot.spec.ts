import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { APP_TITLE, WM_CLASS } from '../src/shared/app'
import { rooms } from './helpers'
import { launch, tempFolder } from './launch'

test('MOLDA starts in a hidden window with its three rooms, on the Projects room of someone new', async () => {
  const profile = tempFolder('profile')
  const { app, page, config } = await launch({ profile })
  try {
    await expect(page).toHaveTitle('MOLDA')
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((win) => ({ title: win.getTitle(), visible: win.isVisible() })))
    expect(windows).toEqual([{ title: 'MOLDA', visible: false }])
    await expect(rooms(page)).toHaveText(['Projects', 'Shelf', 'Toolkits'])
    await expect(page.getByRole('heading', { name: 'What are you making?' })).toBeVisible()
    // The bar's mark is a picture the window's policy lets in, drawn at its 16 px drawing's own size.
    const mark = page.locator('[data-region="title"]').getByRole('img', { name: 'MOLDA', exact: true })
    await expect.poll(() => mark.evaluate((one: HTMLImageElement) => [one.naturalWidth, one.clientWidth, one.clientHeight])).toEqual([16, 20, 20])
    // The command named for a session is not there, and the room says so.
    await expect(page.locator('.projects-ready')).toContainText('Claude Code was not found on this computer.')
    // What the app is to the desktop, and where it keeps its own: the test's profile. A Mac shows the name to the person.
    const name = process.platform === 'darwin' ? APP_TITLE : WM_CLASS
    expect(await app.evaluate(({ app: main }) => [main.getName(), main.getPath('userData')])).toEqual([name, profile])
    // The renderer is shut off from Node, and the page was told to expose its test hook.
    expect(await page.evaluate(() => [typeof (window as { require?: unknown }).require, typeof (window as { process?: unknown }).process])).toEqual(['undefined', 'undefined'])
    expect(page.url()).toContain('test=1')
    // Nothing was opened, so nothing was saved.
    expect(existsSync(config)).toBe(false)
    expect(existsSync(join(profile, 'config.json'))).toBe(false)
  } finally {
    await app.close()
  }
})

// A toolkit's main module is loaded from disk while the app runs. The unit tests load one through vitest; this is
// whether the bundle that is built leaves that `import()` one that Electron's own Node answers.
test('the built app loads the ES module of a toolkit from its folder', async () => {
  const dir = join(tempFolder('toolkit'), 'sample')
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'toolkit.json'),
    JSON.stringify({ id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [], dependsOn: [], main: 'main.mjs' })
  )
  const main = (word: string): string => `export function activate(host) { host.log(\`${word} \${host.toolkit.id}\`) }\n`
  writeFileSync(join(dir, 'main.mjs'), main('started'))
  const { app } = await launch()
  try {
    const load = (): Promise<unknown> => app.evaluate(async (_main, folder) => {
      const hook = (globalThis as unknown as { __moldaMain: { loader(deps: unknown): { loadOne(d: string, b: boolean): Promise<{ status: string; problem?: string }> } } }).__moldaMain
      const said: string[] = []
      const loader = hook.loader({
        hostFor: (manifest: { id: string }) => ({ toolkit: { id: manifest.id }, log: (line: string) => said.push(line) }),
        activated: () => {},
        released: () => {},
        log: () => {}
      })
      const state = await loader.loadOne(folder, false)
      return { status: state.status, problem: state.problem, said }
    }, dir)
    expect(await load()).toEqual({ status: 'loaded', problem: undefined, said: ['started sample'] })
    // New code in the same file is run by the next load.
    writeFileSync(join(dir, 'main.mjs'), main('restarted'))
    expect(await load()).toEqual({ status: 'loaded', problem: undefined, said: ['restarted sample'] })
  } finally {
    await app.close()
  }
})

test('the window is told whether it is maximised', async () => {
  const { app, page } = await launch()
  try {
    await page.evaluate(() => {
      const heard: unknown[] = []
      Object.assign(window, { __heard: heard })
      window.molda.window.onState((state) => heard.push(state))
    })
    // The events a window gives, raised by hand: a hidden one is not maximised by any desktop.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.emit('maximize')
      win.emit('unmaximize')
    })
    await expect.poll(() => page.evaluate(() => (window as unknown as { __heard: unknown[] }).__heard.length)).toBe(2)
    expect(await page.evaluate(() => (window as unknown as { __heard: unknown[] }).__heard)).toEqual([{ maximized: false }, { maximized: false }])
  } finally {
    await app.close()
  }
})
