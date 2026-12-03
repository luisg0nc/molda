// The standalone check, with a stand-in for pnpm: what it runs with and without `--local-sdk`, and what it holds of a
// toolkit's lock. No test here installs anything or asks the network for anything.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { check, sdkLockProblem, stands } from './standalone-check.mjs'

const SCRIPT = fileURLToPath(new URL('standalone-check.mjs', import.meta.url))
const ROOT = join(dirname(SCRIPT), '..')

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'molda-standalone-test-'))
  made.push(dir)
  return dir
}

const ADDRESS = 'https://github.com/luisg0nc/molda/releases/download/sdk-v1.0.0/molda-sdk-1.0.0.tgz'
const INTEGRITY = 'sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw=='

/**
 * A lock as pnpm 10.28.2 writes one for a dependency that is a release's file: the address as it is written, not the
 * signed one GitHub redirects to, and the sha512 of what it got. Seen with another project's release asset; this one
 * test holds the shape the check reads.
 */
const lockOf = ({ ref = ADDRESS, resolution = `{integrity: ${INTEGRITY}, tarball: ${ref}}` } = {}) => `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .:
    devDependencies:
      '@molda/sdk':
        specifier: ${ref}
        version: ${ref}(zod@4.6.7)

packages:

  '@molda/sdk@${ref}':
    resolution: ${resolution}
    version: 1.0.0
    hasBin: true

  semver@7.8.5:
    resolution: {integrity: sha512-aaaa}

snapshots:

  '@molda/sdk@${ref}(zod@4.6.7)':
    dependencies:
      semver: 7.8.5

  semver@7.8.5: {}
`

test('the lock pnpm writes for the released file passes', () => {
  assert.equal(sdkLockProblem(lockOf()), null)
})

test('a lock that names the SDK any other way fails, in words', () => {
  const signed = 'https://release-assets.githubusercontent.com/github-production-release-asset/1/ab?sig=x'
  const elsewhere = [
    signed,
    'https://example.com/luisg0nc/molda/releases/download/sdk-v1.0.0/molda-sdk-1.0.0.tgz',
    'https://github.com/someone/molda/releases/download/sdk-v1.0.0/molda-sdk-1.0.0.tgz',
    'https://github.com/luisg0nc/molda/releases/download/v1.0.0/molda-sdk-1.0.0.tgz',
    'https://github.com/luisg0nc/molda/releases/download/sdk-v1.1.0/molda-sdk-1.0.0.tgz',
    'file:../molda-sdk-1.0.0.tgz'
  ]
  for (const ref of elsewhere) assert.match(sdkLockProblem(lockOf({ ref })), /not .*releases\/download\/sdk-v/, ref)
  // The key is the release's, and what is fetched is not.
  assert.match(sdkLockProblem(lockOf({ resolution: `{integrity: ${INTEGRITY}, tarball: ${signed}}` })), /fetches .*githubusercontent/)
  assert.match(sdkLockProblem(lockOf({ resolution: `{integrity: ${INTEGRITY}}` })), /fetches no address/)
  assert.match(sdkLockProblem(lockOf({ resolution: `{tarball: ${ADDRESS}}` })), /no integrity/)
  assert.match(sdkLockProblem(lockOf({ ref: '1.0.0', resolution: `{integrity: ${INTEGRITY}}` })), /@molda\/sdk@1\.0\.0.*not /)
  assert.match(sdkLockProblem("lockfileVersion: '9.0'\n\npackages:\n\n  semver@7.8.5:\n    resolution: {integrity: sha512-a}\n"), /has no @molda\/sdk/)
})

test('one bad entry among good ones fails', () => {
  const two = lockOf().replace('  semver@7.8.5:\n    resolution', "  '@molda/sdk@1.0.0':\n    resolution: {integrity: sha512-a}\n\n  semver@7.8.5:\n    resolution")
  assert.match(sdkLockProblem(two), /@molda\/sdk@1\.0\.0/)
})

const manifestOf = (named, overrides) =>
  `${JSON.stringify({ name: 'molda-toolkit-sample', pnpm: { onlyBuiltDependencies: ['esbuild'], ...(overrides && { overrides }) }, devDependencies: { '@molda/sdk': named } }, null, 2)}\n`
/** A toolkit's `package.json` inside MOLDA's workspace, and as it stands alone. */
const IN_WORKSPACE = manifestOf('^1.0.0', { '@molda/sdk': ADDRESS })
const ALONE = manifestOf(ADDRESS)

/** A checkout with one toolkit, `sample`, and an `sdk/` that is only a folder. */
function checkout(lock, manifest = IN_WORKSPACE) {
  const root = temp()
  const toolkit = join(root, 'toolkits', 'sample')
  mkdirSync(join(toolkit, 'node_modules'), { recursive: true })
  mkdirSync(join(root, 'sdk'))
  writeFileSync(join(toolkit, 'package.json'), manifest)
  writeFileSync(join(toolkit, 'toolkit.json'), JSON.stringify({ id: 'sample', version: '1.0.0' }))
  if (lock !== undefined) writeFileSync(join(toolkit, 'pnpm-lock.yaml'), lock)
  return root
}

