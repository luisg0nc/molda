// The lock's entries. Each test runs on a root folder it makes in a temporary folder, with a fetcher of its own, so no
// request leaves the computer.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readLock } from './fetch-toolkits.mjs'
import { lockEntries, wantedOf } from './lock-entries.mjs'

const SCRIPT = fileURLToPath(new URL('lock-entries.mjs', import.meta.url))

const scratch = mkdtempSync(join(tmpdir(), 'molda-entries-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
const folder = (name) => mkdtempSync(join(scratch, `${name}-`))
const sha256 = (text) => createHash('sha256').update(text).digest('hex')

const OTHER = {
  version: '2.0.0',
  archive: { url: 'https://example.com/other.tgz', sha256: 'a'.repeat(64) },
  test: { url: 'https://example.com/other.test.tgz', sha256: 'b'.repeat(64) }
}
const EMPTY = '{ "format": 1, "toolkits": {} }\n'

function repository(text = EMPTY) {
  const root = folder('root')
  writeFileSync(join(root, 'toolkits.lock.json'), text)
  return root
}
const lockText = (root) => readFileSync(join(root, 'toolkits.lock.json'), 'utf8')

const base = (id, version) => `https://github.com/luisg0nc/${id}/releases/download/v${version}`
const names = (id, version) => [`${id}-${version}.tgz`, `${id}-${version}.test.tgz`]
const bytesOf = (name) => `the bytes of ${name}`
const entryOf = (id, version = '1.0.0') => {
  const [archive, tests] = names(id, version).map((name) => ({ url: `${base(id, version)}/${name}`, sha256: sha256(bytesOf(name)) }))
  return { version, archive, test: tests }
}

/** The releases of these toolkits, and what is asked of them. */
function server(toolkits, without) {
  const served = new Map()
  for (const [id, version] of toolkits) for (const name of names(id, version)) served.set(`${base(id, version)}/${name}`, bytesOf(name))
  served.delete(without)
  const asked = []
  const fetcher = async (url, init) => {
    asked.push(url)
    assert.equal(init.redirect, 'manual')
    return served.has(url) ? new Response(served.get(url)) : new Response(null, { status: 404 })
  }
  return { asked, fetcher }
}

const FOUR = [['torno', '1.0.0'], ['pino', '1.0.0'], ['limite', '1.0.0'], ['tunel', '1.0.0']]

test('with no id it is torno, pino, limite and tunel at 1.0.0, downloaded from their releases', async () => {
  const root = repository()
  const said = []
  const { asked, fetcher } = server(FOUR)
  await lockEntries({ root, wanted: wantedOf([]), fetcher, log: (line) => said.push(line) })

  const written = JSON.parse(lockText(root))
  assert.deepEqual(written, { format: 1, toolkits: { torno: entryOf('torno'), pino: entryOf('pino'), limite: entryOf('limite'), tunel: entryOf('tunel') } })
  assert.deepEqual(await readLock(root), written.toolkits)
  assert.equal(asked.length, 8)
  const lines = said.join('\n').split('\n')
  assert.equal(lines.filter((line) => / sha256 [0-9a-f]{64} {2}downloaded from https:\/\/github\.com\//.test(line)).length, 8)
  const { archive } = entryOf('pino')
  assert.ok(lines.includes(`  pino-1.0.0.tgz  sha256 ${archive.sha256}  downloaded from ${archive.url}`), said.join('\n'))
  assert.ok(lines.includes('pino 1.0.0'))
})

test('--from reads both files from the folder, asks nothing, and writes the final addresses', async () => {
  const root = repository()
  const from = folder('archives')
  for (const name of names('torno', '1.2.0')) writeFileSync(join(from, name), bytesOf(name))
  const said = []
  await lockEntries({ root, wanted: wantedOf(['torno@1.2.0']), from, fetcher: () => assert.fail('nothing is asked'), log: (line) => said.push(line) })
  const entry = entryOf('torno', '1.2.0')
  assert.deepEqual(JSON.parse(lockText(root)).toolkits, { torno: entry })
  assert.ok(said.join('\n').split('\n').includes(`  torno-1.2.0.test.tgz  sha256 ${entry.test.sha256}  read from ${from}, for ${entry.test.url}`), said.join('\n'))
})

test('other entries are kept, in their places', async () => {
  const root = repository(JSON.stringify({ format: 1, toolkits: { pino: OTHER, other: OTHER } }))
  const { fetcher } = server([['pino', '1.0.1'], ['limite', '1.0.0']])
  await lockEntries({ root, wanted: wantedOf(['pino@1.0.1', 'limite@1.0.0']), fetcher, log: () => {} })
  const { toolkits } = JSON.parse(lockText(root))
  assert.deepEqual(Object.keys(toolkits), ['pino', 'other', 'limite'])
  assert.deepEqual(toolkits.other, OTHER)
  assert.deepEqual(toolkits.pino, entryOf('pino', '1.0.1'))
})

test('one file that cannot be had writes nothing, and says which and why', async () => {
  const root = repository()
  const missing = `${base('limite', '1.0.0')}/limite-1.0.0.test.tgz`
  const said = []
  const failure = await lockEntries({ root, wanted: wantedOf([]), fetcher: server(FOUR, missing).fetcher, log: (line) => said.push(line) }).catch((e) => e)
  assert.equal(failure.message, `${missing}: the address answered 404, not the file`)
  assert.equal(lockText(root), EMPTY)
  assert.deepEqual(readdirSync(root), ['toolkits.lock.json'])
  assert.deepEqual(said, [])

  const from = folder('archives')
  writeFileSync(join(from, 'torno-1.0.0.tgz'), 'one of two')
  await assert.rejects(lockEntries({ root, wanted: wantedOf(['torno@1.0.0']), from, log: () => {} }), /there is no .*torno-1\.0\.0\.test\.tgz/)
  assert.equal(lockText(root), EMPTY)
})

test('a redirect that leaves https is refused', async () => {
  const root = repository()
  const fetcher = async () => new Response(null, { status: 302, headers: { location: 'http://example.com/x.tgz' } })
  await assert.rejects(lockEntries({ root, wanted: wantedOf(['torno@1.0.0']), fetcher, log: () => {} }), /redirected to one that is not https/)
  assert.equal(lockText(root), EMPTY)
})

test('a lock that cannot be read whole is not written over', async () => {
  for (const text of ['not json', '{ "format": 2, "toolkits": {} }']) {
    const root = repository(text)
    await assert.rejects(lockEntries({ root, wanted: wantedOf([]), fetcher: () => assert.fail('nothing is asked'), log: () => {} }), /toolkits\.lock\.json/)
    assert.equal(lockText(root), text)
  }
})

test('an id and a version are held to their shapes, and an id is named once', () => {
  assert.deepEqual(wantedOf([]), [{ id: 'torno', version: '1.0.0' }, { id: 'pino', version: '1.0.0' }, { id: 'limite', version: '1.0.0' }, { id: 'tunel', version: '1.0.0' }])
  for (const bad of [['torno'], ['torno@'], ['torno@1.0'], ['Torno@1.0.0'], ['../x@1.0.0'], ['torno@1.0.0/..'], ['torno@1.0.0', 'torno@1.0.1']]) {
    assert.equal(wantedOf(bad), null, bad.join(' '))
  }
})

test('the command writes the lock of its own checkout from a folder, and refuses what it does not know', () => {
  const root = repository()
  mkdirSync(join(root, 'scripts'))
  mkdirSync(join(root, 'host', 'src', 'main', 'toolkits'), { recursive: true })
  for (const path of ['scripts/lock-entries.mjs', 'scripts/fetch-toolkits.mjs', 'scripts/lock-words.mjs', 'host/src/main/toolkits/unpack.mjs']) {
    writeFileSync(join(root, path), readFileSync(new URL(`../${path}`, import.meta.url)))
  }
  const from = folder('archives')
  for (const [id, version] of FOUR) for (const name of names(id, version)) writeFileSync(join(from, name), bytesOf(name))
  const script = join(root, 'scripts', 'lock-entries.mjs')
  // From another folder, with the archives' folder given from there.
  const out = spawnSync(process.execPath, [script, '--from', '.'], { cwd: from, encoding: 'utf8' })
  assert.equal(out.status, 0, out.stderr)
  assert.deepEqual(Object.keys(JSON.parse(lockText(root)).toolkits), ['torno', 'pino', 'limite', 'tunel'])

  for (const args of [['--from'], ['--force'], ['torno'], ['--from', 'a', '--from', 'b']]) {
    const refused = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
    assert.equal(refused.status, 2, args.join(' '))
    assert.match(refused.stderr, /usage: node scripts\/lock-entries\.mjs \[--from <dir>\] \[<id>@<version>\.\.\.\]/)
  }
})
