// How a toolkit names `@molda/sdk` once it stands alone: the release's address as the dependency, with no range and no
// override. Nothing here installs anything or asks the network for anything.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { byAddress, sdkManifestProblem } from './sdk-address.mjs'

const SCRIPT = fileURLToPath(new URL('sdk-address.mjs', import.meta.url))

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'molda-address-test-'))
  made.push(dir)
  return dir
}

const addressOf = (version) => `https://github.com/luisg0nc/molda/releases/download/sdk-v${version}/molda-sdk-${version}.tgz`
const ADDRESS = addressOf('1.0.0')

/** A toolkit's `package.json` as it is inside MOLDA's workspace: the range, and the address in an override. */
const inWorkspace = ({ range = '^1.0.0', overrides = { '@molda/sdk': ADDRESS } } = {}) => ({
  name: 'molda-toolkit-sample',
  pnpm: { onlyBuiltDependencies: ['esbuild'], overrides },
  devDependencies: { '@molda/sdk': range, esbuild: '^0.25.0' },
  dependencies: { zod: '^4.6.7' }
})

/** And as it stands alone. */
const alone = (address = ADDRESS) => ({
  name: 'molda-toolkit-sample',
  pnpm: { onlyBuiltDependencies: ['esbuild'] },
  devDependencies: { '@molda/sdk': address, esbuild: '^0.25.0' },
  dependencies: { zod: '^4.6.7' }
})

const ofTree = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

test('the example names the address as one that stands alone does, and the workspace links it to sdk/', () => {
  const example = JSON.parse(ofTree('toolkits/example/package.json'))
  assert.equal(sdkManifestProblem(example), null)
  // The SDK's override, for the example alone: with it, no install in this workspace asks a server for the SDK.
  assert.ok(ofTree('pnpm-workspace.yaml').includes(`\noverrides:\n  '${example.name}>@molda/sdk': 'workspace:*'\n`))
  const lock = ofTree('pnpm-lock.yaml')
  assert.match(lock, /\n  toolkits\/example:\n    devDependencies:\n      '@molda\/sdk':\n        specifier: workspace:\*\n        version: link:\.\.\/\.\.\/sdk\n/)
  assert.deepEqual(lock.split('\n').filter((line) => line.includes('releases/download/sdk-v')), [])
})

test('a manifest that names the SDK by the address alone passes', () => {
  assert.equal(sdkManifestProblem(alone()), null)
})

test('any other way of naming the SDK is a problem, in words', () => {
  for (const named of ['^1.0.0', '1.0.0', 'workspace:*', 'file:../sdk.tgz', 'https://example.com/molda-sdk-1.0.0.tgz']) {
    assert.match(sdkManifestProblem(alone(named)), /devDependencies names @molda\/sdk as .*not https:\/\/github\.com\/luisg0nc\/molda\/releases/, named)
  }
  assert.match(sdkManifestProblem({ ...alone(), peerDependencies: { '@molda/sdk': '^1.0.0' } }), /peerDependencies names @molda\/sdk as \^1\.0\.0/)
  assert.match(sdkManifestProblem({ ...alone(), dependencies: { '@molda/sdk': addressOf('1.0.1') } }), /two addresses/)
  assert.match(sdkManifestProblem({ name: 'x' }), /does not name @molda\/sdk/)
})

test('an override of the SDK is a problem, wherever it is written', () => {
  for (const manifest of [
    inWorkspace({ range: ADDRESS }),
    { ...alone(), pnpm: { overrides: { 'molda-toolkit-sample>@molda/sdk': ADDRESS } } },
    { ...alone(), pnpm: { overrides: { '@molda/sdk@^1.0.0': ADDRESS } } },
    { ...alone(), resolutions: { '@molda/sdk': ADDRESS } }
  ]) {
    assert.match(sdkManifestProblem(manifest), /overrides @molda\/sdk/)
  }
  assert.equal(sdkManifestProblem({ ...alone(), pnpm: { overrides: { '@molda/sdk-other': '1.0.0' } } }), null)
})

test('a signed address is named by its host, never with its query', () => {
  const why = sdkManifestProblem(alone('https://release-assets.githubusercontent.com/a/b?sig=secret'))
  assert.match(why, /release-assets\.githubusercontent\.com/)
  assert.doesNotMatch(why, /secret/)
})

test("the workspace's form becomes the address as the dependency, with no override, and the rest is kept", () => {
  const before = inWorkspace()
  assert.deepEqual(byAddress(before), alone())
  assert.deepEqual(before, inWorkspace(), 'what it was handed is not changed')
  const others = byAddress(inWorkspace({ overrides: { '@molda/sdk': ADDRESS, semver: '7.8.5' } }))
  assert.deepEqual(others.pnpm.overrides, { semver: '7.8.5' })
  const bare = { devDependencies: { '@molda/sdk': '^1.0.0' }, pnpm: { overrides: { '@molda/sdk': ADDRESS } } }
  assert.deepEqual(byAddress(bare), { devDependencies: { '@molda/sdk': ADDRESS } })
})

test('a manifest that already names the address stays as it is', () => {
  assert.deepEqual(byAddress(alone()), alone())
})

test('what cannot be turned into the address is refused, in words', () => {
  for (const [manifest, why] of [
    [inWorkspace({ overrides: {} }), /devDependencies names @molda\/sdk as \^1\.0\.0/],
    [inWorkspace({ overrides: { '@molda/sdk': 'file:../sdk.tgz' } }), /override for @molda\/sdk is file:\.\.\/sdk\.tgz, which is not /],
    [inWorkspace({ range: '^1.1.0' }), /names @molda\/sdk as \^1\.1\.0, and the override is of 1\.0\.0/],
    [{ pnpm: { overrides: { '@molda/sdk': ADDRESS } } }, /does not name @molda\/sdk/]
  ]) {
    assert.throws(() => byAddress(manifest), why)
  }
})

test("the command rewrites the folder's package.json and says the address", () => {
  const folder = temp()
  writeFileSync(join(folder, 'package.json'), JSON.stringify(inWorkspace()))
  const out = spawnSync(process.execPath, [SCRIPT, folder], { encoding: 'utf8' })
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout, `@molda/sdk  ${ADDRESS}\n`)
  assert.equal(readFileSync(join(folder, 'package.json'), 'utf8'), `${JSON.stringify(alone(), null, 2)}\n`)
})

test('the command changes nothing where it refuses, and asks for one folder', () => {
  const folder = temp()
  const text = JSON.stringify(inWorkspace({ overrides: {} }))
  writeFileSync(join(folder, 'package.json'), text)
  const out = spawnSync(process.execPath, [SCRIPT, folder], { encoding: 'utf8' })
  assert.equal(out.status, 1)
  assert.match(out.stderr, /package\.json is as it was: /)
  assert.equal(readFileSync(join(folder, 'package.json'), 'utf8'), text)
  for (const args of [[], ['a', 'b'], ['--force']]) {
    const usage = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
    assert.equal(usage.status, 2, args.join(' '))
    assert.match(usage.stderr, /usage: node scripts\/sdk-address\.mjs <folder>/)
  }
})
