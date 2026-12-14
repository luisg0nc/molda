import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fetchToolkits } from './fetch-toolkits.mjs'
import { e2eAsideLine, lockIsEmpty, siteAsideLine, standingAside, summarise, toolkitsMissing } from './lock-words.mjs'

const REPOSITORY = join(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'molda-lock-words-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** A repository's root with a lock of these ids and the folders of those that are `here`. */
function repository(locked, here = []) {
  const root = mkdtempSync(join(scratch, 'root-'))
  writeFileSync(join(root, 'toolkits.lock.json'), JSON.stringify({ format: 1, toolkits: Object.fromEntries(locked.map((id) => [id, {}])) }))
  mkdirSync(join(root, 'toolkits'))
  for (const id of here) {
    mkdirSync(join(root, 'toolkits', id))
    writeFileSync(join(root, 'toolkits', id, 'toolkit.json'), '{}')
  }
  return root
}

test('toolkits that are here are not missing, whatever the lock names', () => {
  assert.equal(toolkitsMissing(repository([], ['torno', 'pino']), ['torno', 'pino']), null)
})

test('with an empty lock, a toolkit that is not here is said to be so for that reason', () => {
  const why = toolkitsMissing(repository([], ['pino']), ['torno', 'pino', 'limite'])
  assert.match(why, /^toolkits\/torno and toolkits\/limite are not here: toolkits\.lock\.json is empty/)
  assert.match(toolkitsMissing(repository([]), ['torno']), /^toolkits\/torno is not here: toolkits\.lock\.json is empty/)
})

test('with a lock that names it, the way to it is the install', () => {
  assert.match(toolkitsMissing(repository(['torno']), ['torno']), /^toolkits\/torno is not here: run pnpm install/)
})

test('a lock that names others and not this one says so', () => {
  assert.match(toolkitsMissing(repository(['pino']), ['torno']), /toolkits\.lock\.json does not name torno/)
})

/** A repository's root whose lock is this text, with no toolkit. */
function written(text) {
  const root = repository([])
  writeFileSync(join(root, 'toolkits.lock.json'), text)
  return root
}

test('only a lock that names no toolkit is empty: one that cannot be read as that is not', () => {
  assert.equal(lockIsEmpty(repository([])), true)
  assert.equal(lockIsEmpty(repository(['torno'])), false)
  assert.equal(lockIsEmpty(repository(['somebody-elses'])), false)
  for (const text of ['', 'not JSON', '{}', '{ "format": 1 }', '{ "format": 2, "toolkits": {} }', '{ "format": 1, "toolkits": [] }', '{ "format": 1, "toolkits": null }', 'null']) {
    assert.equal(lockIsEmpty(written(text)), false, text)
  }
  assert.equal(lockIsEmpty(mkdtempSync(join(scratch, 'no-lock-'))), false)
})

test('with an exactly empty lock, what is not here may stand aside, in words', () => {
  const aside = standingAside(repository([], ['pino']), ['torno', 'pino', 'limite'])
  assert.deepEqual(aside.ids, ['torno', 'limite'])
  assert.equal(aside.why, toolkitsMissing(repository([], ['pino']), ['torno', 'pino', 'limite']))
})

test('what is here stands aside from nothing, whatever the lock says', () => {
  assert.equal(standingAside(repository([], ['torno']), ['torno']), null)
  assert.equal(standingAside(repository(['torno'], ['torno']), ['torno']), null)
})

test('with a lock that names any toolkit, nothing stands aside: what is not there is a failure', () => {
  for (const root of [repository(['torno']), repository(['pino']), repository(['torno', 'pino', 'limite']), written('{ "format": 1 }')]) {
    assert.equal(standingAside(root, ['torno']), null)
    assert.match(toolkitsMissing(root, ['torno']), /^toolkits\/torno is not here/)
  }
})

test("a job's summary has one line of what was not run and why, and none where all ran", () => {
  const why = 'toolkits/torno is not here: toolkits.lock.json is empty: it names no toolkit, so `pnpm install` fetched none.'
  const skip = (file, description) => ({ file, annotations: [{ type: 'skip', description }] })
  assert.equal(
    e2eAsideLine([skip('a.spec.ts', why), skip('a.spec.ts', why), skip('b.spec.ts', why), skip('c.spec.ts', 'no WebGL in this run'), { file: 'd.spec.ts', annotations: [] }]),
    '3 specs in 2 files were not run, since they need toolkits that are not here: toolkits.lock.json is empty: it names no toolkit.'
  )
  assert.match(e2eAsideLine([skip('a.spec.ts', why)]), /^1 spec in 1 file was not run, since it needs /)
  assert.equal(e2eAsideLine([skip('c.spec.ts', 'no WebGL in this run')]), null)
  assert.equal(
    siteAsideLine([why, why, 'no Chromium'], ['torno', 'pino', 'limite']),
    "The site's chapters torno, pino and limite were not built, and 2 of its tests were not run: toolkits.lock.json is empty: it names no toolkit."
  )
  assert.match(siteAsideLine([why], ['limite']), /^The site's chapter limite was not built, and 1 of its tests was not run: /)
  assert.equal(siteAsideLine(['no Chromium'], []), null)

  const file = join(mkdtempSync(join(scratch, 'summary-')), 'summary.md')
  const said = []
  summarise('first', { GITHUB_STEP_SUMMARY: file }, (line) => said.push(line))
  summarise('second', {}, (line) => said.push(line))
  summarise(null, { GITHUB_STEP_SUMMARY: file }, (line) => said.push(line))
  assert.equal(readFileSync(file, 'utf8'), 'first\n')
  assert.deepEqual(said, ['first', 'second'])
})

test("the Package job's first look at the lock: an empty one makes no package, in words, and any other goes on", () => {
  const look = (root, platform = 'linux') => {
    const outputs = join(root, 'outputs')
    const summary = join(root, 'summary')
    writeFileSync(outputs, '')
    writeFileSync(summary, '')
    mkdirSync(join(root, 'scripts'))
    for (const name of ['package-gate.mjs', 'lock-words.mjs']) cpSync(join(REPOSITORY, 'scripts', name), join(root, 'scripts', name))
    const as = `data:text/javascript,${encodeURIComponent(`Object.defineProperty(process,'platform',{value:'${platform}'})`)}`
    const run = spawnSync(process.execPath, ['--import', as, join(root, 'scripts', 'package-gate.mjs')], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: outputs, GITHUB_STEP_SUMMARY: summary } })
    return { status: run.status, said: run.stdout, outputs: readFileSync(outputs, 'utf8'), summary: readFileSync(summary, 'utf8') }
  }
  const empty = look(repository([]))
  assert.equal(empty.status, 0)
  assert.equal(empty.outputs, 'empty=true\n')
  assert.match(empty.summary, /^no package: the lock is empty\. .*so no AppImage or tar\.gz was made.*not run.*\n$/)
  assert.equal(empty.said, empty.summary)
  assert.match(look(repository([]), 'darwin').summary, /^no package: the lock is empty\. .*so no dmg or zip was made.*not run.*\n$/)
  for (const root of [repository(['torno']), written('not JSON')]) {
    assert.deepEqual(look(root), { status: 0, said: '', outputs: 'empty=false\n', summary: '' })
  }
})

