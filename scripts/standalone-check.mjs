// Checks that a toolkit stands alone: copies `toolkits/<id>` to a folder under the system's temporary folder, without
// what was installed or built there, and in that copy installs from the toolkit's own lock, typechecks, tests and
// packs. It prints the archive's SHA-256. The four steps are the toolkit's own; none is MOLDA's.
//
//   node scripts/standalone-check.mjs torno --from <a checkout of torno's repository>
//
// Without `--from` it takes `toolkits/<id>/` as the toolkit's source. A toolkit that `pnpm install` fetched from the lock
// is a built release with no `package.json`, so that is for a toolkit whose source is kept in this tree.
//
// A toolkit that stands alone names `@molda/sdk` by the address of the file on a release of MOLDA's repository, with
// no range and no override (`sdk-address.mjs`), and its lock has to name that address, with its integrity. A copy of
// `toolkits/<id>/` is first put in that form, as its own repository will be. What runs is judged on the copy.
//
// `--local-sdk` is for before that release and for a contributor who works on the SDK too; no CI uses it. It packs
// `sdk/` into the temporary folder, points the copy's dependency at that file and installs with no frozen lock, so the
// other dependencies are not pinned either.
//
// `--keep <dir>` packs with `--test` and copies both archives into `<dir>`, once every step has passed.
//
// `--from <folder>` checks a folder that is the toolkit's own repository, in place of `toolkits/<id>/`, still in a copy.
// Its `package.json` is judged as it is committed: a range or an override for `@molda/sdk` is refused.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { byAddress, RELEASED, RELEASED_AS, SDK, SECTIONS, sdkManifestProblem, shown, written } from './sdk-address.mjs'

const USAGE = 'usage: node scripts/standalone-check.mjs <toolkit id> [--local-sdk] [--keep <dir>] [--from <folder>]'

/** What a checkout may hold that a fresh clone of the toolkit would not, and a clone's own history. */
const NOT_COPIED = new Set(['node_modules', '.venv', '__pycache__', '.pytest_cache', '.git'])

const unquoted = (key) => key.replace(/^'(.*)'$/, '$1')

/** The entries under a lock's `packages:`, each with its key and its `resolution:` line, if it has one. */
function packages(lock) {
  const found = []
  let inside = false
  for (const line of lock.split('\n')) {
    if (/^\S/.test(line)) inside = line.trimEnd() === 'packages:'
    if (!inside) continue
    const key = /^ {2}(\S.*):\s*$/.exec(line)
    if (key) found.push({ key: unquoted(key[1]), resolution: '' })
    const resolution = /^ {4}resolution: \{(.*)\}\s*$/.exec(line)
    if (resolution && found.length > 0) found.at(-1).resolution = resolution[1]
  }
  return found
}

/** Each `@molda/sdk` a lock holds: the address in its key, the one it fetches and its sha512 integrity. */
export function sdkLocked(lock) {
  return packages(lock)
    .filter(({ key }) => key.startsWith(`${SDK}@`))
    .map(({ key, resolution }) => ({
      address: key.slice(SDK.length + 1),
      fetched: /(?:^|, )tarball: ([^,]+)/.exec(resolution)?.[1],
      integrity: /(?:^|, )integrity: (sha512-[A-Za-z0-9+/]+=*)(?:,|$)/.exec(resolution)?.[1]
    }))
}

/**
 * Why a toolkit's `pnpm-lock.yaml` does not hold `@molda/sdk` to the released file, or null where it does. Anything it
 * cannot read as that is a problem: another host, a signed address GitHub redirected to, the registry, no integrity.
 */
export function sdkLockProblem(lock) {
  const entries = sdkLocked(lock)
  if (entries.length === 0) return `pnpm-lock.yaml has no ${SDK} package`
  for (const { address, fetched, integrity } of entries) {
    const locks = `pnpm-lock.yaml locks ${SDK}@${shown(address)}`
    if (!RELEASED.test(address)) return `${locks}, which is not ${RELEASED_AS}`
    if (fetched !== address) return `${locks} and fetches ${fetched ? shown(fetched) : 'no address'} for it`
    if (!integrity) return `pnpm-lock.yaml has no integrity for ${SDK}@${address}`
  }
  return null
}

/** Copies the toolkit at `source` to `copy`, as a fresh clone of it would be. */
export async function copyToolkit(source, copy) {
  await cp(source, copy, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (from) => {
      const path = relative(source, from)
      return path === '' || (!NOT_COPIED.has(basename(from)) && path !== 'dist' && !from.endsWith('.tgz'))
    }
  })
}

function pnpm(args, cwd) {
  return spawnSync('pnpm', args, { cwd, stdio: 'inherit' })
}

/** Runs one step, and throws naming it when it does not end well. */
export async function step(run, args, cwd, named = `pnpm ${args.join(' ')}`) {
  const { status, error } = await run(args, cwd)
  if (error) throw new Error(`${named} did not start: ${error.message}`)
  if (status !== 0) throw new Error(`${named} failed`)
}

/**
 * Puts the copy's `package.json` in the form that stands alone, or, of a toolkit's own repository (`committed`), holds
 * it to that form as it is.
 */
