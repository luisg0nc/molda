// What MOLDA's own workflow has to hold, read from its text.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const ci = read('.github/workflows/ci.yml')

/** The text of each job of the workflow, by its key. */
const jobs = new Map(
  ci
    .slice(ci.indexOf('\njobs:\n'))
    .split(/^ {2}(?=[a-z][a-z0-9-]*:$)/m)
    .slice(1)
    .map((text) => [text.slice(0, text.indexOf(':')), text])
)

test("the SDK's tarball is a job of its own, on a dispatch and on a pull request into main", () => {
  const sdk = jobs.get('sdk')
  assert.ok(sdk, 'there is no sdk job')
  assert.match(sdk, /^ {4}if: github\.event_name == 'workflow_dispatch' \|\| github\.base_ref == 'main'$/m)
  // It is needed before there is a toolkit to lock, which the package job needs.
  assert.doesNotMatch(sdk, /needs:|pnpm package/)
  assert.match(sdk, /MOLDA_NO_FETCH: ['"]?1/)
  assert.match(sdk, /run: pnpm -C sdk pack --pack-destination "\$RUNNER_TEMP\/molda-sdk"$/m)
  assert.match(sdk, /run: sha256sum molda-sdk-\*\.tgz > SHA256SUMS && cat SHA256SUMS\n {8}working-directory: \$\{\{ runner\.temp \}\}\/molda-sdk$/m)
  assert.match(sdk, /name: molda-sdk\n {10}path: \|\n {12}\$\{\{ runner\.temp \}\}\/molda-sdk\/molda-sdk-\*\.tgz\n {12}\$\{\{ runner\.temp \}\}\/molda-sdk\/SHA256SUMS\n {10}if-no-files-found: error/)
  assert.doesNotMatch(jobs.get('package'), /molda-sdk/)
})

test("the SDK's sums step prints the file it writes, and fails with no tarball", (t) => {
  const command = jobs.get('sdk').match(/run: (sha256sum .*)$/m)[1]
  const folder = mkdtempSync(join(tmpdir(), 'molda-sdk-sums-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  // As GitHub runs a step that names no shell: `bash -e`, with no pipefail.
  const run = () => spawnSync('bash', ['-e', '-c', command], { cwd: folder, encoding: 'utf8' })

  assert.notEqual(run().status, 0, 'with no tarball the step has to fail')

  writeFileSync(join(folder, 'molda-sdk-0.0.0.tgz'), 'abc')
  const made = run()
  assert.equal(made.status, 0, made.stderr)
  const line = `${createHash('sha256').update('abc').digest('hex')}  molda-sdk-0.0.0.tgz\n`
  assert.equal(readFileSync(join(folder, 'SHA256SUMS'), 'utf8'), line)
  assert.equal(made.stdout, line)
})

test('MOLDA says one version: both package.json files, the site and the release notes', () => {
  const { version } = JSON.parse(read('package.json'))
  assert.match(version, /^[1-9]\d*\.\d+\.\d+$/)
  assert.equal(JSON.parse(read('host/package.json')).version, version)
  assert.match(read('site/src/site.mjs'), new RegExp(`^export const VERSION = '${version.replaceAll('.', '\\.')}'$`, 'm'))
  assert.ok(read(`docs/release-${version}.md`).startsWith(`# MOLDA ${version}\n`))
})

test('a Mac is a preview, in the same words in the README, the manual and the release notes, and never called supported', () => {
  const { version } = JSON.parse(read('package.json'))
  for (const file of ['README.md', 'docs/manual/install.md', `docs/release-${version}.md`]) {
    // A quoted note's marks and the wrapping are the file's own.
    const said = read(file).replace(/^> ?/gm, '').replace(/\s+/g, ' ')
    assert.ok(said.includes('"built and smoke-tested by CI; a chat with Claude was not tried on a Mac"'), file)
    assert.ok(said.includes('An Intel Mac cannot run it'), file)
    assert.doesNotMatch(said, /\bsupported\b/i, file)
  }
})

test('the Package job reads the lock before anything, and with an empty one every other step stands aside', () => {
  const steps = jobs.get('package').split(/^ {6}- /m).slice(1)
  assert.match(steps[0], /^uses: actions\/checkout@/)
  assert.match(steps[1], /^id: lock\n {8}run: node scripts\/package-gate\.mjs$/m)
  const after = steps.slice(2)
  assert.ok(after.length >= 7, 'the steps that make the package are gone')
  assert.deepEqual(after.filter((step) => !/^(?: {8})?if: steps\.lock\.outputs\.empty != 'true'$/m.test(step)), [])
})

// The other toolkits live in repositories of their own and come by toolkits.lock.json: this repository tracks, builds
// and tests the example alone, whether the lock names any or none.
test('MOLDA has no toolkit of its own but the example: none tracked, built or tested, and no engine job', () => {
  const listed = spawnSync('git', ['ls-files', '-z', 'toolkits'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' })
  assert.equal(listed.status, 0, listed.stderr)
  assert.deepEqual([...new Set(listed.stdout.split('\0').filter(Boolean).map((path) => path.split('/')[1]))], ['example'])
  assert.match(read('.gitignore'), /^\/toolkits\/\*\n!\/toolkits\/example\/$/m)
  assert.deepEqual(read('pnpm-workspace.yaml').match(/^ {2}- toolkits\/.*$/gm), ['  - toolkits/example'])
  const { scripts } = JSON.parse(read('package.json'))
  for (const name of ['test', 'typecheck']) {
    assert.deepEqual([...new Set(scripts[name].match(/toolkits\/[a-z]+/g))], ['toolkits/example'], name)
  }
  assert.equal(jobs.has('engine'), false)
  assert.doesNotMatch(ci, /\/engine\b|setup-uv/)
})

test('the Package job runs the package\'s tests, the packaged specs among them, under a virtual screen', () => {
  const job = jobs.get('package')
  assert.match(job, /run: sudo apt-get update && sudo apt-get install -y xvfb$/m)
  assert.match(job, /run: xvfb-run -a -s '-screen 0 1920x1080x24' pnpm -C host test:package$/m)
  // `test:package` is both: what the package's files are, then the specs that run the unpacked app.
  assert.match(JSON.parse(read('host/package.json')).scripts['test:package'], /^vitest run --config vitest\.package\.config\.mts && playwright test -c e2e-packaged\/playwright\.config\.ts$/)
})

test("MOLDA's required checks name each job of the workflow", () => {
  const names = [...jobs.values()].map((text) => /^ {4}name: (.+)$/m.exec(text)[1])
  // `Dependency review` is a workflow of its own, which comes with the community files.
  const required = JSON.parse(read('scripts/community/repos.json')).molda.checks.filter((check) => check !== 'Dependency review')
  assert.deepEqual(required.sort(), names.sort())
})

const builder = async () => (await import(new URL('../host/electron-builder.config.mjs', import.meta.url).href)).default

test('the mac block makes a dmg and a zip for Apple silicon, signed ad hoc, with nothing for Apple', async () => {
  const { mac, appId } = await builder()
  assert.equal(appId, 'me.luisg.molda')
  assert.deepEqual(mac.target, [{ target: 'dmg', arch: ['arm64'] }, { target: 'zip', arch: ['arm64'] }])
  assert.equal(mac.category, 'public.app-category.developer-tools')
  assert.deepEqual([mac.identity, mac.hardenedRuntime, mac.notarize], ['-', false, false])
  // The least macOS Electron 44 runs on.
  assert.equal(mac.minimumSystemVersion, '13.0')
  assert.equal(mac.artifactName, 'MOLDA-${version}-arm64.${ext}')
  assert.equal(mac.icon, 'build/icon.icns')
})

// uv keeps the signature it came with, so that its bytes are the pin's.
test('the one file left out of signing is the bundle\'s bin/uv', async () => {
  const { mac } = await builder()
  const skipped = (file) => [mac.signIgnore].flat().some((pattern) => new RegExp(pattern).test(file))
  const app = '/somewhere/host/dist-package/mac-arm64/MOLDA.app'
  assert.equal(skipped(`${app}/Contents/Resources/bin/uv`), true)
  for (const file of [app, `${app}/Contents/MacOS/MOLDA`, `${app}/Contents/Resources/bin/uvx`, `${app}/Contents/Resources/toolkits/torno/bin/uv`, `${app}/Contents/Resources/app.asar`]) {
    assert.equal(skipped(file), false, file)
  }
})

test("the Linux block and its files' names are as they were", async () => {
  const config = await builder()
  assert.equal(config.artifactName, 'MOLDA-${version}-x86_64.${ext}')
  assert.deepEqual(config.linux, {
    executableName: 'molda',
    target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'tar.gz', arch: ['x64'] }],
    category: 'Development;Engineering',
    icon: 'build/icons',
    executableArgs: [],
    desktop: { entry: { Name: 'MOLDA', StartupWMClass: 'molda' } }
  })
})

// With no platform named, electron-builder makes the package of the computer it runs on.
test('`package` makes the package of the platform it runs on', () => {
  assert.equal(JSON.parse(read('host/package.json')).scripts.package, 'electron-builder --config electron-builder.config.mjs')
})

test("the Mac's icon holds a PNG of each size an icns has", () => {
  const icns = readFileSync(new URL('../host/build/icon.icns', import.meta.url))
  assert.equal(icns.toString('latin1', 0, 4), 'icns')
  assert.equal(icns.readUInt32BE(4), icns.length)
  const sizes = {}
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) {
    const png = icns.subarray(at + 8, at + icns.readUInt32BE(at + 4))
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20))
    sizes[icns.toString('latin1', at, at + 4)] = png.readUInt32BE(16)
  }
  assert.deepEqual(sizes, { icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 })
})
