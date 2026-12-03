// The making of a toolkit's lock, with a stand-in for pnpm and a release of the SDK that does not exist. No test here
// installs anything or asks the network for anything.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { redact, toolkitLock } from './toolkit-lock.mjs'

const SCRIPT = fileURLToPath(new URL('toolkit-lock.mjs', import.meta.url))

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'molda-lock-test-'))
  made.push(dir)
  return dir
}

const addressOf = (version) => `https://github.com/luisg0nc/molda/releases/download/sdk-v${version}/molda-sdk-${version}.tgz`
const ADDRESS = addressOf('9.9.9')
const INTEGRITY = 'sha512-c3RhbmQtaW4='
const SIGNED = 'https://release-assets.githubusercontent.com/github-production-release-asset/1/ab?sig=secret'

const lockOf = (ref = ADDRESS, resolution = `{integrity: ${INTEGRITY}, tarball: ${ref}}`) => `lockfileVersion: '9.0'

packages:

  '@molda/sdk@${ref}':
    resolution: ${resolution}
    version: 9.9.9

snapshots:

  '@molda/sdk@${ref}': {}
`

/** A toolkit's own repository, as it is before it has a lock. */
function repository({ named = ADDRESS, pnpm, files = {} } = {}) {
  const folder = join(temp(), 'repo')
  mkdirSync(join(folder, '.git'), { recursive: true })
  mkdirSync(join(folder, 'node_modules'))
  const manifest = { name: 'molda-toolkit-sample', pnpm, devDependencies: named === null ? {} : { '@molda/sdk': named } }
  writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest))
  writeFileSync(join(folder, 'toolkit.json'), JSON.stringify({ id: 'sample', version: '1.0.0' }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
  return folder
}

/** Every file under a folder, with its text. */
const held = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [path, readFileSync(path, 'utf8')])

/** pnpm: an install that is not frozen writes `lock`, and `run pack` packs. `fail` is the command that fails. */
function standIn({ lock = lockOf(), fail } = {}) {
  const ran = []
  const run = (args, cwd) => {
    const command = args[0] === 'install' ? args.slice(0, 2).join(' ') : args.join(' ')
    ran.push({ command, args, cwd, lock: existsSync(join(cwd, 'pnpm-lock.yaml')) })
    if (command === 'install --no-frozen-lockfile' && lock !== null) writeFileSync(join(cwd, 'pnpm-lock.yaml'), lock)
    if (command === 'run pack') writeFileSync(join(cwd, 'sample-1.0.0.tgz'), 'the archive')
    return { status: command === fail ? 1 : 0 }
  }
  return { ran, run }
}

const go = (folder, run, work = temp(), said = []) => toolkitLock({ folder, root: temp(), work, run, log: (line) => said.push(line) })

test('makes the lock in a copy with an empty store, writes it alone, and checks the toolkit with it', async () => {
  const folder = repository()
  const before = held(folder)
  const work = temp()
  const said = []
  const { ran, run } = standIn()
  const last = await go(folder, run, work, said)

  assert.deepEqual(ran.map(({ command }) => command), ['install --no-frozen-lockfile', 'install --frozen-lockfile', 'typecheck', 'test', 'run pack'])
  const [make, ...check] = ran
  assert.ok(make.cwd.startsWith(`${work}/`) && !make.lock)
  const store = make.args[make.args.indexOf('--store-dir') + 1]
  assert.ok(store.startsWith(`${work}/`), 'the store is a new one, under the temporary folder')
  assert.ok(check.every(({ cwd, lock }) => cwd.startsWith(`${work}/`) && cwd !== make.cwd && lock))

  assert.equal(readFileSync(join(folder, 'pnpm-lock.yaml'), 'utf8'), lockOf())
  assert.deepEqual(held(folder).filter(([path]) => !path.endsWith('pnpm-lock.yaml')), before)
  assert.ok(said.includes(`@molda/sdk  ${ADDRESS}\nintegrity  ${INTEGRITY}`), said.join('\n'))
  assert.match(last, /^sample stands alone\. sample-1\.0\.0\.tgz {2}sha256 [0-9a-f]{64}$/)
})

