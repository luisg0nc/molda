// `molda-pack`, run on a toolkit made in a temporary folder.

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, test } from 'vitest'

const BIN = join(resolve(__dirname), 'molda-pack.mjs')
const scratch = mkdtempSync(join(tmpdir(), 'molda-pack-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const MANIFEST = {
  id: 'sample',
  name: 'Sample',
  version: '1.2.3',
  main: 'dist/main.js',
  ui: 'dist/ui.js',
  skill: 'skill',
  agents: 'agents',
  icon: { light: 'icons/sample.svg', small: { light: 'icons/sample-16.svg' } }
}

/** What the archive of the fixture holds, after its top folder, in the archive's order. */
const PACKED = [
  'LICENSE', 'NOTICE', 'README.md', 'agents/', 'agents/one.md', 'dist/', 'dist/chunks/', 'dist/chunks/a.js',
  'dist/main.js', 'dist/ui.js', 'engine/', 'engine/pyproject.toml', 'engine/run.sh', 'engine/src/', 'engine/src/app.py',
  'engine/src/tests/', 'engine/src/tests/kept.py', 'engine/uv.lock', 'icons/', 'icons/sample-16.svg',
  'icons/sample.svg', 'manual/', 'manual/index.md', 'skill/', 'skill/one/', 'skill/one/SKILL.md', 'toolkit.json'
]

/** What is in the fixture's folder and in no archive of it. */
const LEFT_OUT = [
  'package.json', 'build.mjs', 'main/index.ts', 'icons/unused.svg', 'node_modules/dep/index.js',
  'engine/tests/test_app.py', 'engine/.venv/pyvenv.cfg', 'engine/__pycache__/x.pyc', 'engine/src/__pycache__/app.pyc',
  'engine/src/app.pyc', 'engine/.pytest_cache/v', 'engine/.ruff_cache/v', 'engine/.mypy_cache/v'
]

const TESTS = ['test/fake-engine.mjs', 'test/fixtures/one.json']

let made = 0
function put(root: string, path: string, text = `${path}\n`): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

/** A toolkit's folder, with its manifest changed by `manifest`. */
function toolkit(manifest: Record<string, unknown> = {}): string {
  const root = join(scratch, `toolkit-${++made}`)
  put(root, 'toolkit.json', JSON.stringify({ ...MANIFEST, ...manifest }))
  for (const path of [...PACKED.filter((p) => !p.endsWith('/') && p !== 'toolkit.json'), ...LEFT_OUT, ...TESTS]) put(root, path)
  chmodSync(join(root, 'engine/run.sh'), 0o744)
  chmodSync(join(root, 'engine/uv.lock'), 0o600)
  // A link where nothing is packed is no matter, as in a real environment and a real node_modules.
  symlinkSync('/usr/bin/env', join(root, 'engine/.venv/python'))
  symlinkSync('../..', join(root, 'node_modules/up'))
  return root
}

const outFolder = (): string => join(scratch, `out-${++made}`)

function pack(root: string, ...args: string[]) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: 'utf8' })
}

interface Header {
  path: string
  mode: number
  uid: number
  gid: number
  size: number
  mtime: number
  type: string
  magic: string
  uname: string
  gname: string
  data: Buffer
}

/** Reads a ustar with no help from what wrote it. */
function headers(file: string): Header[] {
  const tar = gunzipSync(readFileSync(file))
  expect(tar.length % 512).toBe(0)
  const found: Header[] = []
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const block = tar.subarray(at, at + 512)
    const text = (from: number, length: number) => block.subarray(from, from + length).toString('utf8').replace(/\0.*$/s, '')
    const octal = (from: number, length: number) => parseInt(text(from, length).trim(), 8)
    const spaced = Buffer.from(block)
    spaced.fill(' ', 148, 156)
    expect(octal(148, 8)).toBe(spaced.reduce((sum, byte) => sum + byte, 0))
    const prefix = text(345, 155)
    const size = octal(124, 12)
    found.push({
      path: prefix ? `${prefix}/${text(0, 100)}` : text(0, 100),
      mode: octal(100, 8),
      uid: octal(108, 8),
      gid: octal(116, 8),
      size,
      mtime: octal(136, 12),
      type: text(156, 1),
      magic: block.subarray(257, 265).toString('latin1'),
      uname: text(265, 32),
      gname: text(297, 32),
      data: tar.subarray(at + 512, at + 512 + size)
    })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return found
}

