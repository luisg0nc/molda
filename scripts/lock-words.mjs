// What is said where the lock's toolkits are needed and are not here, so that an empty toolkits.lock.json reads as what
// it is, and the one rule of what may then stand aside: only an exactly empty lock, one that names no toolkit, lets a
// spec, a chapter of the site or the package be left out, each saying so, with a line in its CI job's summary. Plain
// JavaScript with no dependency: the fetch says it while dependencies are installed, and the specs and the site's
// build say it too.

import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const EMPTY_LOCK = 'toolkits.lock.json is empty: it names no toolkit'

const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const notHere = (root, ids) => ids.filter((id) => !existsSync(join(root, 'toolkits', id, 'toolkit.json')))

/** Whether `<root>/toolkits.lock.json` is exactly empty: the format this tree reads, and no toolkit named. */
export function lockIsEmpty(root) {
  try {
    const lock = JSON.parse(readFileSync(join(root, 'toolkits.lock.json'), 'utf8'))
    const named = lock?.toolkits
    return lock?.format === 1 && typeof named === 'object' && named !== null && !Array.isArray(named) && Object.keys(named).length === 0
  } catch {
    return false
  }
}

/**
 * What of `ids` may be left out of a run: those not in `<root>/toolkits`, with why in words, where the lock is exactly
 * empty. Null where all are here, and under any other lock, where one that is not here is a failure (`toolkitsMissing`).
 */
export function standingAside(root, ids) {
  const missing = notHere(root, ids)
  if (missing.length === 0 || !lockIsEmpty(root)) return null
  return { ids: missing, why: toolkitsMissing(root, ids) }
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The E2E job's line, from its tests with their annotations; null where none stood aside. */
export function e2eAsideLine(tests) {
  const aside = tests.filter((one) => one.annotations.some((note) => note.type === 'skip' && note.description?.includes(EMPTY_LOCK)))
  if (aside.length === 0) return null
  const files = new Set(aside.map((one) => one.file)).size
  const [were, they] = aside.length === 1 ? ['was', 'it needs'] : ['were', 'they need']
  return `${count(aside.length, 'spec')} in ${count(files, 'file')} ${were} not run, since ${they} toolkits that are not here: ${EMPTY_LOCK}.`
}

/** The checks job's line, from the reasons of the site's skipped tests and the chapters left out; null where none was. */
export function siteAsideLine(reasons, chapters) {
  if (chapters.length === 0) return null
  const tests = reasons.filter((why) => why.includes(EMPTY_LOCK)).length
  const [many, were] = chapters.length === 1 ? ['chapter', 'was'] : ['chapters', 'were']
  return `The site's ${many} ${listed(chapters)} ${were} not built, and ${tests} of its tests ${tests === 1 ? 'was' : 'were'} not run: ${EMPTY_LOCK}.`
}

/** Says a line, and puts it in the CI job's summary where there is one. Nothing for null. */
export function summarise(line, env = process.env, say = console.log) {
  if (line === null) return
  say(line)
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`)
}

/** Why the toolkits of `ids` cannot be used from `<root>/toolkits`, in words, or null where each is there. */
export function toolkitsMissing(root, ids) {
  const missing = notHere(root, ids)
  if (missing.length === 0) return null
  const not = `${listed(missing.map((id) => `toolkits/${id}`))} ${missing.length === 1 ? 'is' : 'are'} not here`
  const locked = Object.keys(JSON.parse(readFileSync(join(root, 'toolkits.lock.json'), 'utf8')).toolkits ?? {})
  if (locked.length === 0) return `${not}: ${EMPTY_LOCK}, so \`pnpm install\` fetched none.`
  const unnamed = missing.filter((id) => !locked.includes(id))
  if (unnamed.length === 0) return `${not}: run pnpm install, which fetches what toolkits.lock.json names.`
  return `${not}, and toolkits.lock.json does not name ${listed(unnamed)}.`
}
