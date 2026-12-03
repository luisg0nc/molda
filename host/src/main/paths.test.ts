import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentConfigDir, builtInToolkitsDir, bundledUv, cacheDir,configDir, environmentsDir, installedToolkitsDir, placeElectron, type Running, shelfDir, testCacheDir, toolkitCacheDir, userDataDir, windowIconFile } from './paths'

// No Electron runs here: what the paths need of it is handed in.

/** From the repository: `host/` is the app's folder. */
const fromSource: Running = {
  packaged: () => false,
  resources: () => '/srv/electron/resources',
  appPath: () => '/srv/repo/host',
  userData: () => '/srv/data'
}
const packaged: Running = { ...fromSource, packaged: () => true, resources: () => '/opt/app/resources', appPath: () => '/opt/app/resources/app.asar' }

afterEach(() => {
  vi.unstubAllEnvs()
})

/** The three roots as `[config, data, cache]`. */
const roots = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] => [configDir, userDataDir, cacheDir].map((root) => root(platform, env, home))

describe("MOLDA's own folders on Linux", () => {
  const defaults = ['/srv/p/.config/molda', '/srv/p/.local/share/molda', '/srv/p/.cache/molda']

  it('are one each for settings, data and cache, under the home', () => {
    expect(roots('linux', {}, '/srv/p')).toEqual(defaults)
  })

  it('are under the XDG folders that are named', () => {
    const env = { XDG_CONFIG_HOME: '/x/config', XDG_DATA_HOME: '/x/data', XDG_CACHE_HOME: '/x/cache' }
    expect(roots('linux', env, '/srv/p')).toEqual(['/x/config/molda', '/x/data/molda', '/x/cache/molda'])
  })

  it.each(['', 'relative/folder', './x', '~/x'])('are not moved by an XDG value that is empty or not absolute: %j', (value) => {
    expect(roots('linux', { XDG_CONFIG_HOME: value, XDG_DATA_HOME: value, XDG_CACHE_HOME: value }, '/srv/p')).toEqual(defaults)
  })

  it("are so on any other system that is neither macOS nor Windows", () => {
    expect(roots('freebsd', {}, '/srv/p')).toEqual(defaults)
  })
})

describe("MOLDA's own folders on macOS", () => {
  it("are in the Library, settings and data together, by the name a person reads", () => {
    const together = '/mac/p/Library/Application Support/MOLDA'
    expect(roots('darwin', {}, '/mac/p')).toEqual([together, together, '/mac/p/Library/Caches/MOLDA'])
  })

  it('are not moved by XDG values', () => {
    const env = { XDG_CONFIG_HOME: '/x/config', XDG_DATA_HOME: '/x/data', XDG_CACHE_HOME: '/x/cache' }
    expect(roots('darwin', env, '/mac/p')).toEqual(roots('darwin', {}, '/mac/p'))
  })
})

describe("MOLDA's own folders on Windows", () => {
  const home = 'C:\\Users\\p'

  it('keep settings in the roaming data, and data and cache in the local', () => {
    const env = { APPDATA: 'D:\\Roaming', LOCALAPPDATA: 'D:\\Local' }
    expect(roots('win32', env, home)).toEqual(['D:\\Roaming\\MOLDA', 'D:\\Local\\MOLDA', 'D:\\Local\\MOLDA\\Cache'])
  })

  it.each([undefined, '', 'relative\\folder'])('are under the home where APPDATA and LOCALAPPDATA say %j', (value) => {
    expect(roots('win32', { APPDATA: value, LOCALAPPDATA: value }, home)).toEqual([
      'C:\\Users\\p\\AppData\\Roaming\\MOLDA',
      'C:\\Users\\p\\AppData\\Local\\MOLDA',
      'C:\\Users\\p\\AppData\\Local\\MOLDA\\Cache'
    ])
  })
})

describe('with nothing said, the folders', () => {
  it("are those of this system, this environment and this person's home", () => {
    vi.stubEnv('XDG_CONFIG_HOME', '/x/config')
    vi.stubEnv('XDG_DATA_HOME', '/x/data')
    vi.stubEnv('XDG_CACHE_HOME', undefined)
    expect([configDir(), userDataDir(), cacheDir()]).toEqual(roots(process.platform, process.env, homedir()))
  })
})

describe("the shelf's folder", () => {
  it("is in the data folder Electron gives, unless the config names another by its whole path", () => {
    expect(shelfDir(undefined, fromSource)).toBe(join('/srv/data', 'shelf'))
    expect(shelfDir('/srv/elsewhere', fromSource)).toBe('/srv/elsewhere')
    expect(shelfDir('relative', fromSource)).toBe(join('/srv/data', 'shelf'))
  })
})

