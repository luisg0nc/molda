// The fetch's tests. Each one runs on a root folder it makes in a temporary folder, with a fetcher of its own, so no
// request leaves the computer.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { unpack } from '../host/src/main/toolkits/unpack.mjs'
import { ustar } from '../sdk/bin/tar.mjs'
import { fetchToolkits, readLock } from './fetch-toolkits.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'fetch-toolkits.mjs')

const scratch = mkdtempSync(join(tmpdir(), 'molda-fetch-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
const folder = (name) => mkdtempSync(join(scratch, `${name}-`))

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (...path) => readFileSync(join(...path), 'utf8')

/** An archive of `files`, each path from the archive's start, with its text. */
const packed = (files) =>
  gzipSync(ustar(Object.entries(files).map(([path, text]) => ({ path, mode: 0o644, data: Buffer.from(text) }))))

const manifest = (id, version) => JSON.stringify({ id, version })

/** One version of a toolkit as released: its two archives, what the fetcher serves and the lock's entry. */
function release(id, version, { toolkit, testFiles, testArchive } = {}) {
  const base = `https://example.com/${id}/v${version}`
  const main = packed(toolkit ?? { [`${id}/toolkit.json`]: manifest(id, version), [`${id}/dist/main.js`]: `// ${version}\n` })
  const tests = testArchive ?? packed(testFiles ?? { [`${id}/test/fake.mjs`]: `// stand-in ${version}\n` })
  const urls = { archive: `${base}/${id}-${version}.tgz`, test: `${base}/${id}-${version}.test.tgz` }
  return {
    served: { [urls.archive]: main, [urls.test]: tests },
    entry: { version, archive: { url: urls.archive, sha256: sha256(main) }, test: { url: urls.test, sha256: sha256(tests) } }
  }
}

/** A repository's root with a lock of these entries. */
function repository(toolkits) {
  const root = folder('root')
  mkdirSync(join(root, 'toolkits', 'example'), { recursive: true })
  lock(root, toolkits)
  return root
}
const lock = (root, toolkits) => writeFileSync(join(root, 'toolkits.lock.json'), JSON.stringify({ format: 1, toolkits }))

/** A fetcher that serves `served` and counts what it is asked. A value that is a function makes the answer. */
function server(served) {
  const asked = []
  const fetcher = async (url, init) => {
    asked.push(url)
    assert.equal(init.redirect, 'manual')
    const held = served[url]
    if (held === undefined) return new Response(null, { status: 404 })
    return typeof held === 'function' ? held() : new Response(held)
  }
  return { asked, fetcher }
}

const run = (root, fetcher, env = {}) => fetchToolkits({ root, fetcher, env, log: () => {} })

const cacheOf = (root) => join(root, 'node_modules', '.cache', 'molda-toolkits')
const cached = (root) => (existsSync(cacheOf(root)) ? readdirSync(cacheOf(root)).sort() : [])
/** What there is under toolkits/, what a run left half done included. */
const toolkitsOf = (root) => readdirSync(join(root, 'toolkits')).sort()

test('fetches and unpacks an entry', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  await run(root, server(kit.served).fetcher)

  assert.deepEqual(toolkitsOf(root), ['example', 'kit'])
  assert.equal(read(root, 'toolkits/kit/dist/main.js'), '// 1.0.0\n')
  assert.deepEqual(JSON.parse(read(root, 'toolkits/kit/.lock-entry.json')), kit.entry)
  assert.deepEqual(cached(root), [`${kit.entry.archive.sha256}.tgz`, `${kit.entry.test.sha256}.tgz`].sort())
})

test('a second run downloads nothing', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  await run(root, server(kit.served).fetcher)
  writeFileSync(join(root, 'toolkits/kit/left-by-hand'), '')

  const second = server(kit.served)
  await run(root, second.fetcher)
  assert.deepEqual(second.asked, [])
  assert.equal(existsSync(join(root, 'toolkits/kit/left-by-hand')), true)
})

test('what the cache holds is not downloaded again', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  await run(root, server(kit.served).fetcher)
  rmSync(join(root, 'toolkits/kit'), { recursive: true })

  const second = server({})
  await run(root, second.fetcher)
  assert.deepEqual(second.asked, [])
  assert.equal(read(root, 'toolkits/kit/dist/main.js'), '// 1.0.0\n')
})

