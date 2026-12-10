import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, posix, win32 } from 'node:path'
import { APP, APP_TITLE, envName } from '../shared/app'

// MOLDA's own files, in three roots that each platform has its places for: settings (`configDir`), what MOLDA keeps
// (`userDataDir`) and what may be deleted with no loss (`cacheDir`). Each is a function of the platform, the
// environment and the home alone, so that every platform's answer is tested on any of them. What MOLDA keeps in a
// project is not here: it is in the project's own `.molda/` (`own.ts`).

/** What the paths need of the running app. */
export interface Running {
  packaged(): boolean
  /** A packaged app's resources folder. */
  resources(): string
  /** The app's own folder: from source, the repository's `host/`. */
  appPath(): string
  userData(): string
}

/** Electron is loaded when it is first asked something, so that this module loads where Electron is not running. */
const electron = (): typeof import('electron') => require('electron')

const RUNNING: Running = {
  packaged: () => electron().app.isPackaged,
  resources: () => process.resourcesPath,
  appPath: () => electron().app.getAppPath(),
  userData: () => electron().app.getPath('userData')
}

/** The folder a variable names, when it names one by its whole path; else `fallback`. */
const named = (value: string | undefined, fallback: string, path: typeof posix): string => (value && path.isAbsolute(value) ? value : fallback)

/** One of the XDG folders. The XDG specification has a value that is empty or not absolute ignored. */
const xdg = (value: string | undefined, home: string, ...fallback: string[]): string => posix.join(named(value, posix.join(home, ...fallback), posix), APP.name)

const inLibrary = (home: string, ...under: string[]): string => posix.join(home, 'Library', ...under, APP_TITLE)

/** MOLDA's folder in the Windows application data that roams with the person, or in the one that stays on the machine. */
const inAppData = (env: NodeJS.ProcessEnv, home: string, which: 'Roaming' | 'Local'): string =>
  win32.join(named(which === 'Roaming' ? env.APPDATA : env.LOCALAPPDATA, win32.join(home, 'AppData', which), win32), APP_TITLE)

/** Where the config file is. */
export function configDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  if (platform === 'darwin') return inLibrary(home, 'Application Support')
  if (platform === 'win32') return inAppData(env, home, 'Roaming')
  return xdg(env.XDG_CONFIG_HOME, home, '.config')
}

/**
 * What MOLDA keeps: the toolkits the person added, their environments, and Electron's `userData`. In a run it is
 * Electron that says where that is (`Running.userData`), which under test is the run's own profile.
 */
export function userDataDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  if (platform === 'darwin') return inLibrary(home, 'Application Support')
  if (platform === 'win32') return inAppData(env, home, 'Local')
  return xdg(env.XDG_DATA_HOME, home, '.local', 'share')
}

/** What may be deleted with no loss. */
export function cacheDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  if (platform === 'darwin') return inLibrary(home, 'Caches')
  if (platform === 'win32') return win32.join(inAppData(env, home, 'Local'), 'Cache')
  return xdg(env.XDG_CACHE_HOME, home, '.cache')
}

/** The cache folder a toolkit has for itself (`host.cache`), in `root`, MOLDA's cache folder. Removing a toolkit leaves it. */
export function toolkitCacheDir(id: string, root: string = cacheDir()): string {
  return join(root, 'toolkits', id)
}

/** Where the copies of a toolkit's folder are kept for its engine's container, in `root`, MOLDA's cache folder (`toolkits/container.ts`). */
export function containersDir(id: string, root: string = cacheDir()): string {
  return join(root, 'containers', id)
}

/**
 * MOLDA's cache folder under test, in the run's profile. A folder of its own there: the profile is the data folder too,
 * whose `toolkits/` are the added ones.
 */
export function testCacheDir(profile: string): string {
  return join(profile, 'cache')
}

/**
 * Tells Electron where its folders are, before anything reads one and before the app is ready. `sessionData` is what
 * Chromium keeps (its caches, and the storage of the page): MOLDA's window keeps nothing there, so it is cache. Were
 * the window ever to keep something in the browser's storage or cookies, `sessionData` would have to be with `userData`.
 */
export function placeElectron(app: { setPath(name: 'userData' | 'sessionData' | 'crashDumps', path: string): void }, userData: string, cache: string): void {
  app.setPath('userData', userData)
  app.setPath('sessionData', cache)
  app.setPath('crashDumps', join(cache, 'crashes'))
}

/** Where the agent's own settings are kept, apart from the person's. */
export function agentConfigDir(app: Running = RUNNING): string {
  return join(app.userData(), 'agent')
}

/**
 * The toolkits that come with MOLDA: the repository's `toolkits/`, beside `host/`; a packaged app carries them in its
 * resources. `MOLDA_TOOLKITS` names another folder in either case.
 */
export function builtInToolkitsDir(app: Running = RUNNING): string {
  const named = process.env[envName('TOOLKITS')]
  if (named) return named
  return app.packaged() ? join(app.resources(), 'toolkits') : join(app.appPath(), '..', 'toolkits')
}

/** The toolkits the person added. */
export function installedToolkitsDir(app: Running = RUNNING): string {
  return join(app.userData(), 'toolkits')
}

/**
 * The shelf: the folder of its own, outside any project, where what is kept to use again is. `chosen` is the one the
 * config names (`shelf`), which holds when it is a whole path.
 */
export function shelfDir(chosen?: string, app: Running = RUNNING): string {
  return chosen && isAbsolute(chosen) ? chosen : join(app.userData(), 'shelf')
}

/** The environments the toolkits' engines run in, one for each toolkit. */
export function environmentsDir(app: Running = RUNNING): string {
  return join(app.userData(), 'envs')
}

/** The uv a packaged app carries in its resources, when it is there. From source there is none. */
export function bundledUv(app: Running = RUNNING): string | null {
  if (!app.packaged()) return null
  const uv = join(app.resources(), 'bin', 'uv')
  return existsSync(uv) ? uv : null
}

/**
 * The window's icon, where the desktop takes it from the window (X11; on Wayland the desktop entry's is shown, by the
 * app id): `src/assets/icon.png`. Electron reads no SVG, so it is `src/assets/molda.svg` drawn at 512 px
 * (`rsvg-convert -w 512 -h 512 molda.svg -o icon.png`), to be drawn again when that changes. A packaged app carries a
 * copy in its resources.
 */
export function windowIconFile(app: Running = RUNNING): string {
  return app.packaged() ? join(app.resources(), 'icon.png') : join(app.appPath(), 'src', 'assets', 'icon.png')
}