/** Packs `root` and reads the one archive. */
function packed(root: string, name = 'sample-1.2.3.tgz', ...args: string[]): Header[] {
  const out = outFolder()
  const run = pack(root, '--out', out, ...args)
  expect(run.stderr).toBe('')
  expect(run.status).toBe(0)
  return headers(join(out, name))
}

/** A refused pack says why in one line, fails, and writes nothing. */
function refusal(root: string, ...args: string[]): string {
  const out = outFolder()
  mkdirSync(out)
  const run = pack(root, '--out', out, ...args)
  expect(run.status).toBe(1)
  expect(run.stdout).toBe('')
  expect(readdirSync(out)).toEqual([])
  expect(run.stderr.trimEnd().split('\n')).toHaveLength(1)
  return run.stderr
}

test('two packs of one tree in one process are the same bytes', async () => {
  const { pack: packInProcess } = (await import('./molda-pack.mjs')) as {
    pack(folder: string, options: { out: string; test?: boolean }): Array<{ file: string }>
  }
  const root = toolkit()
  const [first, second] = [outFolder(), outFolder()].map((out) => packInProcess(root, { out, test: true }))
  expect(first).toHaveLength(2)
  for (const [i, one] of first!.entries()) expect(readFileSync(one.file).equals(readFileSync(second![i]!.file))).toBe(true)
  // The gzip header's mtime.
  expect(readFileSync(first![0]!.file).readUInt32LE(4)).toBe(0)
})

test('the archive holds one top folder named by the id', () => {
  const entries = packed(toolkit())
  expect(entries[0]!.path).toBe('sample/')
  expect(entries.filter((e) => !e.path.startsWith('sample/'))).toEqual([])
})

test('it holds dist, engine without tests and .venv, the skill, the agents, the icon files, LICENSE', () => {
  const entries = packed(toolkit())
  expect(entries.map((e) => e.path)).toEqual(['sample/', ...PACKED.map((path) => `sample/${path}`)])
  expect(entries.find((e) => e.path === 'sample/dist/chunks/a.js')!.data.toString()).toBe('dist/chunks/a.js\n')
})

test('each entry is a plain ustar file or folder with the fixed modes, owner and time', () => {
  for (const e of packed(toolkit())) {
    const folder = e.path.endsWith('/')
    expect([e.path, e.type, e.mode]).toEqual([e.path, folder ? '5' : '0', folder || e.path === 'sample/engine/run.sh' ? 0o755 : 0o644])
    expect([e.uid, e.gid, e.uname, e.gname, e.mtime, e.magic]).toEqual([0, 0, '', '', 315532800, 'ustar\x0000'])
  }
})

test('what a toolkit does not have is not asked of it', () => {
  const root = toolkit({ ui: undefined, skill: undefined, agents: undefined, icon: undefined })
  for (const path of ['engine', 'manual', 'LICENSE', 'NOTICE', 'README.md', 'agents', 'skill', 'icons']) {
    rmSync(join(root, path), { recursive: true })
  }
  expect(packed(root).map((e) => e.path)).toEqual(
    ['', 'dist/', 'dist/chunks/', 'dist/chunks/a.js', 'dist/main.js', 'dist/ui.js', 'toolkit.json'].map((p) => `sample/${p}`)
  )
})

test('what stays behind of engine/ stays behind when it is a link too', () => {
  const root = toolkit()
  for (const path of ['engine/.venv', 'engine/tests']) {
    rmSync(join(root, path), { recursive: true })
    symlinkSync(scratch, join(root, path))
  }
  expect(packed(root).map((e) => e.path)).toEqual(['sample/', ...PACKED.map((path) => `sample/${path}`)])
})

test('a file two parts of the manifest reach is packed once', () => {
  const root = toolkit({ icon: { light: 'skill/one/SKILL.md', small: { light: './dist/ui.js' } }, agents: './agents/' })
  const paths = packed(root).map((e) => e.path)
  expect(paths).toEqual([...new Set(paths)])
  expect(paths).toContain('sample/agents/one.md')
})

