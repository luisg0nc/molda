// Compare: two builds of one item, and what its kind says changed between them. The app picks the builds and refuses
// those it cannot draw; the kind's `diff` has the words. A diff that is missing, fails, is slow or answers too much
// leaves the two builds to be shown, with words that say so in the place of its lines.

import type { BuildRecord, KindDef } from '@molda/sdk'
import { type CompareAnswer, type CompareAsk, defaultPair, notKept } from '../shared/compare'
import type { ProjectInfo } from '../shared/project'
import { said, within } from '../shared/within'
import type { Builds } from './builds'
import { oneLine } from './builds/answer'
import { MOST_RECORDS } from './builds/records'
import type { Items } from './items'

/** How long a kind's `diff` is given. */
export const DIFF_TIMEOUT_MS = 30_000
/** The most bytes of a diff's `data`, as JSON. */
const DIFF_DATA_LIMIT = 1024 * 1024
/** The most lines of a diff that are said. */
export const MOST_DIFF_LINES = 200

export interface CompareDeps {
  items: Pick<Items, 'find'>
  /** Of the project that is open, which is the one asked about. */
  builds: Pick<Builds, 'latest' | 'out'>
  toolkitName(id: string): string
  log?(line: string): void
}

type Side = { record: BuildRecord; out: string }
type Said = { lines: string[]; data: unknown }

const refuse = (problem: string): CompareAnswer => ({ ok: false, problem })

/** What a diff answered, as it is passed on; or what is wrong with it, said of whoever answered it. */
function readDiff(value: unknown): Said | { wrong: string } {
  const unread = { wrong: 'gave no answer MOLDA could read about what changed' }
  const { lines, data } = (typeof value === 'object' && value !== null ? value : {}) as { lines?: unknown; data?: unknown }
  if (!Array.isArray(lines) || !lines.every((line) => typeof line === 'string')) return unread
  const told = lines.slice(0, MOST_DIFF_LINES).map(oneLine)
  if (lines.length > MOST_DIFF_LINES) told.push(`${lines.length - MOST_DIFF_LINES} more lines are left out.`)
  if (data === undefined) return { lines: told, data: null }
  let text: string | undefined
  try {
    text = JSON.stringify(data)
  } catch {
    // A circle, a big integer, a `toJSON` that throws.
  }
  if (text === undefined) return { wrong: 'answered data about what changed that is not JSON' }
  if (Buffer.byteLength(text) > DIFF_DATA_LIMIT) return { wrong: 'answered more than 1 MB of data about what changed' }
  return { lines: told, data: JSON.parse(text) as unknown }
}

/** It does not reject. */
async function whatChanged(deps: CompareDeps, name: string, ask: (signal: AbortSignal) => Promise<unknown>): Promise<Said> {
  /** Words in the place of the diff's lines, which are logged too. */
  const instead = (words: string): Said => {
    deps.log?.(words)
    return { lines: [words], data: null }
  }
  const stop = new AbortController()
  try {
    const done = await within(ask(stop.signal), DIFF_TIMEOUT_MS)
    if (!done) {
      stop.abort()
      return instead(`${name} did not say what changed in ${DIFF_TIMEOUT_MS / 1000} s.`)
    }
    const read = readDiff(done.value)
    return 'wrong' in read ? instead(`${name} ${read.wrong}.`) : read
  } catch (e) {
    return instead(`${name} could not say what changed: ${said(e)}`)
  }
}

/** `on` is what the session that asks was given of the toolkits (`Items`). It rejects only as `items.find` does. */
export async function compareBuilds(deps: CompareDeps, project: ProjectInfo, ask: CompareAsk, on?: ReadonlySet<string>): Promise<CompareAnswer> {
  const { item: id } = ask
  const found = await deps.items.find(project, id, on)
  if ('problem' in found) return refuse(`${id} cannot be compared: ${found.problem}.`)
  const { item, kind } = found
  if (!kind.build) return refuse(`${id} is not built, so it has no builds to compare.`)

  // All that is kept of them: the newest few hundred, and the newest good one beside them.
  const records = deps.builds.latest(id, MOST_RECORDS + 1)
  if (records.length === 0) return refuse(`${id} has no builds yet.`)
  const { from, to } = defaultPair(records, ask)
  if (to === undefined) return refuse(`${id} has no good build to compare.`)
  if (from === undefined) return refuse(`${id} has no good build before #${to} to compare it with.`)
  if (from === to) return refuse(`Pick two different builds: both are #${to}.`)

  /** A build's record and folder, or why it cannot be drawn. */
  const side = (number: number): Side | string => {
    const record = records.find((one) => one.number === number)
    if (!record) return `${id} has no build #${number}.`
    const out = deps.builds.out(id, number)
    return out === null ? notKept(number) : { record, out }
  }
  const older = side(from)
  if (typeof older === 'string') return refuse(older)
  const newer = side(to)
  if (typeof newer === 'string') return refuse(newer)

  const name = deps.toolkitName(item.toolkit)
  const diff: KindDef['diff'] = kind.diff?.bind(kind)
  const told: Said = diff
    ? await whatChanged(deps, name, async (signal) => diff({ ...item }, older, newer, { project: { ...project }, signal }))
    : { lines: [`${name} has no words for what changed`], data: null }
  // Builds that landed meanwhile may have taken a folder, and nothing is drawn of one that has gone.
  const gone = [from, to].find((number) => deps.builds.out(id, number) === null)
  return gone === undefined ? { ok: true, from, to, ...told } : refuse(notKept(gone))
}
