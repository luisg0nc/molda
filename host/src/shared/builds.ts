// How an item's builds stand, as main tells the window and whoever else asks, and the words both say of a build. What
// a build leaves behind is the SDK's `BuildRecord`.

import type { BuildProblem, BuildRecord, BuildState as ItemStanding } from '@molda/sdk'
import type { AlternateName } from './alternates'

/** Of each item the host keeps the folders of this many of its newest records, and the newest `ok` one's beside them. */
export const NEWEST_FOLDERS_KEPT = 5

export interface BuildState {
  item: string
  /**
   * `building` and `cancelled` are of the queue alone: `cancelled` is a build that newer changes made stale, from then
   * until the one that follows it starts. `ok` and `failed` are the last record's, and `idle` is an item with none.
   */
  status: 'idle' | 'building' | 'ok' | 'failed' | 'cancelled'
  /** Of the build the status is about; null when idle. */
  number: number | null
  startedAt?: string
  /** How long it took, once it has ended. */
  seconds?: number
  verdict?: string
  /** There is something drawn, of an older build, and the item's last word is not that build. */
  stale: boolean
  /** The newest good build whose folder is there, which the item's views draw (`ViewContext.build`); the window is told it. */
  good?: number
  /** The last build is ok and drew nothing, as one of an empty source does; the window is told it. */
  empty?: boolean
  /** The names and labels of the alternates of the build `good` names, when it has any; the window is told it. */
  alternates?: AlternateName[]
  /**
   * The picture the build `good` names answered for the item's card (`BuildAnswer.card`), as its path under the project's
   * `.molda/` with `/` (`<toolkit>/builds/<item>/<number>/<path>`); the window is told it, and draws it from there.
   */
  card?: string
  /** The version of the toolkit that made the newest good build, when its record's line says one and it is not the loaded toolkit's. */
  builtWith?: string
  /**
   * Of an item whose kind waits to be asked (the SDK's `Reads.onChange`): the items it reads whose newest good build is
   * newer than the one its newest good build read (the SDK's `BuildState.behind`).
   */
  behind?: string[]
  /** How many problems of each severity the last build had, when the status is its record's. */
  counts?: BuildRecord['counts']
  /** Of a build that is due: the items it waits for, whose builds are on their way (the SDK's `BuildState.waitsFor`). */
  waitsFor?: string[]
  /** Why the item is not built now, for a cause outside it (the SDK's `BuildState.blocked`); no build is on its way. */
  blocked?: string
  /**
   * Of a build that is due and waits for a turn of its kind (`KindDef.atOnce`): one of the builds that hold those turns,
   * when it is a build that goes on in a project that was left (`AwayBuild`).
   */
  waitsAway?: { item: string; project: string }
  /** Of a build that runs, of a kind whose builds are long (the SDK's `KindDef.long`): the person may cancel it. */
  long?: true
  /** Of a build that runs, when it has said what it is doing (the SDK's `BuildState.progress`). */
  progress?: BuildProgressNote
  /** How the item stands as a toolkit is told it, which its UI hears (`UiHost.builds.on`); the window is told it. */
  standing?: ItemStanding
}

/** The newest line of a build that runs, how far it is, 0 to 1, when it said, and since when the line has stood. */
export interface BuildProgressNote {
  line: string
  fraction?: number
  since: string
}

/**
 * A long build that goes on after its project was left (a close, or the open of another), until it ends; and, until the
 * project is opened again, one that has ended so. The Projects room shows each on its project's card.
 */
export interface AwayBuild {
  projectId: string
  /** The project's folder, by which the Projects room knows it. */
  dir: string
  /** The project's name as it was left. */
  project: string
  item: string
  number: number
  startedAt: string
  /** What it said last, while it runs. */
  progress?: BuildProgressNote
  /**
   * Once it has ended: `ok` and `failed` are its record's, and `stopped` is one that left none, with `why` (a source
   * changed while it built, or its toolkit went). One the person cancelled is no longer listed.
   */
  ended?: { at: string; status: 'ok' | 'failed' | 'stopped'; verdict?: string; why?: string }
}

