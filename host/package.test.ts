// What the Linux package is, read from its files: `pnpm package`, then `pnpm -C host test:package`. Not in `pnpm test`.
// Nothing here starts MOLDA or opens a window: the AppImage is only asked to unpack its desktop file, with no display
// to draw on. Off Linux it stands aside: `package.mac.test.ts` reads the Mac's.
import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WM_CLASS } from './src/shared/app'

const host = import.meta.dirname
const root = resolve(host, '..')
const dist = join(host, 'dist-package')
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const manifest = readJson<{ version: string; description: string; desktopName?: string }>(join(host, 'package.json'))
const artifact = (ext: string): string => join(dist, `MOLDA-${manifest.version}-x86_64.${ext}`)
const resources = join(dist, 'linux-unpacked', 'resources')
const locked = Object.keys(readJson<{ toolkits: Record<string, unknown> }>(join(root, 'toolkits.lock.json')).toolkits)
const linux = process.platform === 'linux'

/** The keys of a desktop file's `[Desktop Entry]`. */
function entry(text: string): Record<string, string> {
  const keys: Record<string, string> = {}
  let inEntry = false
  for (const line of text.split('\n')) {
    if (line.startsWith('[')) inEntry = line === '[Desktop Entry]'
    else if (inEntry && !line.startsWith('#') && line.includes('=')) keys[line.slice(0, line.indexOf('='))] = line.slice(line.indexOf('=') + 1)
  }
  return keys
}

let work: string
let appImage: Record<string, string>
let tarEntries: string[]
let tarDesktop: Record<string, string>

beforeAll(() => {
  if (!linux) return
  work = mkdtempSync(join(tmpdir(), 'molda-package-test-'))
  // The AppImage's runtime unpacks and leaves; were it ever to start the app instead, there is no display for it.
  const env = { ...process.env, DISPLAY: '', WAYLAND_DISPLAY: '' }
  execFileSync(artifact('AppImage'), ['--appimage-extract', '*.desktop'], { cwd: work, env, timeout: 60_000, stdio: 'ignore' })
  const names = readdirSync(join(work, 'squashfs-root')).filter((name) => name.endsWith('.desktop'))
  expect(names).toEqual(['molda.desktop'])
  appImage = entry(readFileSync(join(work, 'squashfs-root', names[0]), 'utf8'))

  tarEntries = execFileSync('tar', ['-tzf', artifact('tar.gz')], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n')
  const inTar = tarEntries.find((name) => /^[^/]+\/molda\.desktop$/.test(name))
  tarDesktop = inTar ? entry(execFileSync('tar', ['-xzOf', artifact('tar.gz'), inTar], { encoding: 'utf8' })) : {}
}, 120_000)

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true })
})

describe.skipIf(!linux)('the desktop files', () => {
  it("the AppImage's desktop file says StartupWMClass=molda", () => {
    expect(appImage.StartupWMClass).toBe('molda')
    expect(appImage.Name).toBe('MOLDA')
    expect(appImage.Comment).toBe(manifest.description)
    expect(appImage.Categories).toBe('Development;Engineering;')
  })

  it("the AppImage's desktop file leaves Chromium's sandbox on", () => {
    expect(appImage.Exec).toBe('AppRun %U')
  })

  it('the tar.gz holds molda.desktop with the same class', () => {
    const [top] = tarEntries[0].split('/')
    expect(tarEntries).toContain(`${top}/molda`)
    expect(tarEntries).toContain(`${top}/molda.desktop`)
    expect(tarDesktop.StartupWMClass).toBe(appImage.StartupWMClass)
    expect(tarDesktop.Name).toBe(appImage.Name)
    expect(tarDesktop.Comment).toBe(appImage.Comment)
    expect(tarDesktop.Categories).toBe(appImage.Categories)
  })

  it('both equal WM_CLASS', () => {
    expect([appImage.StartupWMClass, tarDesktop.StartupWMClass]).toEqual([WM_CLASS, WM_CLASS])
  })

  it("host/package.json's desktopName is molda.desktop", () => {
    expect(manifest.desktopName).toBe('molda.desktop')
    expect(manifest.desktopName).toBe(`${WM_CLASS}.desktop`)
  })
})

describe.skipIf(!linux)("the AppImage's runtime", () => {
  // The program at the head of the AppImage, which mounts the rest. With no dynamic loader it is linked statically, so
  // it asks the computer for no library, libfuse2 among them.
  it('is linked statically', () => {
    const head = Buffer.alloc(64 * 1024)
    const file = openSync(artifact('AppImage'), 'r')
    try {
      readSync(file, head, 0, head.length, 0)
    } finally {
      closeSync(file)
    }
    expect(head.subarray(0, 4).toString('latin1')).toBe('\x7fELF')
    // 64-bit ELF: where the program headers are, how long each is and how many there are; each starts with its type.
    const [at, size, count] = [Number(head.readBigUInt64LE(0x20)), head.readUInt16LE(0x36), head.readUInt16LE(0x38)]
    const types = Array.from({ length: count }, (_, i) => head.readUInt32LE(at + i * size))
    expect(types.length).toBeGreaterThan(0)
    const INTERPRETER = 3
    expect(types).not.toContain(INTERPRETER)
  })
})

describe.skipIf(!linux)('the resources', () => {
  it("resources/toolkits holds exactly the lock's ids, no example, no test folder", () => {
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

  it('the config takes each id of a lock, without its test folder', async () => {
    const config = (await import(pathToFileURL(join(host, 'electron-builder.config.mjs')).href)) as {
      toolkitResources(ids: string[]): unknown[]
    }
    expect(config.toolkitResources(['one', 'two'])).toEqual(
      ['one', 'two'].map((id) => ({ from: `../toolkits/${id}`, to: `toolkits/${id}`, filter: ['**/*', '!test/**', '!.lock-entry.json'] }))
    )
  })

  it('resources/bin/uv is executable and says the version of scripts/uv.json', () => {
    const uv = join(resources, 'bin', 'uv')
    expect(statSync(uv).mode & 0o111).toBe(0o111)
    const { version } = readJson<{ version: string }>(join(root, 'scripts', 'uv.json'))
    expect(execFileSync(uv, ['--version'], { encoding: 'utf8', timeout: 10_000 })).toContain(`uv ${version}`)
  })

  it("the window's icon, the licence and the notice are there", () => {
    expect(readFileSync(join(resources, 'icon.png'))).toEqual(readFileSync(join(host, 'src', 'assets', 'icon.png')))
    for (const name of ['LICENSE', 'NOTICE']) expect(readFileSync(join(resources, name))).toEqual(readFileSync(join(root, name)))
  })

  it('no file in the package names a path of the computer it was built on', () => {
    const built = Buffer.from(root)
    const files = readdirSync(resources, { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
    expect(files.length).toBeGreaterThan(1)
    const naming = files.map((file) => join(file.parentPath, file.name)).filter((path) => readFileSync(path).includes(built))
    expect(naming).toEqual([])
  })
})