async function standAlone(copy, committed) {
  const file = join(copy, 'package.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  if (!committed) return writeFile(file, written(byAddress(manifest)))
  const problem = sdkManifestProblem(manifest)
  if (problem) throw new Error(problem)
}

/**
 * Installs the copy with `sdk/` as it is here, packed, in the SDK's place. The copy has its own manifest back
 * afterwards, so that the steps that follow judge the form that stands alone.
 */
async function installLocalSdk({ root, work, copy, run, say }) {
  const into = join(work, 'sdk')
  await mkdir(into)
  say(`pnpm -C sdk pack`)
  await step(run, ['pack', '--pack-destination', into], join(root, 'sdk'), 'pnpm -C sdk pack')
  const [tarball, ...more] = (await readdir(into)).filter((name) => name.endsWith('.tgz'))
  if (!tarball || more.length > 0) throw new Error('pnpm -C sdk pack did not leave one archive')

  const file = join(copy, 'package.json')
  const committed = await readFile(file, 'utf8')
  const manifest = JSON.parse(committed)
  for (const section of SECTIONS) {
    if (manifest[section]?.[SDK] !== undefined) manifest[section][SDK] = `file:${join(into, tarball)}`
  }
  await writeFile(file, written(manifest))
  try {
    say(`pnpm install --no-frozen-lockfile, with ${SDK} from ${tarball}`)
    await step(run, ['install', '--no-frozen-lockfile'], copy)
  } finally {
    await writeFile(file, committed)
  }
}

const idIn = async (folder) => JSON.parse(await readFile(join(folder, 'toolkit.json'), 'utf8'))

/**
 * Checks `toolkits/<id>` of the checkout at `root`, or the folder `from`, in a copy under `work`, and answers the
 * archive it packed there with its SHA-256, and the test archive's with `keep`, the folder both are copied into. `run`
 * is pnpm, handed its arguments and its folder.
 */
export async function check({ id, root, work, localSdk = false, keep, from, run = pnpm, log = console.log }) {
  const source = from ?? join(root, 'toolkits', id)
  await stat(join(source, 'package.json')).catch(() => {
    throw new Error(from ? `there is no package.json in ${from}` : `there is no toolkits/${id}/package.json`)
  })
  if (from) {
    const manifest = await idIn(from)
    if (manifest.id !== id) throw new Error(`toolkit.json in ${from} has the id ${manifest.id}, not ${id}`)
  }
  const copy = join(work, id)
  await copyToolkit(source, copy)
  await standAlone(copy, Boolean(from))
  const say = (named) => log(`\n== ${id}: ${named}`)
  const steps = [['typecheck'], ['test'], keep ? ['run', 'pack', '--test'] : ['run', 'pack']]
  if (localSdk) {
    await installLocalSdk({ root, work, copy, run, say })
  } else {
    const lock = await readFile(join(copy, 'pnpm-lock.yaml'), 'utf8').catch((e) => {
      if (e.code !== 'ENOENT') throw e
      throw new Error(`there is no pnpm-lock.yaml. Before the release of ${SDK} that it would name, use --local-sdk`)
    })
    const problem = sdkLockProblem(lock)
    if (problem) throw new Error(problem)
    steps.unshift(['install', '--frozen-lockfile'])
  }
  for (const args of steps) {
    say(`pnpm ${args.join(' ')}`)
    await step(run, args, copy)
  }
  const { version } = await idIn(copy)
  const packed = async (archive) => ({
    archive,
    sha256: createHash('sha256').update(await readFile(join(copy, archive))).digest('hex')
  })
  const made = await packed(`${id}-${version}.tgz`)
  if (!keep) return made
  made.test = await packed(`${id}-${version}.test.tgz`)
  await mkdir(keep, { recursive: true })
  for (const { archive } of [made, made.test]) await copyFile(join(copy, archive), join(keep, archive))
  return made
}

/** What is said of a toolkit that passed: a line for the archive, and one for the test archive where it was kept. */
export function stands(id, { archive, sha256, test }, localSdk = false) {
  const line = `${id} stands alone${localSdk ? ' with this checkout\'s sdk/' : ''}. ${archive}  sha256 ${sha256}`
  return test ? `${line}\n${test.archive}  sha256 ${test.sha256}` : line
}

/** The command's arguments, or null where they are not as the usage says. */
function read(args) {
  const read = { localSdk: false }
  const ids = []
  for (let i = 0; i < args.length; i++) {
    const folder = { '--keep': 'keep', '--from': 'from' }[args[i]]
    if (args[i] === '--local-sdk') read.localSdk = true
    else if (folder) {
      const value = args[++i]
      if (read[folder] !== undefined || !value || value.startsWith('--')) return null
      read[folder] = resolve(value)
    } else ids.push(args[i])
  }
  const [id, ...more] = ids
  return id && more.length === 0 && /^[a-z][a-z0-9-]*$/.test(id) ? { id, ...read } : null
}

async function main(args) {
  const asked = read(args)
  if (!asked) {
    console.error(USAGE)
    process.exitCode = 2
    return
  }
  const work = await mkdtemp(join(tmpdir(), 'molda-standalone-'))
  try {
    const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
    const made = await check({ ...asked, root, work })
    console.log(`\n${stands(asked.id, made, asked.localSdk)}`)
  } catch (e) {
    console.error(`\n${asked.id} does not stand alone: ${e.message}`)
    process.exitCode = 1
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