test('a cached file that is not what its name says is downloaded again', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  mkdirSync(cacheOf(root), { recursive: true })
  writeFileSync(join(cacheOf(root), `${kit.entry.archive.sha256}.tgz`), 'cut short')

  const { asked, fetcher } = server(kit.served)
  await run(root, fetcher)
  assert.deepEqual(asked, [kit.entry.archive.url, kit.entry.test.url])
  assert.equal(read(root, 'toolkits/kit/dist/main.js'), '// 1.0.0\n')
})

for (const which of ['archive', 'test']) {
  test(`a wrong sha256 leaves nothing (${which})`, async () => {
    const kit = release('kit', '1.0.0')
    const wrong = 'a'.repeat(64)
    const root = repository({ kit: { ...kit.entry, [which]: { ...kit.entry[which], sha256: wrong } } })

    await assert.rejects(run(root, server(kit.served).fetcher), (e) => {
      assert.match(e.message, /^kit: .*SHA-256/)
      assert.ok(e.message.includes(wrong))
      return true
    })
    assert.deepEqual(toolkitsOf(root), ['example'])
    // Only what was checked is kept: here the first archive, when it is the second that is wrong.
    assert.deepEqual(cached(root), which === 'test' ? [`${kit.entry.archive.sha256}.tgz`] : [])
  })
}

test('refuses a folder it did not fetch', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  mkdirSync(join(root, 'toolkits/kit'))
  writeFileSync(join(root, 'toolkits/kit/work.ts'), 'mine\n')

  const { asked, fetcher } = server(kit.served)
  await assert.rejects(run(root, fetcher), {
    message: 'toolkits/kit is not one this script fetched: move it, or use MOLDA_TOOLKITS'
  })
  assert.deepEqual(asked, [])
  assert.deepEqual(readdirSync(join(root, 'toolkits/kit')), ['work.ts'])
})

test('refuses a link, even to a folder it fetched', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  const elsewhere = folder('checkout')
  writeFileSync(join(elsewhere, '.lock-entry.json'), '{}')
  symlinkSync(elsewhere, join(root, 'toolkits/kit'))

  await assert.rejects(run(root, server(kit.served).fetcher), /not one this script fetched/)
  assert.deepEqual(readdirSync(elsewhere), ['.lock-entry.json'])
})

test('a folder it did not fetch stops the run before another is touched', async () => {
  const [first, second] = [release('alpha', '1.0.0'), release('kit', '1.0.0')]
  const root = repository({ alpha: first.entry, kit: second.entry })
  mkdirSync(join(root, 'toolkits/kit'))

  const { asked, fetcher } = server({ ...first.served, ...second.served })
  await assert.rejects(run(root, fetcher), /toolkits\/kit is not one this script fetched/)
  assert.deepEqual(asked, [])
  assert.deepEqual(toolkitsOf(root), ['example', 'kit'])
})

test('refuses an http url', async () => {
  for (const which of ['archive', 'test']) {
    const kit = release('kit', '1.0.0')
    const url = kit.entry[which].url.replace('https:', 'http:')
    const root = repository({ kit: { ...kit.entry, [which]: { ...kit.entry[which], url } } })
    const { asked, fetcher } = server(kit.served)
    await assert.rejects(run(root, fetcher), /https/)
    assert.deepEqual(asked, [])
    assert.deepEqual(toolkitsOf(root), ['example'])
  }
})

const to = (location) => () => new Response(null, { status: 302, headers: { location } })

test('follows a redirect to https, and refuses one to http', async () => {
  const kit = release('kit', '1.0.0')
  const { url } = kit.entry.archive
  const moved = 'https://files.example.com/kit.tgz'
  const root = repository({ kit: kit.entry })
  const good = server({ ...kit.served, [url]: to(moved), [moved]: kit.served[url] })
  await run(root, good.fetcher)
  assert.deepEqual(good.asked, [url, moved, kit.entry.test.url])

  const other = repository({ kit: kit.entry })
  const bad = server({ ...kit.served, [url]: to('http://files.example.com/kit.tgz') })
  await assert.rejects(run(other, bad.fetcher), /redirected.*https/)
  assert.deepEqual(bad.asked, [url])
  assert.deepEqual(cached(other), [])
})

test('refuses a sixth redirect', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  const { asked, fetcher } = server({ [kit.entry.archive.url]: to(kit.entry.archive.url) })
  await assert.rejects(run(root, fetcher), /more than 5 times/)
  assert.equal(asked.length, 6)
})

test('an answer that is not the file is refused', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  await assert.rejects(run(root, server({}).fetcher), /404/)
  assert.deepEqual(cached(root), [])
})

