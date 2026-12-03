// Makes the `pnpm-lock.yaml` of a toolkit's own repository against the released `@molda/sdk` its `package.json` names
// as a dependency, by the release's address:
//
//   node scripts/toolkit-lock.mjs <folder>
//
// The lock is made in a copy under the system's temporary folder, with an empty store. It has to name the SDK by that
// same address, with an integrity, and the toolkit has to stand alone with it (`standalone-check.mjs`, with no
// `--local-sdk`). Only then is `pnpm-lock.yaml` written into the folder, and nothing else of the folder is touched. A
// folder with a lock already is refused. No signed address's query is printed, in pnpm's words either.

import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { SDK, SECTIONS, sdkManifestProblem, shown } from './sdk-address.mjs'
import { check, copyToolkit, sdkLocked, sdkLockProblem, stands, step } from './standalone-check.mjs'

const LOCK = 'pnpm-lock.yaml'

/** `text` with no query, fragment, name or password in any address of it. */
export const redact = (text) =>
  text.replace(/(https?:\/\/)[^\s/?#'"]*@/g, '$1').replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g, '$1?…')

/** pnpm, with what it says passed on a line at a time, redacted. */
function pnpm(args, cwd) {
  return new Promise((done) => {
    const child = spawn('pnpm', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      createInterface({ input: from, crlfDelay: Infinity }).on('line', (line) => to.write(`${redact(line)}\n`))
    }
    child.on('error', (error) => done({ status: null, error }))
    child.on('close', (status) => done({ status }))
  })
}

async function readJson(folder, name) {
  const text = await readFile(join(folder, name), 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e
    throw new Error(`there is no ${name} in ${folder}`)
  })
  return JSON.parse(text)
}

const there = (path) =>
  lstat(path).then(
    () => true,
    (e) => {
      if (e.code !== 'ENOENT') throw e
      return false
    }
  )

/**
 * Makes the lock of the toolkit's repository at `folder`, working under `work`, and answers the standalone check's last
 * line. `root` is the checkout the check is of, and `run` is pnpm. Throws why, with the folder as it was.
 */
export async function toolkitLock({ folder, root, work, run = pnpm, log = console.log }) {
  const source = resolve(folder)
  const manifest = await readJson(source, 'package.json')
  if (await there(join(source, LOCK))) throw new Error(`${source} has a ${LOCK} already`)
  const unnamed = sdkManifestProblem(manifest)
  if (unnamed) throw new Error(unnamed)
  const named = SECTIONS.map((section) => manifest[section]?.[SDK]).find(Boolean)
  const { id } = await readJson(source, 'toolkit.json')

  const making = join(work, 'lock', id)
  await copyToolkit(source, making)
  log(`\n== ${id}: pnpm install, to make the lock`)
  await step(run, ['install', '--no-frozen-lockfile', '--store-dir', join(work, 'store')], making)
  const lock = await readFile(join(making, LOCK), 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e
    throw new Error(`pnpm install left no ${LOCK}`)
  })
  const problem = sdkLockProblem(lock)
  if (problem) throw new Error(problem)
  const locked = sdkLocked(lock)
  const other = locked.find(({ address }) => address !== named)
  if (other) throw new Error(`${LOCK} locks ${SDK}@${shown(other.address)}, and package.json names ${named}`)
  for (const { address, integrity } of locked) log(`${SDK}  ${address}\nintegrity  ${integrity}`)

  const checking = join(work, 'check')
  await mkdir(checking)
  const made = await check({ id, root, from: making, work: checking, run, log })
  await writeFile(join(source, LOCK), lock, { flag: 'wx' })
  return stands(id, made)
}

async function main(args) {
  const [folder, ...more] = args
  if (!folder || folder.startsWith('--') || more.length > 0) {
    console.error('usage: node scripts/toolkit-lock.mjs <folder>')
    process.exitCode = 2
    return
  }
  const work = await mkdtemp(join(tmpdir(), 'molda-lock-'))
  try {
    const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
    console.log(`\n${await toolkitLock({ folder, root, work })}`)
  } catch (e) {
    console.error(`\nno lock was written into ${resolve(folder)}: ${redact(e.message)}`)
    process.exitCode = 1
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
