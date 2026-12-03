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
const PROGRAM = '#!/bin/sh\necho "uv 1.2.3"\n'
/** It says the pinned version too, and is another program. */
const IMPOSTOR = '#!/bin/sh\n# not that one\necho "uv 1.2.3"\n'

const scratch = mkdtempSync(join(tmpdir(), 'molda-fetch-uv-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * A root with the script, a pin whose archive holds `packed` as uv and whose binary's hash is `PROGRAM`'s, and, where
 * `there` is given, a uv already in its place. `reachable: false` pins an address that answers with something else.
 */
function root({ packed = PROGRAM, there, reachable = true } = {}) {
  const dir = mkdtempSync(join(scratch, 'root-'))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(SCRIPT, join(dir, 'scripts', 'fetch-uv.mjs'))
  const archive = gzipSync(ustar([{ path: MEMBER, mode: 0o755, data: Buffer.from(packed) }]))
  const url = `data:application/gzip;base64,${(reachable ? archive : Buffer.from('nothing')).toString('base64')}`
  writeFileSync(join(dir, 'scripts', 'uv.json'), JSON.stringify({ version: '1.2.3', url, sha256: sha256(archive), binarySha256: sha256(PROGRAM) }))
  const uv = join(dir, 'host', 'build', 'bin', 'uv')
  if (there !== undefined) {
    mkdirSync(dirname(uv), { recursive: true })
    writeFileSync(uv, there)
    chmodSync(uv, 0o755)
  }
  const run = spawnSync(process.execPath, [join(dir, 'scripts', 'fetch-uv.mjs')], { encoding: 'utf8', timeout: 30_000 })
  return { uv, run }
}

const holds = (uv) => readFileSync(uv, 'utf8')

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
