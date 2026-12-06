// The fetch of uv, run as it is run, from a copy in a temporary folder. Its pin's address is a `data:` one, so no request
// leaves the computer, and what stands in for uv is a shell script that is never run here.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { ustar } from '../sdk/bin/tar.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'fetch-uv.mjs')
const MEMBER = 'uv-x86_64-unknown-linux-musl/uv'
const MAC_MEMBER = 'uv-aarch64-apple-darwin/uv'
const PROGRAM = '#!/bin/sh\necho "uv 1.2.3"\n'
const MAC_PROGRAM = '#!/bin/sh\n# the one for a Mac\necho "uv 1.2.3"\n'
/** It says the pinned version too, and is another program. */
const IMPOSTOR = '#!/bin/sh\n# not that one\necho "uv 1.2.3"\n'

const scratch = mkdtempSync(join(tmpdir(), 'molda-fetch-uv-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** One platform's pin: an archive that holds `packed` at `member`, and the hash of `program` for its binary. */
function pinOf(member, program, packed, reachable) {
  const archive = gzipSync(ustar([{ path: member, mode: 0o755, data: Buffer.from(packed) }]))
  const url = `data:application/gzip;base64,${(reachable ? archive : Buffer.from('nothing')).toString('base64')}`
  return { url, sha256: sha256(archive), binarySha256: sha256(program) }
}

/**
 * A root with the script, a pin for each platform whose Linux archive holds `packed` as uv and whose binary's hash is
 * `PROGRAM`'s, and, where `there` is given, a uv already in its place. `reachable: false` pins an address that answers
 * with something else. The script is run as on `platform`-`arch`, whatever computer runs the test.
 */
function root({ packed = PROGRAM, there, reachable = true, platform = 'linux', arch = 'x64' } = {}) {
  const dir = mkdtempSync(join(scratch, 'root-'))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(SCRIPT, join(dir, 'scripts', 'fetch-uv.mjs'))
  const platforms = {
    'linux-x64': pinOf(MEMBER, PROGRAM, packed, reachable),
    'darwin-arm64': pinOf(MAC_MEMBER, MAC_PROGRAM, MAC_PROGRAM, reachable)
  }
  writeFileSync(join(dir, 'scripts', 'uv.json'), JSON.stringify({ version: '1.2.3', platforms }))
  const uv = join(dir, 'host', 'build', 'bin', 'uv')
  if (there !== undefined) {
    mkdirSync(dirname(uv), { recursive: true })
    writeFileSync(uv, there)
    chmodSync(uv, 0o755)
  }
  const as = `Object.defineProperty(process,'platform',{value:'${platform}'});Object.defineProperty(process,'arch',{value:'${arch}'})`
  const args = ['--import', `data:text/javascript,${encodeURIComponent(as)}`, join(dir, 'scripts', 'fetch-uv.mjs')]
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30_000 })
  return { uv, run }
}

const holds = (uv) => readFileSync(uv, 'utf8')

test("the Linux pin's url and both hashes are byte for byte what they were", () => {
  const { platforms } = JSON.parse(readFileSync(new URL('./uv.json', import.meta.url), 'utf8'))
  assert.deepEqual(platforms['linux-x64'], {
    url: 'https://github.com/astral-sh/uv/releases/download/0.13.10/uv-x86_64-unknown-linux-musl.tar.gz',
    sha256: '5597970380083a340b7983af05a84824b4db1c62b7059c796935b7fd6dc95fd2',
    binarySha256: '5e6321edc3a35a1b43abc599e3cd9a2de24f192a3b2ace054990ef5e35af0aa8'
  })
})

test('fetch-uv picks darwin-arm64 on a Mac', () => {
  const { uv, run } = root({ platform: 'darwin', arch: 'arm64' })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(holds(uv), MAC_PROGRAM)
})

test('an unknown platform is refused in words', () => {
  for (const [platform, arch] of [['darwin', 'x64'], ['linux', 'arm64'], ['win32', 'x64']]) {
    const { uv, run } = root({ platform, arch, there: PROGRAM })
    assert.equal(run.status, 1)
    assert.equal(run.stderr, `fetch-uv: uv.json pins no uv for ${platform}-${arch}, only for linux-x64 and darwin-arm64. Nothing was kept.\n`)
    assert.equal(existsSync(uv), false)
  }
})

test('puts the pinned program in its place, to be run', () => {
  const { uv, run } = root()
  assert.equal(run.status, 0, run.stderr)
  assert.equal(holds(uv), PROGRAM)
  assert.equal(statSync(uv).mode & 0o111, 0o111)
})

test('downloads nothing when the one there is the pinned program', () => {
  const { uv, run } = root({ there: PROGRAM, reachable: false })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /nothing was downloaded/)
  assert.equal(holds(uv), PROGRAM)
})

test('fetches again over one that says the pinned version and is another program', () => {
  const { uv, run } = root({ there: IMPOSTOR })
  assert.equal(run.status, 0, run.stderr)
  assert.equal(holds(uv), PROGRAM)
})

test('keeps no program whose hash is not the pinned one, neither the one fetched nor the one that was there', () => {
  const { uv, run } = root({ packed: IMPOSTOR, there: IMPOSTOR })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /binarySha256.*Nothing was kept|Nothing was kept/)
  assert.equal(existsSync(uv), false)
})
