// What the Mac package is, read from its files with macOS's own tools: `pnpm package`, then `pnpm -C host test:package`,
// on an Apple silicon Mac. Not in `pnpm test`. Nothing here starts MOLDA. Off a Mac it stands aside: `package.test.ts`
// reads Linux's.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP_TITLE } from './src/shared/app'

const host = import.meta.dirname
const root = resolve(host, '..')
const dist = join(host, 'dist-package')
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const { version } = readJson<{ version: string }>(join(host, 'package.json'))
const artifact = (ext: string): string => join(dist, `MOLDA-${version}-arm64.${ext}`)
const app = join(dist, 'mac-arm64', `${APP_TITLE}.app`)
const resources = join(app, 'Contents', 'Resources')
const locked = Object.keys(readJson<{ toolkits: Record<string, unknown> }>(join(root, 'toolkits.lock.json')).toolkits)
const pins = readJson<{ version: string; platforms: Record<string, { binarySha256: string }> }>(join(root, 'scripts', 'uv.json'))
const mac = process.platform === 'darwin'

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Fails with what codesign said unless the signature of `path` holds. `--deep` looks at all that is nested in it. */
function verified(path: string, ...more: string[]): void {
  const run = spawnSync('codesign', ['--verify', '--strict', '--verbose=2', ...more, path], { encoding: 'utf8' })
  expect(run.status, `codesign of ${path}:\n${run.stderr}`).toBe(0)
}

/** What codesign says of the signature of `path`, which it prints to stderr. */
function signature(path: string): string {
  const run = spawnSync('codesign', ['--display', '--verbose=4', path], { encoding: 'utf8' })
  expect(run.status, run.stderr).toBe(0)
  console.log(`the signature of ${path}:\n${run.stderr}`)
  return run.stderr
}

let work: string

beforeAll(() => {
  if (mac) work = mkdtempSync(join(tmpdir(), 'molda mac package-'))
})

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true })
})

describe.skipIf(!mac)('the Mac files', () => {
  /** The app in a downloaded file is the one that was checked: its signature holds, and its uv is the pin's. */
  function holdsTheApp(folder: string): void {
    const inside = join(folder, `${APP_TITLE}.app`)
    verified(inside, '--deep')
    expect(sha256(join(inside, 'Contents', 'Resources', 'bin', 'uv'))).toBe(pins.platforms['darwin-arm64'].binarySha256)
  }

  it('the zip unpacks to the signed app', () => {
    const out = join(work, 'zip')
    mkdirSync(out)
    execFileSync('ditto', ['-x', '-k', artifact('zip'), out], { timeout: 120_000 })
    holdsTheApp(out)
  }, 300_000)

  it('the dmg mounts, and holds the signed app', () => {
    const at = join(work, 'dmg')
    mkdirSync(at)
    execFileSync('hdiutil', ['attach', artifact('dmg'), '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', at], { timeout: 120_000 })
    try {
      holdsTheApp(at)
    } finally {
      execFileSync('hdiutil', ['detach', at, '-force'], { timeout: 60_000 })
    }
  }, 300_000)
})

describe.skipIf(!mac)('the resources of the app', () => {
  it("Resources/toolkits holds exactly the lock's ids, no example, no test folder", () => {
    expect(locked.length, 'toolkits.lock.json is empty: a package of it carries no toolkit').toBeGreaterThan(0)
    const folder = join(resources, 'toolkits')
    const held = existsSync(folder) ? readdirSync(folder) : []
    expect(held.sort()).toEqual([...locked].sort())
    expect(held).not.toContain('example')
    for (const id of held) {
      expect(existsSync(join(folder, id, 'toolkit.json')), id).toBe(true)
      expect(existsSync(join(folder, id, 'test')), id).toBe(false)
      expect(existsSync(join(folder, id, '.lock-entry.json')), id).toBe(false)
    }
  })

  it("bin/uv holds the bytes of uv.json's pin for Apple silicon, and says its version", () => {
    const uv = join(resources, 'bin', 'uv')
    expect(statSync(uv).mode & 0o111).toBe(0o111)
    expect(sha256(uv)).toBe(pins.platforms['darwin-arm64'].binarySha256)
    expect(execFileSync('lipo', ['-archs', uv], { encoding: 'utf8' }).trim()).toBe('arm64')
    expect(execFileSync(uv, ['--version'], { encoding: 'utf8', timeout: 30_000 })).toContain(`uv ${pins.version}`)
  })

  it("bin/uv's own signature holds by itself, and is its makers'", () => {
    const uv = join(resources, 'bin', 'uv')
    verified(uv)
    expect(signature(uv)).not.toMatch(/^Signature=adhoc$/m)
  })

  it("the icons, the licence and the notice are there", () => {
    expect(readFileSync(join(resources, 'icon.icns'))).toEqual(readFileSync(join(host, 'build', 'icon.icns')))
    // macOS's own reader takes the icns apart.
    const set = join(work, 'molda.iconset')
    execFileSync('iconutil', ['--convert', 'iconset', '--output', set, join(resources, 'icon.icns')])
    expect(readdirSync(set)).toContain('icon_512x512@2x.png')
    expect(readFileSync(join(resources, 'icon.png'))).toEqual(readFileSync(join(host, 'src', 'assets', 'icon.png')))
    for (const name of ['LICENSE', 'NOTICE']) expect(readFileSync(join(resources, name))).toEqual(readFileSync(join(root, name)))
  })
})

describe.skipIf(!mac)('the app', () => {
  it("Info.plist says who it is, its version and the least macOS", () => {
    const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' })) as Record<string, unknown>
    expect(plist).toMatchObject({
      CFBundleIdentifier: 'me.luisg.molda',
      CFBundleName: APP_TITLE,
      CFBundleShortVersionString: version,
      CFBundleVersion: version,
      CFBundleIconFile: 'icon.icns',
      LSApplicationCategoryType: 'public.app-category.developer-tools',
      LSMinimumSystemVersion: '13.0'
    })
    expect(execFileSync('lipo', ['-archs', join(app, 'Contents', 'MacOS', APP_TITLE)], { encoding: 'utf8' }).trim()).toBe('arm64')
  })

  it('is signed ad hoc, with no hardened runtime, and the whole of it verifies', () => {
    verified(app, '--deep')
    const said = signature(app)
    expect(said).toMatch(/^Signature=adhoc$/m)
    expect(said).not.toMatch(/flags=0x[0-9a-f]+\([^)]*runtime/)
  }, 300_000)

  it('no file in the bundle names a path of the computer it was built on', () => {
    const built = Buffer.from(root)
    const files = readdirSync(app, { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
    expect(files.length).toBeGreaterThan(1)
    const naming = files.map((file) => join(file.parentPath, file.name)).filter((path) => readFileSync(path).includes(built))
    expect(naming).toEqual([])
  }, 300_000)
})