test('refuses a folder with a lock already, and leaves it', async () => {
  const folder = repository({ files: { 'pnpm-lock.yaml': 'mine\n' } })
  const { ran, run } = standIn()
  await assert.rejects(go(folder, run), /has a pnpm-lock\.yaml already/)
  assert.deepEqual(ran, [])
  assert.equal(readFileSync(join(folder, 'pnpm-lock.yaml'), 'utf8'), 'mine\n')
})

test("refuses a folder that does not name the SDK by a release's address as its dependency", async () => {
  for (const [of, why] of [
    [{ named: null }, /does not name @molda\/sdk/],
    [{ named: '^9.0.0' }, /names @molda\/sdk as \^9\.0\.0, which is not https:\/\/github\.com\/luisg0nc\/molda\/releases/],
    [{ named: '^9.0.0', pnpm: { overrides: { '@molda/sdk': ADDRESS } } }, /overrides @molda\/sdk/],
    [{ pnpm: { overrides: { '@molda/sdk': ADDRESS } } }, /overrides @molda\/sdk/],
    [{ named: 'file:../sdk.tgz' }, /not https:\/\/github\.com\/luisg0nc\/molda\/releases/],
    [{ named: SIGNED }, /release-assets\.githubusercontent\.com/]
  ]) {
    const { ran, run } = standIn()
    const failure = await go(repository(of), run).catch((e) => e)
    assert.match(failure.message, why)
    assert.doesNotMatch(failure.message, /secret/)
    assert.deepEqual(ran, [])
  }
})

test('refuses a folder that is no toolkit', async () => {
  const { run } = standIn()
  await assert.rejects(go(temp(), run), /there is no package\.json in /)
})

test('a lock that is not what it must be is not written, and the folder is as it was', async () => {
  for (const [lock, why] of [
    [lockOf(SIGNED), /release-assets\.githubusercontent\.com/],
    [lockOf(ADDRESS, `{integrity: ${INTEGRITY}, tarball: ${SIGNED}}`), /fetches .*release-assets\.githubusercontent\.com/],
    [lockOf(ADDRESS, `{tarball: ${ADDRESS}}`), /no integrity/],
    [lockOf(addressOf('9.9.8')), /sdk-v9\.9\.8.*package\.json names.*sdk-v9\.9\.9/s],
    [null, /pnpm install left no pnpm-lock\.yaml/]
  ]) {
    const folder = repository()
    const before = held(folder)
    const { ran, run } = standIn({ lock })
    const failure = await go(folder, run).catch((e) => e)
    assert.match(failure.message, why)
    assert.doesNotMatch(failure.message, /secret/)
    assert.equal(ran.length, 1)
    assert.deepEqual(held(folder), before)
  }
})

test('an install or a check that fails leaves the folder as it was', async () => {
  for (const [fail, why] of [
    ['install --no-frozen-lockfile', /pnpm install --no-frozen-lockfile .*failed/],
    ['typecheck', /pnpm typecheck failed/],
    ['run pack', /pnpm run pack failed/]
  ]) {
    const folder = repository()
    const before = held(folder)
    await assert.rejects(go(folder, standIn({ fail }).run), why)
    assert.deepEqual(held(folder), before)
  }
})

test("what pnpm says is shown without a signed address's query", () => {
  assert.equal(redact(`GET ${SIGNED}&x=1: Forbidden - 403`), 'GET https://release-assets.githubusercontent.com/github-production-release-asset/1/ab?… Forbidden - 403')
  assert.equal(redact('at https://user:word@localhost/a.tgz now'), 'at https://localhost/a.tgz now')
  assert.equal(redact(`tarball: ${ADDRESS}`), `tarball: ${ADDRESS}`)
})

test('the usage asks for one folder', () => {
  for (const args of [[], ['a', 'b'], ['--force']]) {
    const out = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
    assert.equal(out.status, 2, args.join(' '))
    assert.match(out.stderr, /usage: node scripts\/toolkit-lock\.mjs <folder>/)
  }
})