/** pnpm, as far as the check looks at it: what was run where, and the copy's manifest as each step found it. */
function standIn(fail) {
  const ran = []
  const run = (args, cwd) => {
    const manifest = existsSync(join(cwd, 'package.json')) ? readFileSync(join(cwd, 'package.json'), 'utf8') : null
    ran.push({ args, cwd, manifest })
    if (args[0] === 'pack') writeFileSync(join(args[2], 'molda-sdk-1.0.0.tgz'), 'the packed SDK')
    if (args.join(' ').startsWith('run pack')) writeFileSync(join(cwd, 'sample-1.0.0.tgz'), 'the archive')
    if (args.join(' ') === 'run pack --test') writeFileSync(join(cwd, 'sample-1.0.0.test.tgz'), 'the tests')
    return { status: args.join(' ') === fail ? 1 : 0 }
  }
  return { ran, run }
}

const quiet = () => {}
const commands = (ran) => ran.map(({ args }) => args.filter((arg) => !arg.startsWith('/')).join(' '))
const sha256 = (text) => createHash('sha256').update(text).digest('hex')

test('without the flag the install is frozen, from the lock that names the release', async () => {
  const root = checkout(lockOf())
  const work = temp()
  const { ran, run } = standIn()
  const made = await check({ id: 'sample', root, work, run, log: quiet })
  assert.deepEqual(commands(ran), ['install --frozen-lockfile', 'typecheck', 'test', 'run pack'])
  // A copy of `toolkits/<id>/` is judged as it will stand alone: the address, with no range and no override.
  assert.ok(ran.every(({ cwd, manifest }) => cwd === join(work, 'sample') && manifest === ALONE))
  assert.equal(readFileSync(join(root, 'toolkits', 'sample', 'package.json'), 'utf8'), IN_WORKSPACE)
  assert.deepEqual(made, { archive: 'sample-1.0.0.tgz', sha256: sha256('the archive') })
  assert.equal(existsSync(join(work, 'sample', 'node_modules')), false)
})

test('a toolkit that names the SDK by a range with no override runs nothing, with --local-sdk too', async () => {
  for (const localSdk of [false, true]) {
    const { ran, run } = standIn()
    const root = checkout(lockOf(), manifestOf('^1.0.0'))
    await assert.rejects(check({ id: 'sample', root, work: temp(), localSdk, run, log: quiet }), /names @molda\/sdk as \^1\.0\.0, which is not /)
    assert.deepEqual(ran, [])
  }
})

test("--from refuses a repository that names the SDK by a range or in an override, whatever its lock says", async () => {
  for (const [manifest, why] of [
    [IN_WORKSPACE, /overrides @molda\/sdk/],
    [manifestOf('^1.0.0'), /names @molda\/sdk as \^1\.0\.0, which is not /]
  ]) {
    for (const localSdk of [false, true]) {
      const from = join(checkout(lockOf(), manifest), 'toolkits', 'sample')
      const { ran, run } = standIn()
      await assert.rejects(check({ id: 'sample', root: temp(), from, work: temp(), localSdk, run, log: quiet }), why)
      assert.deepEqual(ran, [])
    }
  }
})

test('without the flag a toolkit with no lock, or one that names another host, runs nothing', async () => {
  for (const [lock, why] of [
    [undefined, /no pnpm-lock\.yaml.*--local-sdk/s],
    [lockOf({ ref: 'https://example.com/molda-sdk-1.0.0.tgz' }), /example\.com/]
  ]) {
    const { ran, run } = standIn()
    await assert.rejects(check({ id: 'sample', root: checkout(lock), work: temp(), run, log: quiet }), why)
    assert.deepEqual(ran, [])
  }
})

test('--local-sdk packs sdk/, installs the copy from that file unfrozen, and gives the copy its manifest back', async () => {
  const root = checkout()
  const work = temp()
  const { ran, run } = standIn()
  await check({ id: 'sample', root, work, localSdk: true, run, log: quiet })

  assert.deepEqual(commands(ran), ['pack --pack-destination', 'install --no-frozen-lockfile', 'typecheck', 'test', 'run pack'])
  const [pack, install, ...rest] = ran
  assert.equal(pack.cwd, join(root, 'sdk'))
  const into = pack.args[2]
  assert.ok(into.startsWith(`${work}/`), 'the SDK is packed into the temporary folder')
  assert.deepEqual(readdirSync(into), ['molda-sdk-1.0.0.tgz'])

  const pointed = JSON.parse(install.manifest)
  assert.equal(pointed.devDependencies['@molda/sdk'], `file:${join(into, 'molda-sdk-1.0.0.tgz')}`)
  assert.deepEqual(pointed.pnpm, { onlyBuiltDependencies: ['esbuild'] })
  // The toolkit's own tests judge the manifest that stands alone.
  assert.ok(rest.every(({ manifest }) => manifest === ALONE))
  assert.equal(readFileSync(join(root, 'toolkits', 'sample', 'package.json'), 'utf8'), IN_WORKSPACE)
})