describe('a link anywhere refuses the pack and names it', () => {
  test.each(['dist/chunks/link.js', 'engine/src/link.py', 'skill/one/link.md', 'manual/link.md'])('%s', (path) => {
    const root = toolkit()
    // To a file inside the toolkit, which is a link all the same.
    symlinkSync(join(root, 'toolkit.json'), join(root, path))
    expect(refusal(root)).toContain(`${path} is a link`)
  })

  test.each([['dist', 'dist'], ['LICENSE', 'LICENSE'], ['icons', 'icons'], ['toolkit.json', 'toolkit.json']])('%s itself', (path, named) => {
    const root = toolkit()
    const away = join(scratch, `away-${++made}`)
    execFileSync('mv', [join(root, path), away])
    symlinkSync(away, join(root, path))
    expect(refusal(root)).toContain(`${named} is a link`)
  })

  test('in test/, with --test, and neither archive is written', () => {
    const root = toolkit()
    symlinkSync('nowhere', join(root, 'test/link'))
    expect(refusal(root, '--test')).toContain('test/link is a link')
  })
})

describe('a path plain ustar cannot hold refuses the pack', () => {
  test('a 120-byte file name with no / to split at', () => {
    const root = toolkit()
    const name = 'n'.repeat(120)
    put(root, `dist/${name}`)
    expect(refusal(root)).toContain(`dist/${name}`)
  })

  test('a path whose split leaves a prefix over 155 bytes', () => {
    const root = toolkit()
    // The one `/` that leaves a name of 100 bytes or fewer is the last, and before it are more than 155.
    const path = `dist/${'a'.repeat(80)}/${'b'.repeat(80)}/${'c'.repeat(60)}`
    put(root, path)
    expect(refusal(root)).toContain(path)
  })

  test('a long path that does split is packed whole', () => {
    const root = toolkit()
    const path = `dist/${'a'.repeat(90)}/${'b'.repeat(90)}`
    put(root, path)
    expect(packed(root).map((e) => e.path)).toContain(`sample/${path}`)
  })

  test('bytes are counted, not characters', () => {
    const root = toolkit()
    put(root, `dist/${'é'.repeat(51)}`)
    refusal(root)
  })
})

test('a path over 240 bytes after the top folder refuses the pack', () => {
  const root = toolkit()
  // 241 bytes, which ustar itself could hold after the top folder: 7 + 148 and 98.
  const path = `dist/${'a'.repeat(70)}/${'b'.repeat(70)}/${'c'.repeat(94)}`
  expect(Buffer.byteLength(path)).toBe(241)
  put(root, path)
  expect(refusal(root)).toContain('240 bytes')
})

test('a path over 32 folders deep refuses the pack, and one of 32 does not', () => {
  const deep = (folders: number) => `dist/${'d/'.repeat(folders - 1)}f`
  const fits = toolkit()
  put(fits, deep(32))
  expect(packed(fits).map((e) => e.path)).toContain(`sample/${deep(32)}`)
  const root = toolkit()
  put(root, deep(33))
  expect(refusal(root)).toContain('32 folders')
})

test('a backslash in a name refuses the pack', () => {
  const root = toolkit()
  put(root, 'dist/a\\b')
  expect(refusal(root)).toContain('backslash')
})

test('more than 5000 entries refuses the pack', () => {
  const root = toolkit()
  for (let i = 0; i < 5000; i++) writeFileSync(join(root, `dist/f${i}`), '')
  expect(refusal(root)).toContain('5000')
})

test('more than 200 MB refuses the pack', () => {
  const root = toolkit()
  put(root, 'dist/big', '')
  // A sparse file: its size alone is what is refused, before it is read.
  execFileSync('truncate', ['-s', String(200 * 1024 * 1024 + 1), join(root, 'dist/big')])
  expect(refusal(root)).toContain('200 MB')
})

test('a toolkit.json whose main is not in dist refuses the pack', () => {
  expect(refusal(toolkit({ main: 'main/index.ts' }))).toContain('main')
  expect(refusal(toolkit({ main: 'dist/gone.js' }))).toContain('dist/gone.js')
  expect(refusal(toolkit({ main: 'dist/../main/index.ts' }))).toContain('main')
  expect(refusal(toolkit({ main: 'dist/chunks' }))).toContain('main')
  expect(refusal(toolkit({ ui: 'build.mjs' }))).toContain('ui')
})

