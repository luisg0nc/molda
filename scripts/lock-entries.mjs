// Writes entries of toolkits.lock.json from the files of the toolkits' releases:
//
//   node scripts/lock-entries.mjs [--from <dir>] [<id>@<version>...]
//
// With no id it is torno, pino, limite and tunel at 1.0.0. An entry's addresses are always the release's. Without `--from`
// both files of each are downloaded and hashed, as the fetch downloads them; with it they are read from `<dir>` by
// their names, which is how a lock is made before its releases are out. Other entries are kept. It is all or nothing.

import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, realpathSync } from 'node:fs'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { download, readLock } from './fetch-toolkits.mjs'

const USAGE = 'usage: node scripts/lock-entries.mjs [--from <dir>] [<id>@<version>...]'

const FIRST = ['torno', 'pino', 'limite', 'tunel'].map((id) => ({ id, version: '1.0.0' }))
// Both become parts of an address and of a file's name.
const NAMED = /^([a-z][a-z0-9-]{1,30})@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/

/** The toolkits `<id>@<version>...` asks for, or null where one is not that, or an id comes twice. */
export function wantedOf(args) {
  if (args.length === 0) return FIRST
  const wanted = args.map((arg) => NAMED.exec(arg))
  if (wanted.some((found) => !found) || new Set(wanted.map((found) => found[1])).size < wanted.length) return null
  return wanted.map(([, id, version]) => ({ id, version }))
}

async function hashOf(path) {
  const hash = createHash('sha256')
  try {
    for await (const piece of createReadStream(path)) hash.update(piece)
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`there is no ${path}`)
    throw e
  }
  return hash.digest('hex')
}

/** Writes the entries of `wanted` into the lock of the checkout at `root`, and says each once all are written. */
export async function lockEntries({ root, wanted, from, fetcher = fetch, log = console.log }) {
  const file = join(root, 'toolkits.lock.json')
  await readLock(root)
  const lock = JSON.parse(await readFile(file, 'utf8'))
  const said = []
  const work = from ? undefined : await mkdtemp(join(tmpdir(), 'molda-entries-'))
  try {
    for (const { id, version } of wanted) {
      const entry = { version }
      said.push(`${id} ${version}`)
      for (const [which, name] of [['archive', `${id}-${version}.tgz`], ['test', `${id}-${version}.test.tgz`]]) {
        const url = `https://github.com/luisg0nc/${id}/releases/download/v${version}/${name}`
        const sha256 = from
          ? await hashOf(join(from, name))
          : await download(url, join(work, name), fetcher).catch((e) => {
              throw new Error(`${url}: ${e.message}`, { cause: e })
            })
        entry[which] = { url, sha256 }
        said.push(`  ${name}  sha256 ${sha256}  ${from ? `read from ${from}, for` : 'downloaded from'} ${url}`)
      }
      lock.toolkits[id] = entry
    }
  } finally {
    if (work) await rm(work, { recursive: true, force: true })
  }
  const part = `${file}.${randomBytes(6).toString('hex')}.part`
  try {
    await writeFile(part, `${JSON.stringify(lock, null, 2)}\n`, { flag: 'wx' })
    await rename(part, file)
  } finally {
    await rm(part, { force: true })
  }
  for (const line of said) log(line)
}

async function main(args) {
  const rest = [...args]
  let from
  const at = rest.indexOf('--from')
  if (at >= 0) from = rest.splice(at, 2)[1]
  const wanted = wantedOf(rest)
  if ((at >= 0 && (!from || from.startsWith('--'))) || !wanted) {
    console.error(USAGE)
    process.exitCode = 2
    return
  }
  try {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    await lockEntries({ root, wanted, from: from && resolve(from) })
  } catch (e) {
    console.error(`toolkits.lock.json is as it was: ${e.message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