// A spec that reaches into one of the lock's five, without which it would fail on a missing file or wait for a
// toolkit that never comes, says at its top that it needs it.
test('each spec that uses torno, pino, limite, tunel or guia says so', () => {
  const folder = join(REPOSITORY, 'host', 'e2e')
  const uses = /toolkits\/(torno|pino|limite|tunel|guia)\b|TOOLKITS, '(torno|pino|limite|tunel|guia)'|MOLDA_(TORNO|PINO|LIMITE|TUNEL|GUIA)_/g
  const silent = []
  let found = 0
  for (const name of readdirSync(folder).filter((name) => name.endsWith('.spec.ts'))) {
    const text = readFileSync(join(folder, name), 'utf8')
    const used = [...new Set([...text.matchAll(uses)].map((match) => (match[1] ?? match[2] ?? match[3]).toLowerCase()))]
    if (used.length === 0) continue
    found += 1
    const said = /^needsToolkits\((.*)\)$/m.exec(text)?.[1] ?? ''
    const left = used.filter((id) => !said.includes(`'${id}'`))
    if (left.length > 0) silent.push(`${name}: ${left.join(', ')}`)
  }
  assert.ok(found > 0, 'no spec uses them any more: take this test with them')
  assert.deepEqual(silent, [])
})

test('the install goes on with an empty lock, and says that it is empty', async () => {
  const said = []
  await fetchToolkits({ root: repository([]), env: {}, log: (line) => said.push(line), fetcher: () => assert.fail('nothing is asked') })
  assert.deepEqual(said, ['toolkits.lock.json is empty: it names no toolkit, so none is fetched.'])
})

test('a fetch for a package refuses an empty lock, in words, as the command pnpm package runs', async () => {
  const run = () => fetchToolkits({ root: repository([]), env: {}, forPackage: true, log: () => {} })
  await assert.rejects(run(), /toolkits\.lock\.json is empty.*package would carry none/)
  // MOLDA_NO_FETCH skips the fetch, not the refusal: the package is made of the lock either way.
  await assert.rejects(fetchToolkits({ root: repository([]), env: { MOLDA_NO_FETCH: '1' }, forPackage: true, log: () => {} }), /is empty/)

  const root = repository([])
  mkdirSync(join(root, 'scripts'))
  mkdirSync(join(root, 'host', 'src', 'main', 'toolkits'), { recursive: true })
  for (const path of ['scripts/fetch-toolkits.mjs', 'scripts/lock-words.mjs', 'host/src/main/toolkits/unpack.mjs']) cpSync(join(REPOSITORY, path), join(root, path))
  const out = spawnSync(process.execPath, [join(root, 'scripts', 'fetch-toolkits.mjs'), '--for-package'], { encoding: 'utf8' })
  assert.equal(out.status, 1)
  assert.match(out.stderr, /^toolkits\.lock\.json is empty/)
})
