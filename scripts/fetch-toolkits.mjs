// Fetches the toolkits that toolkits.lock.json pins into toolkits/<id>/, each with its test archive in
// toolkits/<id>/test/. A tool for development and for making the package, run by `pnpm install`; the app never runs it.
//
// toolkits/<id>/.lock-entry.json says which entry a folder was made from: while it is the lock's, nothing is done, and
// a folder without it is somebody's own and is never touched. An archive is kept in node_modules/.cache/molda-toolkits
// by its SHA-256 once it has been checked, and is unpacked by the host's own reader, so what the app refuses is
// refused here. A folder is made under toolkits/.fetch-* and renamed into place: it is whole or not there.
//
// MOLDA_NO_FETCH=1 skips all of it. Plain JavaScript with no dependency, as it runs while dependencies are installed.
//
// An empty lock fetches nothing and says so. `--for-package`, which `pnpm package` passes, refuses it: the package
// carries the lock's toolkits and no other, so it would go out with none.

import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, realpathSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { MAX_ARCHIVE_BYTES, unpack } from '../host/src/main/toolkits/unpack.mjs'
import { EMPTY_LOCK } from './lock-words.mjs'

const ENTRY_FILE = '.lock-entry.json'

const MOST_REDIRECTS = 5
/** Until the head of an answer, and then with no byte coming. */
const QUIET_MS = 30_000
const WHOLE_MS = 10 * 60_000
const REDIRECTS = new Set([301, 302, 303, 307, 308])

// An id and a hash become names of files here, so each is held to its shape.
const ID = /^[a-z][a-z0-9-]{1,30}$/
const SHA256 = /^[0-9a-f]{64}$/

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** An https address, or null for anything else. */
function https(address, base) {
  try {
    const url = new URL(address, base)
    return url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** The lock's toolkits, once all of it is as it must be. Rejects with why, before anything is asked or written. */
export async function readLock(root) {
  const refuse = (why) => {
    throw new Error(`toolkits.lock.json: ${why}`)
  }
  const text = await readFile(join(root, 'toolkits.lock.json'), 'utf8')
  let lock
  try {
    lock = JSON.parse(text)
  } catch (e) {
    refuse(`it is not JSON: ${e.message}`)
  }
  if (lock?.format !== 1) refuse('its format is not 1, the one this script reads')
  if (!isObject(lock.toolkits)) refuse('it has no "toolkits" object')
  for (const [id, entry] of Object.entries(lock.toolkits)) {
    if (!ID.test(id)) refuse(`${JSON.stringify(id)} is not a toolkit's id`)
    if (typeof entry?.version !== 'string' || entry.version === '') refuse(`${id} has no version`)
    for (const which of ['archive', 'test']) {
      const file = entry[which]
      if (typeof file?.url !== 'string' || !https(file.url)) refuse(`${id}.${which}.url must be an https address`)
      if (typeof file.sha256 !== 'string' || !SHA256.test(file.sha256)) {
        refuse(`${id}.${which}.sha256 must be 64 small hex digits`)
      }
    }
  }
  return lock.toolkits
}

/** What is at toolkits/<id>: nothing (`absent`), the folder of this entry (`current`), or one of another (`old`). */
async function lookAt(place, id, entry) {
  const refuse = () => {
    throw new Error(`toolkits/${id} is not one this script fetched: move it, or use MOLDA_TOOLKITS`)
  }
  let what
  try {
    what = await lstat(place)
  } catch (e) {
    if (e.code === 'ENOENT') return 'absent'
    throw e
  }
  // A link is not followed: it leads to a folder of the person's, whatever that folder holds.
  if (!what.isDirectory()) refuse()
  const held = await readFile(join(place, ENTRY_FILE), 'utf8').catch(refuse)
  try {
    return isDeepStrictEqual(JSON.parse(held), entry) ? 'current' : 'old'
  } catch {
    return 'old'
  }
}

const tooLarge = () => new Error(`the download is more than ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB, the most an archive may be`)

/** Saves an https address into `to`, following at most 5 redirects, each https. Answers the SHA-256 of what it saved. */
export async function download(address, to, fetcher) {
  const stop = new AbortController()
  const after = (ms, why) => setTimeout(() => stop.abort(new Error(why)), ms)
  const whole = after(WHOLE_MS, `the download took more than ${WHOLE_MS / 60_000} min`)
  let quiet
  const heard = () => {
    clearTimeout(quiet)
    quiet = after(QUIET_MS, `nothing came for ${QUIET_MS / 1000} s`)
  }
  let file
  try {
    let url = https(address)
    let response
    for (let redirects = 0; ; redirects++) {
      heard()
      response = await fetcher(url.href, { redirect: 'manual', signal: stop.signal })
      if (!REDIRECTS.has(response.status)) break
      await response.body?.cancel()
      if (redirects === MOST_REDIRECTS) throw new Error(`the address redirected more than ${MOST_REDIRECTS} times`)
      url = https(response.headers.get('location') ?? '', url)
      if (!url) throw new Error('the address redirected to one that is not https')
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      throw new Error(`the address answered ${response.status}, not the file`)
    }
    if (Number(response.headers.get('content-length') ?? 0) > MAX_ARCHIVE_BYTES) {
      await response.body.cancel()
      throw tooLarge()
    }
    file = await open(to, 'wx')
    const hash = createHash('sha256')
    let bytes = 0
    heard()
    // Leaving the loop by a throw cancels the body.
    for await (const piece of response.body) {
      bytes += piece.byteLength
      if (bytes > MAX_ARCHIVE_BYTES) throw tooLarge()
      hash.update(piece)
      await file.writeFile(piece)
      heard()
    }
    return hash.digest('hex')
  } catch (e) {
    if (stop.signal.aborted) throw stop.signal.reason
    // Node's fetch says only "fetch failed", and why in the cause.
    throw e.cause ? new Error(`${e.message}: ${e.cause.message}`) : e
  } finally {
    clearTimeout(whole)
    clearTimeout(quiet)
    await file?.close()
  }
}

async function hashOf(path) {
  const hash = createHash('sha256')
  try {
    for await (const piece of createReadStream(path)) hash.update(piece)
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
  return hash.digest('hex')
}

const notTheLocks = (url, got, want) => new Error(`${url} has the SHA-256 ${got}, and the lock says ${want}`)

/** The archive of the lock's `{ url, sha256 }`, in the cache: the one held there, or downloaded and checked. */
async function archive(cache, { url, sha256 }, fetcher, log) {
  const held = join(cache, `${sha256}.tgz`)
  if ((await hashOf(held)) === sha256) return held
  await mkdir(cache, { recursive: true })
  const part = `${held}.${randomBytes(6).toString('hex')}.part`
  try {
    log(`Downloading ${url}`)
    const got = await download(url, part, fetcher)
    if (got !== sha256) throw notTheLocks(url, got, sha256)
    await rename(part, held)
    return held
  } finally {
    await rm(part, { force: true })
  }
}

/** Unpacks an archive of toolkit `id` into `into`, which it makes, and answers the archive's top folder there. */
async function unpacked(file, { url, sha256 }, id, into) {
  await mkdir(into)
  const result = await unpack(file, into)
  // Of the bytes that were unpacked, whatever happened to the file in the cache since it was checked.
  if (result.sha256 !== sha256) throw notTheLocks(url, result.sha256, sha256)
  if (result.top !== id) throw new Error(`${url} has the top folder ${JSON.stringify(result.top)}, not ${id}`)
  return join(into, id)
}

/** Makes toolkits/<id>'s folder under `work`, whole: the toolkit, its test/ and the entry it was made from. */
async function make(work, id, entry, files) {
  const made = await unpacked(files.archive, entry.archive, id, join(work, 'archive'))
  const names = await readdir(made)
  for (const own of ['test', ENTRY_FILE]) {
    if (names.includes(own)) throw new Error(`the toolkit's archive has ${own} in it, which is the fetch's to put there`)
  }
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(made, 'toolkit.json'), 'utf8'))
  } catch (e) {
    throw new Error(`the toolkit's archive has no toolkit.json that can be read (${e.code ?? e.message})`)
  }
  for (const [key, want] of [['id', id], ['version', entry.version]]) {
    if (manifest?.[key] !== want) {
      throw new Error(`toolkit.json has the ${key} ${JSON.stringify(manifest?.[key])}, and the lock says ${JSON.stringify(want)}`)
    }
  }
  const tests = await unpacked(files.test, entry.test, id, join(work, 'test'))
  const held = await readdir(tests, { withFileTypes: true })
  if (held.length !== 1 || held[0].name !== 'test' || !held[0].isDirectory()) {
    throw new Error(`the test archive must hold ${id}/test/ alone`)
  }
  await rename(join(tests, 'test'), join(made, 'test'))
  await writeFile(join(made, ENTRY_FILE), `${JSON.stringify(entry, null, 2)}\n`, { flag: 'wx' })
  return made
}

