// The one way a spec starts MOLDA: hidden, with a profile, a config file and a home of its own in the temporary
// folder, and never with the real claude.
import { chmodSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

const appDir = resolve(__dirname, '..')
const FAKE_AGENT = join(appDir, 'test', 'fake-agent.mjs')
/** What a run with no stand-in asked for is given: a command that is not there, so that nothing can reach `claude`. */
export const NO_AGENT = '/nonexistent/claude'

/** The temporary folders of this run of the specs, removed when it ends. */
const made: string[] = []
process.on('exit', () => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * A folder of this run in the temporary folder, by its real path, which is how a process sees its cwd. Its name has a
 * space, as MOLDA's folders have on a Mac ("Application Support"): every run's paths are held to one.
 */
export function tempFolder(label: string): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), `molda e2e ${label}-`))
  made.push(dir)
  return dir
}

/** A new, empty project folder with this name, in a folder of its own. */
export function tempProject(name = 'lamp'): string {
  const dir = join(tempFolder('project'), name)
  mkdirSync(dir)
  return dir
}

/**
 * A login shell whose files hang, for `SHELL` beside `MOLDA_TEST_LOGIN_PATH=1`: MOLDA stops waiting for it and has no
 * PATH from it, as at a start whose shell takes too long.
 */
export function silentShell(): string {
  const shell = join(tempFolder('shell'), 'sh')
  writeFileSync(shell, '#!/bin/sh\nexec /bin/sleep 60\n')
  chmodSync(shell, 0o755)
  return shell
}

/**
 * A folder of toolkits with the example alone, as built, for a spec of what the host does with the toolkits it finds:
 * give it as `MOLDA_TOOLKITS`, and the spec holds whatever else comes with MOLDA.
 */
export function exampleToolkitAlone(): string {
  const folder = tempFolder('toolkits')
  const example = resolve(appDir, '../toolkits/example')
  cpSync(example, join(folder, 'example'), { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
  return folder
}

export interface Launched {
  app: ElectronApplication
  page: Page
  /** The config file this run reads and writes: give it to the next launch to start where this one left off. */
  config: string
  /** The run's home, with its XDG folders in it: what a run of a person would take for theirs. */
  home: string
}

export interface LaunchOptions {
  /** A folder to open at start. */
  project?: string
  /** Sessions run the stand-in agent; without it, a command that is not there. */
  agent?: boolean
  /** The config file of an earlier run. */
  config?: string
  /** No config file is named, as when a person starts MOLDA: under test it then has none. */
  unnamedConfig?: boolean
  /** A profile folder to keep after the run: two launches share what is in it. Without one, MOLDA makes its own and removes it. */
  profile?: string
  /** Switches of MOLDA's beside these, such as the folder of the toolkits that come with it. */
  env?: Record<string, string>
}

/** The environment of a run that has `home` for its home and reads `config`. */
export function runEnv(opts: LaunchOptions, home: string, config: string): Record<string, string> {
  // What the shell the specs run from may have set of MOLDA's own switches, or of the stand-in's, means nothing to a run.
  const outer = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !/^(MOLDA_|FAKE_AGENT_)/.test(entry[0])))
  delete outer.ELECTRON_RENDERER_URL
  return {
    ...outer,
    // The display still answers a run whose home is elsewhere.
    XAUTHORITY: process.env.XAUTHORITY ?? join(homedir(), '.Xauthority'),
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'),
    HISTFILE: '/dev/null',
    MOLDA_TEST: '1',
    ...(opts.unnamedConfig ? {} : { MOLDA_CONFIG: config }),
    MOLDA_AGENT_CMD: opts.agent ? `node ${FAKE_AGENT}` : NO_AGENT,
    ...(opts.project ? { MOLDA_PROJECT: opts.project } : {}),
    ...(opts.profile ? { MOLDA_TEST_PROFILE: opts.profile } : {}),
    ...opts.env
  }
}

/** The window of a run that has just started, once it has drawn. A run whose window can be seen is closed. */
export async function drawn(app: ElectronApplication): Promise<Page> {
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('[data-region]')
    // Every run is held to it: a window on the desktop of whoever runs the specs is a failure.
    const shown = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => win.isVisible() || win.isFocused()).length)
    if (shown !== 0) throw new Error('a window is visible or focused under test')
    return page
  } catch (e) {
    await app.close()
    throw e
  }
}

export async function launch(opts: LaunchOptions = {}): Promise<Launched> {
  const home = tempFolder('home')
  const config = opts.config ?? join(tempFolder('config'), 'config.json')
  const app = await electron.launch({ args: ['.'], cwd: appDir, env: runEnv(opts, home, config) })
  return { app, page: await drawn(app), config, home }
}