test('more than an archive may be is refused, by what it says and by what comes', async () => {
  const kit = release('kit', '1.0.0')
  const { url } = kit.entry.archive
  const says = () => new Response('x', { headers: { 'content-length': String(201 * 1024 * 1024) } })
  await assert.rejects(run(repository({ kit: kit.entry }), server({ [url]: says }).fetcher), /200 MB/)

  const piece = new Uint8Array(8 * 1024 * 1024)
  const comes = () => new Response(new ReadableStream({ pull: (c) => c.enqueue(piece) }))
  const root = repository({ kit: kit.entry })
  await assert.rejects(run(root, server({ [url]: comes }).fetcher), /200 MB/)
  assert.deepEqual(cached(root), [])
})

test('a download that stalls fails after 30 s, before its head and after it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const kit = release('kit', '1.0.0')
  // Each hears the signal as node's fetch does, and lets the 30 s pass once there is nothing left to give.
  const noHead = (url, { signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
      t.mock.timers.tick(30_000)
    })
  const noByte = async (url, { signal }) =>
    new Response(
      new ReadableStream(
        {
          pull(controller) {
            signal.addEventListener('abort', () => controller.error(signal.reason))
            t.mock.timers.tick(30_000)
          }
        },
        { highWaterMark: 0 }
      )
    )
  for (const stalled of [noHead, noByte]) {
    const root = repository({ kit: kit.entry })
    await assert.rejects(run(root, stalled), { message: 'kit: nothing came for 30 s' })
    assert.deepEqual(cached(root), [])
  }
})

test('a download that is cut leaves nothing', async () => {
  const kit = release('kit', '1.0.0')
  const cut = () => new Response(new ReadableStream({ pull: (c) => c.error(new Error('the connection was lost')) }))
  const root = repository({ kit: kit.entry })
  await assert.rejects(run(root, server({ [kit.entry.archive.url]: cut }).fetcher), /^Error: kit: .*the connection was lost/)
  assert.deepEqual(cached(root), [])
  assert.deepEqual(toolkitsOf(root), ['example'])
})

test('a changed version replaces the folder whole', async () => {
  const old = release('kit', '1.0.0', {
    toolkit: { 'kit/toolkit.json': manifest('kit', '1.0.0'), 'kit/only-in-the-old-one': 'x' }
  })
  const next = release('kit', '1.1.0')
  const root = repository({ kit: old.entry })
  await run(root, server(old.served).fetcher)

  lock(root, { kit: next.entry })
  await run(root, server(next.served).fetcher)
  assert.deepEqual(toolkitsOf(root), ['example', 'kit'])
  assert.deepEqual(readdirSync(join(root, 'toolkits/kit')).sort(), ['.lock-entry.json', 'dist', 'test', 'toolkit.json'])
  assert.equal(read(root, 'toolkits/kit/test/fake.mjs'), '// stand-in 1.1.0\n')
  assert.deepEqual(JSON.parse(read(root, 'toolkits/kit/.lock-entry.json')), next.entry)
})

test('a changed version that fails leaves the old folder', async () => {
  const old = release('kit', '1.0.0')
  const next = release('kit', '1.1.0')
  const root = repository({ kit: old.entry })
  await run(root, server(old.served).fetcher)

  lock(root, { kit: next.entry })
  await assert.rejects(run(root, server({ [next.entry.archive.url]: next.served[next.entry.archive.url] }).fetcher), /404/)
  assert.deepEqual(toolkitsOf(root), ['example', 'kit'])
  assert.equal(read(root, 'toolkits/kit/dist/main.js'), '// 1.0.0\n')
})

test('MOLDA_NO_FETCH skips', async () => {
  const kit = release('kit', '1.0.0')
  const root = repository({ kit: kit.entry })
  const { asked, fetcher } = server(kit.served)
  const said = []
  await fetchToolkits({ root, fetcher, env: { MOLDA_NO_FETCH: '1' }, log: (line) => said.push(line) })
  assert.deepEqual(asked, [])
  assert.deepEqual(toolkitsOf(root), ['example'])
  assert.match(said.join('\n'), /MOLDA_NO_FETCH/)

  // Run as the command it is, in the repository: it asks nothing there, whatever the lock holds.
  const done = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { ...process.env, MOLDA_NO_FETCH: '1' } })
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /MOLDA_NO_FETCH/)
})

test('an empty lock writes nothing', async () => {
  const root = repository({})
  await run(root, server({}).fetcher)
  assert.deepEqual(readdirSync(root).sort(), ['toolkits', 'toolkits.lock.json'])
  assert.deepEqual(toolkitsOf(root), ['example'])
})