/** Renames `made` to `place`. An older folder there is moved into `work` first, and back if the new one can't follow. */
async function swap(made, place, work, there) {
  if (there === 'absent') return rename(made, place)
  const old = join(work, 'old')
  await rename(place, old)
  try {
    await rename(made, place)
  } catch (e) {
    await rename(old, place)
    throw e
  }
}

/**
 * Brings toolkits/ under `root` to what its lock says. Every folder is looked at before anything is asked of the
 * network, so one that is not the script's stops the run with nothing changed. A toolkit that fails stops the run and
 * leaves its folder as it was. A folder of an id the lock no longer names is left alone.
 */
export async function fetchToolkits({ root, fetcher = fetch, env = process.env, log = console.log, forPackage = false }) {
  if (forPackage && Object.keys(await readLock(root)).length === 0) {
    throw new Error(`${EMPTY_LOCK}, so the package would carry none. Fill the lock before making a package.`)
  }
  if (env.MOLDA_NO_FETCH === '1') return log('MOLDA_NO_FETCH=1: the toolkits are not fetched.')
  const wanted = []
  const entries = Object.entries(await readLock(root))
  if (entries.length === 0) log(`${EMPTY_LOCK}, so none is fetched.`)
  for (const [id, entry] of entries) {
    const place = join(root, 'toolkits', id)
    const there = await lookAt(place, id, entry)
    if (there !== 'current') wanted.push({ id, entry, place, there })
  }
  const cache = join(root, 'node_modules', '.cache', 'molda-toolkits')
  for (const { id, entry, place, there } of wanted) {
    let work
    try {
      const files = {
        archive: await archive(cache, entry.archive, fetcher, log),
        test: await archive(cache, entry.test, fetcher, log)
      }
      await mkdir(join(root, 'toolkits'), { recursive: true })
      work = await mkdtemp(join(root, 'toolkits', '.fetch-'))
      await swap(await make(work, id, entry, files), place, work, there)
      log(`Fetched ${id} ${entry.version} into toolkits/${id}`)
    } catch (e) {
      throw new Error(`${id}: ${e.message}`, { cause: e })
    } finally {
      if (work) await rm(work, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await fetchToolkits({ root: resolve(dirname(fileURLToPath(import.meta.url)), '..'), forPackage: process.argv.includes('--for-package') })
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