test('--local-sdk does not look at the lock', async () => {
  const { run } = standIn()
  await check({ id: 'sample', root: checkout(lockOf({ ref: 'https://example.com/x.tgz' })), work: temp(), localSdk: true, run, log: quiet })
})

test('a step that fails stops the check', async () => {
  const { ran, run } = standIn('typecheck')
  await assert.rejects(check({ id: 'sample', root: checkout(lockOf()), work: temp(), run, log: quiet }), /pnpm typecheck failed/)
  assert.deepEqual(commands(ran), ['install --frozen-lockfile', 'typecheck'])
})

test('an id with no toolkit says so', async () => {
  const { run } = standIn()
  await assert.rejects(check({ id: 'nobody', root: checkout(), work: temp(), run, log: quiet }), /there is no toolkits\/nobody\/package\.json/)
})

test('--keep packs with --test and copies both archives into the folder, which it makes', async () => {
  const { ran, run } = standIn()
  const keep = join(temp(), 'not', 'there')
  const made = await check({ id: 'sample', root: checkout(lockOf()), work: temp(), keep, run, log: quiet })
  assert.deepEqual(commands(ran), ['install --frozen-lockfile', 'typecheck', 'test', 'run pack --test'])
  assert.deepEqual(readdirSync(keep).sort(), ['sample-1.0.0.test.tgz', 'sample-1.0.0.tgz'])
  assert.equal(readFileSync(join(keep, 'sample-1.0.0.test.tgz'), 'utf8'), 'the tests')
  assert.deepEqual(made, {
    archive: 'sample-1.0.0.tgz',
    sha256: sha256('the archive'),
    test: { archive: 'sample-1.0.0.test.tgz', sha256: sha256('the tests') }
  })
  assert.equal(
    stands('sample', made),
    `sample stands alone. sample-1.0.0.tgz  sha256 ${sha256('the archive')}\nsample-1.0.0.test.tgz  sha256 ${sha256('the tests')}`
  )
})

test('--keep copies nothing when a step fails', async () => {
  const { run } = standIn('test')
  const keep = join(temp(), 'kept')
  await assert.rejects(check({ id: 'sample', root: checkout(lockOf()), work: temp(), keep, run, log: quiet }), /pnpm test failed/)
  assert.equal(existsSync(keep), false)
})

test("--from checks a toolkit's own repository in place of toolkits/<id>/, in a copy", async () => {
  const from = join(checkout(lockOf(), ALONE), 'toolkits', 'sample')
  mkdirSync(join(from, '.git'))
  writeFileSync(join(from, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  const work = temp()
  const { ran, run } = standIn()
  const made = await check({ id: 'sample', root: temp(), from, work, run, log: quiet })
  assert.deepEqual(commands(ran), ['install --frozen-lockfile', 'typecheck', 'test', 'run pack'])
  assert.ok(ran.every(({ cwd }) => cwd === join(work, 'sample')))
  assert.equal(made.archive, 'sample-1.0.0.tgz')
  assert.equal(existsSync(join(work, 'sample', '.git')), false)
  assert.deepEqual(readdirSync(from).sort(), ['.git', 'node_modules', 'package.json', 'pnpm-lock.yaml', 'toolkit.json'])
})

test('--from refuses a folder that is not that toolkit, before anything runs', async () => {
  const from = join(checkout(lockOf()), 'toolkits', 'sample')
  const { ran, run } = standIn()
  await assert.rejects(check({ id: 'other', root: temp(), from, work: temp(), run, log: quiet }), /toolkit\.json .* sample, not other/)
  await assert.rejects(check({ id: 'sample', root: temp(), from: temp(), work: temp(), run, log: quiet }), /there is no package\.json in /)
  assert.deepEqual(ran, [])
})

test('a wrong address is named by its host, never with a signed query', () => {
  const signed = 'https://name:word@localhost/github-production-release-asset/1/ab?sig=secret#f'
  for (const lock of [lockOf({ ref: signed }), lockOf({ resolution: `{integrity: ${INTEGRITY}, tarball: ${signed}}` })]) {
    const why = sdkLockProblem(lock)
    assert.match(why, /localhost/)
    assert.doesNotMatch(why, /secret|sig=|name:word|#f/)
  }
})

test('the usage names the flags, and another flag or one with no folder is refused', () => {
  for (const args of [[], ['--local'], ['torno', 'pino'], ['--local-sdk'], ['torno', '--keep'], ['torno', '--from', '--local-sdk'], ['torno', '--keep', 'a', '--keep', 'b']]) {
    const out = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
    assert.equal(out.status, 2, args.join(' '))
    assert.match(out.stderr, /<toolkit id> \[--local-sdk\] \[--keep <dir>\] \[--from <folder>\]/)
  }
})

test('no workflow uses --local-sdk', () => {
  const folders = [ROOT, ...readdirSync(join(ROOT, 'toolkits')).map((id) => join(ROOT, 'toolkits', id))]
  const workflows = folders
    .map((folder) => join(folder, '.github', 'workflows'))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).map((name) => join(folder, name)))
  assert.ok(workflows.length > 0)
  assert.deepEqual(workflows.filter((path) => readFileSync(path, 'utf8').includes('local-sdk')), [])
})