/** `waits for solve, still building in lamp`: a build that waits for a turn an away build holds. */
export const waitsAwayWords = ({ item, project }: { item: string; project: string }): string => `waits for ${item}, still building in ${project}`

/** What the Projects room says of a build that goes on, or has ended since its project was left. */
export function awayWords({ item, number, progress, ended }: Pick<AwayBuild, 'item' | 'number' | 'progress' | 'ended'>): string {
  if (!ended) return `${item} #${number} is still building${progress ? `: ${progressWords(progress)}` : ''}`
  if (ended.status === 'ok') return `${item} #${number} built: ${ended.verdict ?? 'ok'}`
  if (ended.status === 'failed') return `${item} #${number} failed: ${ended.verdict ?? ''}`
  return `${item} stopped with no record: ${ended.why ?? 'it was stopped'}`
}

/** The notice when a build that went on has ended, while its project is not open. */
export function awayEndedWords(build: Pick<AwayBuild, 'item' | 'number' | 'project' | 'ended'>): string {
  const { item, number, project, ended } = build
  if (ended?.status === 'ok') return `${item} in ${project} has built #${number}: ${ended.verdict ?? 'ok'}`
  if (ended?.status === 'failed') return `${item} in ${project} failed, #${number}: ${ended.verdict ?? ''}`
  return `${item} in ${project} stopped with no record: ${ended?.why ?? 'it was stopped'}. It builds again when ${project} is opened, if it needs to.`
}

/**
 * What main asks the window before a quit of MOLDA loses a build of a long kind (`view:ask`,
 * kind `leave`): the question, a line for each build where there are several, and the two answers, `accept` losing
 * them. The window answers `{ yes }`.
 */
export interface LeaveQuestion {
  label: string
  lines: string[]
  accept: string
  cancel: string
}

/** A `LeaveQuestion` as it is sent: with how long main waits for the answer. */
export interface LeaveRequest extends LeaveQuestion {
  timeoutMs: number
}

/** The longest one call of `build_wait` waits, in seconds. */
export const LONGEST_WAIT_S = 120

const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)

/** `solving (50%)`, or the line alone for a build that has not said how far it is. */
export function progressWords({ line, fraction }: Pick<BuildProgressNote, 'line' | 'fraction'>, most = Infinity): string {
  // Rounded down, so that nothing reads 100% short of the end; the nudge keeps 0.57 from reading 56%.
  return fraction === undefined ? cut(line, most) : `${cut(line, most)} (${Math.floor(fraction * 100 + 1e-6)}%)`
}

/** A build that runs, as the words of a long one need it. */
export interface LongRunning {
  item: string
  number: number
  startedAt: string
  progress?: Pick<BuildProgressNote, 'line' | 'fraction'>
}

/** `Building: s1 #3, 2 min in: solving (50%).`: how long a long build has run at `now`, and its progress, cut to `most` when given. */
export function longRanLine({ item, number, startedAt, progress }: LongRunning, now: number, most?: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000))
  const ran = seconds < 60 ? `${seconds} s in` : `${Math.floor(seconds / 60)} min in`
  const doing = progress ? `: ${progressWords(progress, most).replace(/\.+$/, '')}` : ''
  return `Building: ${item} #${number}, ${ran}${doing}.`
}

/** A long build that runs, as a prompt tells the agent of it: the line above, and that `wait`, the tool, may be called again. */
export const longBuildLine = (one: LongRunning, now: number, wait: string, most?: number): string =>
  `${longRanLine(one, now, most)} It is a long build: call ${wait} again to keep waiting (${LONGEST_WAIT_S} s each), or go on; the next prompt says how it ended.`