test('the test archive lands in <id>/test', async () => {
  const kit = release('kit', '1.0.0', { testFiles: { 'kit/test/fake.mjs': 'a\n', 'kit/test/fixtures/one.json': '{}' } })
  const root = repository({ kit: kit.entry })
  await run(root, server(kit.served).fetcher)
  assert.equal(read(root, 'toolkits/kit/test/fake.mjs'), 'a\n')
  assert.equal(read(root, 'toolkits/kit/test/fixtures/one.json'), '{}')
})

test('a test archive with a link is refused as the host refuses it', async () => {
  // `tar.mjs` writes no link, so a file's header is made into one: the type, then the checksum over it.
  const tar = ustar([{ path: 'kit/test/fake.mjs', mode: 0o644, data: Buffer.alloc(0) }])
  tar.write('2', 156, 'ascii')
  tar.fill(' ', 148, 156)
  const sum = tar.subarray(0, 512).reduce((total, byte) => total + byte, 0)
  tar.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
  const testArchive = gzipSync(tar)

  const file = join(folder('link'), 'link.tgz')
  writeFileSync(file, testArchive)
  const hosts = await unpack(file, folder('into')).then(assert.fail, (e) => e.message)
  assert.match(hosts, /symbolic link/)

  const kit = release('kit', '1.0.0', { testArchive })
  const root = repository({ kit: kit.entry })
  await assert.rejects(run(root, server(kit.served).fetcher), { message: `kit: ${hosts}` })
  assert.deepEqual(toolkitsOf(root), ['example'])
})

const elsewhere = [
  ['an archive of another id', { toolkit: { 'other/toolkit.json': manifest('other', '1.0.0') } }, /top folder.*other/],
  ['a manifest of another id', { toolkit: { 'kit/toolkit.json': manifest('other', '1.0.0') } }, /"other"/],
  ['a manifest of another version', { toolkit: { 'kit/toolkit.json': manifest('kit', '0.9.0') } }, /"0\.9\.0"/],
  ['no manifest', { toolkit: { 'kit/dist/main.js': '' } }, /toolkit\.json/],
  ['an archive with a test folder', { toolkit: { 'kit/toolkit.json': manifest('kit', '1.0.0'), 'kit/test/x': '' } }, /test/],
  ["an archive with the fetch's own file", { toolkit: { 'kit/toolkit.json': manifest('kit', '1.0.0'), 'kit/.lock-entry.json': '{}' } }, /\.lock-entry\.json/],
  ['a test archive of another id', { testFiles: { 'other/test/fake.mjs': '' } }, /top folder.*other/],
  ['a test archive with more than test/', { testFiles: { 'kit/test/fake.mjs': '', 'kit/dist/main.js': '' } }, /test\/ alone/],
  ['a test archive whose test is a file', { testFiles: { 'kit/test': '' } }, /test\/ alone/]
]
for (const [name, made, why] of elsewhere) {
  test(`refuses ${name}`, async () => {
    const kit = release('kit', '1.0.0', made)
    const root = repository({ kit: kit.entry })
    await assert.rejects(run(root, server(kit.served).fetcher), (e) => {
      assert.match(e.message, /^kit: /)
      assert.match(e.message, why)
      return true
    })
    assert.deepEqual(toolkitsOf(root), ['example'])
  })
}

const good = release('kit', '1.0.0').entry
const locks = [
  ['a lock that is not JSON', '{', /not JSON/],
  ['another format', { format: 2, toolkits: {} }, /format/],
  ['no toolkits', { format: 1 }, /toolkits/],
  ['an id that is a path', { format: 1, toolkits: { '../up': good } }, /id/],
  ['an entry with no test archive', { format: 1, toolkits: { kit: { ...good, test: undefined } } }, /kit.*test/],
  ['a sha256 that is a path', { format: 1, toolkits: { kit: { ...good, archive: { ...good.archive, sha256: '../../x' } } } }, /sha256/],
  ['an entry with no version', { format: 1, toolkits: { kit: { ...good, version: undefined } } }, /version/]
]
for (const [name, held, why] of locks) {
  test(`refuses ${name}`, async () => {
    const root = repository({})
    writeFileSync(join(root, 'toolkits.lock.json'), typeof held === 'string' ? held : JSON.stringify(held))
    const { asked, fetcher } = server({})
    await assert.rejects(run(root, fetcher), why)
    assert.deepEqual(asked, [])
    assert.deepEqual(toolkitsOf(root), ['example'])
  })
}

test("the repository's own lock is one the script reads", async () => {
  await readLock(join(dirname(SCRIPT), '..'))
})