test.each([
  ['no id', { id: undefined }, 'id'],
  ['an id that leads elsewhere', { id: '../x' }, 'id'],
  ['no version', { version: undefined }, 'version'],
  ['a version that is a path', { version: '1.0.0/../..' }, 'version'],
  ['a skill folder that is not there', { skill: 'skills' }, 'skills'],
  ['a skill that is the whole folder', { skill: '.' }, 'skill'],
  ['an agents folder outside', { agents: '../agents' }, 'agents'],
  ['an agents that is a file', { agents: 'LICENSE' }, 'agents'],
  ['an icon that is not there', { icon: { light: 'icons/gone.svg' } }, 'icons/gone.svg'],
  ['an absolute icon', { icon: { light: '/etc/hostname' } }, 'icon.light']
])('%s refuses the pack', (_what, manifest, said) => {
  expect(refusal(toolkit(manifest))).toContain(said)
})

test('a folder with no toolkit.json, or one that is not JSON, refuses the pack', () => {
  const root = toolkit()
  writeFileSync(join(root, 'toolkit.json'), '{')
  expect(refusal(root)).toContain('not JSON')
  rmSync(join(root, 'toolkit.json'))
  expect(refusal(root)).toContain('toolkit.json')
})

test('--test packs test/ alone', () => {
  const out = outFolder()
  const root = toolkit()
  const run = pack(root, '--out', out, '--test')
  expect(run.status).toBe(0)
  expect(readdirSync(out).sort()).toEqual(['sample-1.2.3.test.tgz', 'sample-1.2.3.tgz'])
  expect(headers(join(out, 'sample-1.2.3.test.tgz')).map((e) => e.path)).toEqual(
    ['', 'test/', 'test/fake-engine.mjs', 'test/fixtures/', 'test/fixtures/one.json'].map((p) => `sample/${p}`)
  )
  expect(headers(join(out, 'sample-1.2.3.tgz')).filter((e) => e.path.startsWith('sample/test'))).toEqual([])
})

test('--test with no test/ refuses, and neither archive is written', () => {
  const root = toolkit()
  rmSync(join(root, 'test'), { recursive: true })
  expect(refusal(root, '--test')).toContain('test')
})

test("prints each file's name, size and SHA-256, into its own folder by default", () => {
  const root = toolkit()
  const run = pack(root, '--test')
  expect(run.status).toBe(0)
  const lines = ['sample-1.2.3.tgz', 'sample-1.2.3.test.tgz'].map((name) => {
    const bytes = readFileSync(join(root, name))
    return `${name}  ${bytes.length} bytes  sha256 ${createHash('sha256').update(bytes).digest('hex')}`
  })
  expect(run.stdout).toBe(`${lines.join('\n')}\n`)
})

test('a relative --out is from the toolkit\'s folder, and what is there is replaced', () => {
  const root = toolkit()
  put(root, 'release/sample-1.2.3.tgz', 'old')
  expect(pack(root, '--out', 'release').status).toBe(0)
  expect(readdirSync(join(root, 'release'))).toEqual(['sample-1.2.3.tgz'])
  expect(headers(join(root, 'release/sample-1.2.3.tgz'))[0]!.path).toBe('sample/')
})

test.each([[['--what']], [['--out']], [['extra']]])('an argument it does not know (%j) refuses with how it is used', (args) => {
  const run = pack(toolkit(), ...args)
  expect(run.status).toBe(1)
  expect(run.stderr).toContain('molda-pack [--out <dir>] [--test]')
})

test('runs through a link to it, as a package manager puts it in node_modules/.bin', () => {
  const link = join(scratch, 'molda-pack')
  symlinkSync(BIN, link)
  const out = outFolder()
  const run = spawnSync(link, ['--out', out], { cwd: toolkit(), encoding: 'utf8' })
  expect(run.stderr).toBe('')
  expect(readdirSync(out)).toEqual(['sample-1.2.3.tgz'])
})

test.skipIf(spawnSync('tar', ['--version']).status !== 0)('GNU tar lists it', () => {
  const root = toolkit()
  put(root, `dist/${'a'.repeat(90)}/${'b'.repeat(90)}`)
  const out = outFolder()
  expect(pack(root, '--out', out).status).toBe(0)
  const file = join(out, 'sample-1.2.3.tgz')
  const run = spawnSync('tar', ['-tzf', file], { encoding: 'utf8' })
  expect(run.stderr).toBe('')
  expect(run.stdout.split('\n').filter(Boolean)).toEqual(headers(file).map((e) => e.path))
})