/** `a`, `a and b` or `a, b and c`. */
export function listWords(items: readonly string[]): string {
  const last = items[items.length - 1]
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${last}` : last
}

/** `waits for a`, `waits for a and b` or `waits for a, b and c`. */
export const waitsWords = (items: readonly string[]): string => `waits for ${listWords(items)}`

/** `read a #3, b #2`, of what a record says its build read; null for one that read nothing. */
export function readWords(reads: Record<string, number> | undefined): string | null {
  const read = Object.entries(reads ?? {}).map(([id, number]) => `${id} #${number}`)
  return read.length > 0 ? `read ${read.join(', ')}` : null
}

/** An item that is blocked, and the words why. */
export interface BlockedItem {
  item: string
  words: string
}

/** `lid: Not built: box has no good build yet`. */
export const blockedLine = ({ item, words }: BlockedItem): string => `${item}: ${words}`

type Outcome = { status: string; counts?: BuildRecord['counts'] }

const some = (n: number, of: string): string => `${n} ${of}${n === 1 ? '' : 's'}`

/** `made, 3 errors, 1 warning` for a build that was made with errors; null for any other. */
export function madeWithErrors({ status, counts }: Outcome): string | null {
  if (status !== 'ok' || !counts?.error) return null
  const warnings = counts.warning ? [some(counts.warning, 'warning')] : []
  return ['made', some(counts.error, 'error'), ...warnings].join(', ')
}

/** What is said of an item that waits to be asked and is behind what it reads (`BuildState.behind`). */
export const behindWords = (items: readonly string[]): string => `Out of date: ${listWords(items)} built since.`

/** What is said of an item whose newest good build another version of its toolkit made (`BuildState.builtWith`). */
export const builtWithWords = (toolkit: string, version: string): string => `Built with ${toolkit} ${version}: Rebuild to bring it up to date`

/** How a build came out, as it is said after its number. */
export const outcomeWords = (build: Outcome): string => madeWithErrors(build) ?? build.status

/** The most problems said of one build. */
const MOST_TOLD = 5
/** The room a message is left at least, however much is said of where its problem is. */
const LEAST_MESSAGE = 40
const RANK = { error: 0, warning: 1, info: 2 }

const severityOf = ({ severity }: BuildProblem): keyof typeof RANK => (severity === 'warning' || severity === 'info' ? severity : 'error')

const rank = (problem: BuildProblem): number => RANK[severityOf(problem)]

/** What heads a line's message; an error has no such word. */
const HEADS = { error: '', warning: 'warning: ', info: 'note: ' }

/**
 * A build's problems as the agent is told them, one to a line of at most `limit` characters: at most 5, errors first,
 * then warnings, then notes (`info`), each with its number in the build, which `show` takes, and then how many more
 * there are. They may come from a record's file, so what is no problem is passed over.
 */
export function problemLines(problems: readonly BuildProblem[], limit: number): string[] {
  const all = problems
    .map((problem, i) => ({ problem, number: i + 1 }))
    .filter(({ problem }) => typeof problem?.message === 'string')
    .sort((a, b) => rank(a.problem) - rank(b.problem))
  const lines = all.slice(0, MOST_TOLD).map(({ problem, number }) => {
    const { message, ref, at } = problem
    const head = `  - problem ${number}: ${HEADS[severityOf(problem)]}`
    const where = `${typeof ref === 'string' ? ` (${ref})` : ''}${typeof at?.view === 'string' ? ` (in ${at.view})` : ''}`
    const room = Math.max(LEAST_MESSAGE, limit - head.length - where.length)
    return cut(`${head}${cut(message.replace(/\s+/g, ' ').trim(), room)}${where}`, limit)
  })
  return [...lines, ...(all.length > MOST_TOLD ? [`  - and ${all.length - MOST_TOLD} more`] : [])]
}

/** The folder of a toolkit's storage in a project that the builds' own folders are in (`main/builds/outs.ts`). */
export const BUILDS_FOLDER = 'builds'

/** Why a toolkit is given neither that folder nor anything in it as its storage, and no item has its name. */
export const BUILDS_ARE_THE_HOSTS = `${BUILDS_FOLDER} is the host's, for build folders`