describe('where Electron keeps its own', () => {
  it("is the data folder for what it is asked to keep, and the cache folder for Chromium's session and the crash dumps", () => {
    const placed: string[][] = []
    placeElectron({ setPath: (name, path) => placed.push([name, path]) }, '/srv/data', '/srv/cache')
    expect(placed).toEqual([
      ['userData', '/srv/data'],
      ['sessionData', '/srv/cache'],
      ['crashDumps', join('/srv/cache', 'crashes')]
    ])
  })
})

describe('what is kept in the user data', () => {
  it('is in the folder Electron gives, one folder for each of the three', () => {
    expect(agentConfigDir(fromSource)).toBe(join('/srv/data', 'agent'))
    expect(installedToolkitsDir(fromSource)).toBe(join('/srv/data', 'toolkits'))
    expect(environmentsDir(fromSource)).toBe(join('/srv/data', 'envs'))
  })
})

describe("a toolkit's cache folder", () => {
  it('is in the cache folder, under toolkits/ and by its id', () => {
    vi.stubEnv('XDG_CACHE_HOME', '/x/cache')
    expect(toolkitCacheDir('kit', cacheDir('linux', {}, '/srv/p'))).toBe(join('/srv/p/.cache/molda', 'toolkits', 'kit'))
    expect(toolkitCacheDir('kit', '/srv/cache')).toBe(join('/srv/cache', 'toolkits', 'kit'))
  })

  it('is apart from the toolkits the person added and from their environments, so that removing one leaves it', () => {
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      expect(toolkitCacheDir('kit', cacheDir(platform, {}, '/srv/p')).startsWith(userDataDir(platform, {}, '/srv/p') + '/toolkits')).toBe(false)
    }
  })

  it("under test is in the run's profile, which holds the data and the cache together, and apart there too", () => {
    const inProfile = toolkitCacheDir('kit', testCacheDir('/srv/data'))
    expect(inProfile).toBe(join('/srv/data', 'cache', 'toolkits', 'kit'))
    expect(inProfile).not.toBe(join(installedToolkitsDir(fromSource), 'kit'))
  })
})

describe('the built-in toolkits', () => {
  it("are the repository's toolkits/, beside host/, when run from source", () => {
    vi.stubEnv('MOLDA_TOOLKITS', undefined)
    expect(builtInToolkitsDir(fromSource)).toBe(join('/srv/repo', 'toolkits'))
  })

  it('are in the resources of a packaged app', () => {
    vi.stubEnv('MOLDA_TOOLKITS', undefined)
    expect(builtInToolkitsDir(packaged)).toBe(join('/opt/app/resources', 'toolkits'))
  })

  it('are where MOLDA_TOOLKITS says, packaged or not, with nothing asked of Electron', () => {
    vi.stubEnv('MOLDA_TOOLKITS', '/tmp/x')
    expect(builtInToolkitsDir()).toBe('/tmp/x')
    expect(builtInToolkitsDir(packaged)).toBe('/tmp/x')
  })

  it('are not moved by an empty MOLDA_TOOLKITS', () => {
    vi.stubEnv('MOLDA_TOOLKITS', '')
    expect(builtInToolkitsDir(fromSource)).toBe(join('/srv/repo', 'toolkits'))
  })
})

describe('the uv that comes with the app', () => {
  it('is the one in the resources of a packaged app, when it is there', () => {
    const resources = mkdtempSync(join(tmpdir(), 'molda-resources-'))
    try {
      const own: Running = { ...packaged, resources: () => resources }
      expect(bundledUv(own)).toBeNull()
      mkdirSync(join(resources, 'bin'))
      writeFileSync(join(resources, 'bin', 'uv'), '')
      expect(bundledUv(own)).toBe(join(resources, 'bin', 'uv'))
      // From source there is none: uv is the computer's own.
      expect(bundledUv({ ...own, packaged: () => false })).toBeNull()
    } finally {
      rmSync(resources, { recursive: true, force: true })
    }
  })
})

describe("the window's icon", () => {
  it("is the one in the app's own assets, or the packaged app's copy", () => {
    expect(windowIconFile(fromSource)).toBe(join('/srv/repo/host', 'src', 'assets', 'icon.png'))
    expect(windowIconFile(packaged)).toBe(join('/opt/app/resources', 'icon.png'))
  })

  it('is there, from source: a 512 px square PNG, since Electron reads no SVG', () => {
    const png = readFileSync(windowIconFile({ ...fromSource, appPath: () => resolve(__dirname, '../..') }))
    expect(png.subarray(0, 8)).toEqual(Buffer.from('89504e470d0a1a0a', 'hex'))
    // The header chunk comes first: the width and the height.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512])
  })
})
