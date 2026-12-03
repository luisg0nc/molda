// What a person takes out of MOLDA from a build: the rules both sides use, and what the Export page is told.
//
// A set is the files one export of a toolkit made from one build, in a folder the host made under
// `<project>/.molda/<toolkit>/exports/`. A saved export is an export with its options and pieces chosen once, run
// again with a press, whose files go to `<project>/exports/<item>/` under the same names every time.

import { APP_TITLE } from './app'

/** Files one export of a toolkit made from one build. The host makes its folder, keeps its record, and prunes it. */
export interface ExportSet {
  item: string
  toolkit: string
  /** The export's id (`ExportDef.id`). */
  export: string
  build: number
  /** As `make` was handed them, defaults filled. */
  options: Record<string, unknown>
  /**
   * The pieces `make` was handed, [] for an export with no `pieces`. Two sets of one build with the same options and
   * other pieces are two sets.
   */
  pieces: string[]
  /** Paths inside the set's folder, as `make` answered them. */
  files: string[]
  verdict: string
  madeAt: string
  /** The person keeps it: never pruned. */
  kept: boolean
}

/** The record of the sets and the saved exports, under `.molda/`. It is kept in git. */
export const EXPORTS_FILE = 'exports.json'
/** The folder of a project that the files of saved exports go to. `exports` is a reserved id, so no item has it. */
export const EXPORTS_FOLDER = 'exports'
/** Of each item and export, the sets of this many of the newest builds that have one are kept, beside those kept. */
export const NEWEST_SETS_KEPT = 3
/** The most sets a project records. */
export const MOST_EXPORT_RECORDS = 500
/** The most saved exports a project holds. */
export const MOST_SAVED_EXPORTS = 100

const KEEP_RULE = `the newest ${NEWEST_SETS_KEPT} of each are kept, and those you keep.`
export const EXPORT_WORDS = {
  kept: 'Kept: never pruned',
  rule: KEEP_RULE,
  earlier: (build: number): string => `Made earlier from #${build}: nothing was made again.`,
  left: (name: string, from: number, now: number): string => `${name} is from #${from}: #${now} did not make it`
} as const

// SHA-256, here so that main and the window share one `optionsKey`: it answers at once, and the window has no Node.
const ROUND = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]

const turn = (x: number, by: number): number => (x >>> by) | (x << (32 - by))

export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const words = new Uint32Array((((bytes.length + 8) >> 6) + 1) * 16)
  bytes.forEach((byte, i) => (words[i >> 2]! |= byte << (24 - (i % 4) * 8)))
  words[bytes.length >> 2]! |= 0x80 << (24 - (bytes.length % 4) * 8)
  words[words.length - 2] = Math.floor((bytes.length * 8) / 2 ** 32)
  words[words.length - 1] = (bytes.length * 8) >>> 0
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const w = new Uint32Array(64)
  for (let at = 0; at < words.length; at += 16) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) {
        w[i] = words[at + i]!
        continue
      }
      const x = w[i - 15]!
      const y = w[i - 2]!
      w[i] = w[i - 16]! + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7]! + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10))
    }
    let [a, b, c, d, e, f, g, h] = state as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      const one = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + ROUND[i]! + w[i]!) >>> 0
      const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      h = g
      g = f
      f = e
      e = (d + one) >>> 0
      d = c
      c = b
      b = a
      a = (one + two) >>> 0
    }
    ;[a, b, c, d, e, f, g, h].forEach((value, i) => (state[i] = (state[i]! + value) >>> 0))
  }
  return state.map((value) => value.toString(16).padStart(8, '0')).join('')
}

/** A value as JSON with each object's keys in order. A list keeps its own. */
function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, one: unknown) =>
    one !== null && typeof one === 'object' && !Array.isArray(one)
      ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : one
  )
}

export const optionsKey = (options: Record<string, unknown>): string => sha256Hex(sortedJson(options)).slice(0, 8)

/** What a set is keyed by, beside its item, export and build. */
export const setKey = (options: Record<string, unknown>, pieces: readonly string[]): string => optionsKey({ options, pieces: [...pieces].sort() })

/** A set's folder, each name from `<project>/.molda/` down. */
export const setFolder = (toolkit: string, item: string, build: number, exportId: string, key: string): string[] => [toolkit, 'exports', item, String(build), `${exportId}-${key}`]

/** What names one set: its folder's path from `.molda/`. */
export const setId = (set: ExportSet): string => setFolder(set.toolkit, set.item, set.build, set.export, setKey(set.options, set.pieces)).join('/')

/**
 * The sets that go, by the one rule: of each item and export, those of the newest `NEWEST_SETS_KEPT` build numbers that
 * have one stay, and every set the person keeps, and every set whose job runs (`running`, by `setId`).
 */
export function toPrune(sets: ExportSet[], running: Set<string>): ExportSet[] {
  const group = (set: ExportSet): string => `${set.toolkit} ${set.item} ${set.export}`
  const builds = new Map<string, Set<number>>()
  for (const set of sets) builds.set(group(set), (builds.get(group(set)) ?? new Set()).add(set.build))
  const newest = new Map([...builds].map(([of, numbers]) => [of, new Set([...numbers].sort((a, b) => b - a).slice(0, NEWEST_SETS_KEPT))]))
  return sets.filter((set) => !set.kept && !running.has(setId(set)) && !newest.get(group(set))!.has(set.build))
}

/** A path of a file inside a folder, as it may be named: relative, with `/`, and no step that leads out or is odd. */
export function safeName(name: unknown): name is string {
  if (typeof name !== 'string' || name === '' || name.length > 500 || /[\u0000-\u001f\\]/.test(name)) return false
  return name.split('/').every((step) => step !== '' && step !== '.' && step !== '..' && step.length <= 255)
}

// Two names that are one file on any computer MOLDA runs on are one name on every computer: some take names that differ
// only in capitals, or in how an accented letter is stored, for one file. Whatever compares the names of exported files
// asks here. A record keeps a name as it was written.

/** A file's name as every computer tells it from another's. It takes no locale. */
export const fileKey = (name: string): string => name.normalize('NFC').toLowerCase().normalize('NFC')

/** Whether the two names are one file somewhere. */
export const sameFile = (one: string, other: string): boolean => fileKey(one) === fileKey(other)

/** The first two of these that are one file; null when each is its own. */
export function oneFileTwice(names: readonly string[]): [string, string] | null {
  const seen = new Map<string, string>()
  for (const name of names) {
    const before = seen.get(fileKey(name))
    if (before !== undefined) return [before, name]
    seen.set(fileKey(name), name)
  }
  return null
}

/** What sets apart two names that are one file, in words. */
export const apartIn = (one: string, other: string): string => (one.normalize('NFC') === other.normalize('NFC') ? 'in how an accented letter is stored' : 'in capital letters')

/** Why an export of both of these pieces is refused. */
export const samePiecesWords = (one: string, other: string): string =>
  `The pieces "${one}" and "${other}" differ only ${apartIn(one, other)}. Some computers take two file names that differ only like that for one file, so one piece's file would replace the other's. Rename one of the two, then export again. Nothing was written.`

/** Why files of these two names are not made or written. */
export const sameNamesWords = (one: string, other: string): string =>
  `It named ${one} and ${other}, which differ only ${apartIn(one, other)}. Some computers take two such names for one file. Nothing was written.`

type Newest = { number: number; status: 'ok' | 'failed' } | undefined

/** The number of a build newer than the exported one that failed; null for none, and for what was never exported. */
export const failedSince = (build: number, newest: Newest): number | null => (build > 0 && newest?.status === 'failed' && newest.number > build ? newest.number : null)

/** What a saved export's files are of, and whether the item has failed to build since. */
export function fromWords(build: number, newest: Newest): string {
  if (build === 0) return 'Not exported yet'
  const failed = failedSince(build, newest)
  return failed === null ? `from #${build}` : `from #${build}; #${failed} failed`
}

/** What tells how a saved export stands: what a row of the table is told of each. */
export interface SavedStand {
  id: string
  running: boolean
  /** The build its files are of: that of its last run. 0 while none has ended. */
  lastBuild: number
  /** A build newer than that one failed. */
  failed: number | null
  /** Why its last run was refused or failed. */
  problem: string | null
  /** The files that are not MOLDA's and stand where its own go. */
  inTheWay: number
  /** It has files in `exports/`. */
  written: boolean
}

/** How a saved export stands, from what wants the person most to what wants nothing. */
export const SAVED_STATES = ['file', 'refused', 'failed', 'behind', 'new', 'run', 'ok'] as const
export type SavedState = (typeof SAVED_STATES)[number]

export const STATE_WORDS: Record<SavedState, string> = {
  file: 'file in the way',
  refused: 'last run failed',
  failed: 'build failed since',
  behind: 'behind',
  new: 'not exported yet',
  run: 'running',
  ok: 'up to date'
}

/** `build` is the item's newest good one. */
export function savedState(saved: SavedStand, build: number | null): SavedState {
  if (saved.running) return 'run'
  if (saved.inTheWay > 0) return 'file'
  if (saved.problem !== null) return 'refused'
  if (saved.lastBuild === 0) return 'new'
  if (saved.failed !== null) return 'failed'
  return build !== null && saved.lastBuild < build ? 'behind' : 'ok'
}

/** The saved exports of an item counted by state, as its row and a fold say them. */
export function stateCounts(saved: readonly SavedStand[], build: number | null): Array<{ state: SavedState; words: string }> {
  const states = saved.map((one) => savedState(one, build))
  return SAVED_STATES.flatMap((state) => {
    const count = states.filter((one) => one === state).length
    return count === 0 ? [] : [{ state, words: `${count} ${state === 'file' ? 'with a file in the way' : STATE_WORDS[state]}` }]
  })
}

/** What the page says of the files that stand in a saved export's way, once, over the line of each. */
export const inTheWayWords = (item: string, count: number, where = ''): string =>
  `${count} files in ${EXPORTS_FOLDER}/${item}/ were not written by ${APP_TITLE}, or were changed since, so nothing was exported. ${APP_TITLE} leaves them alone unless you choose Replace it, Replace all or Remove it${where}.`

/** Something said of a saved export's pieces: a sentence, or one count with the names it is of. */
export interface SavedNote {
  says: string
  of?: string[]
}

export type SavedPieces = 'all' | string[]

/** One option of an export, as the page draws its field. */
export interface ExportField {
  name: string
  label: string
  type: 'number' | 'boolean' | 'enum'
  default: number | boolean | string
  /** Of an enum. */
  values?: string[]
  /** Of a number: whether it is a whole one, and its limits. */
  integer?: boolean
  min?: number
  max?: number
}

export interface ExportPiece {
  id: string
  name: string
}

/** One export of a toolkit, as it is offered for an item. */
export interface ExportOffered {
  id: string
  name: string
  line: string
  fields: ExportField[]
  /** What the toolkit says of it for the newest good build, and what it suggests saving. */
  advice: { line: string; suggest: Record<string, unknown> | null } | null
  /** The pieces of the newest good build; null for an export with none to choose. */
  pieces: ExportPiece[] | null
  /** Why its advice or its pieces could not be had. */
  problem: string | null
}

export interface SetView extends ExportSet {
  id: string
  name: string
  /** Its folder is not there any more: it goes at the next prune. */
  gone: boolean
  running: boolean
}

/**
 * A file of `exports/<item>/` the person is asked about. `foreign`: MOLDA did not write what is there, and a run was
 * refused for it. `left`: MOLDA wrote it, and the last run did not make it.
 */
export interface FileOffer {
  /** From the project's folder: `exports/<item>/<file>`. */
  file: string
  /** From `exports/<item>/`. */
  name: string
  why: 'foreign' | 'left'
  says: string
  /** The SHA-256 of what was there: Replace it and Remove it act only on that. */
  seen: string
}

export interface SavedView {
  id: string
  item: string
  export: string
  name: string
  options: Record<string, unknown>
  pieces: SavedPieces
  keepUpToDate: boolean
  /** `from #12; #13 failed`. */
  from: string
  /** The build its files are of: that of its last run. 0 while none has ended. */
  lastBuild: number
  /** A build newer than that one failed. */
  failed: number | null
  /** The files the last run made, from `exports/<item>/`. */
  files: string[]
  /** What the build has that it leaves out, and what it names or had that the build lacks. */
  notes: SavedNote[]
  offers: FileOffer[]
  /** Why the last run of it was refused or failed; null when it was not. */
  problem: string | null
  running: boolean
}

/** How a saved export of the page stands. */
export const standOf = (saved: SavedView): SavedStand => ({
  id: saved.id,
  running: saved.running,
  lastBuild: saved.lastBuild,
  failed: saved.failed,
  problem: saved.problem,
  inTheWay: saved.offers.filter((one) => one.why === 'foreign').length,
  written: saved.files.length > 0
})

/** An item as the Export page's table lists it. No toolkit is asked anything for it. */
export interface ExportRow {
  item: string
  toolkit: string
  /** The newest good build whose folder is kept; null for none. */
  build: number | null
  saved: SavedStand[]
}

/** The usual export of an item: the first its toolkit suggests, with those options and all its pieces. */
export interface UsualExport {
  export: string
  name: string
  /** The line of the advice that suggests it. */
  line: string
  options: Record<string, unknown>
}

export interface UsualAnswer {
  /** The build it was asked of; null for an item with no good build, which is asked nothing. */
  build: number | null
  usual: UsualExport | null
}

/** One item as the page shows it under the table. */
export interface ExportItemView {
  item: string
  toolkit: string
  /** The newest good build whose folder is kept; null for none. */
  build: number | null
  exports: ExportOffered[]
  /** The export the item opens on: its usual one, else the first; null with none. */
  first: string | null
  saved: SavedView[]
  sets: SetView[]
}

/** What one press of "Export" did with one saved export. */
export interface ExportReport {
  item: string
  saved: string
  name: string
  ok: boolean
  words: string
  /** The window's shorter words, where `words` names many files. */
  brief?: string
  /** It was refused for a file only the person can say to replace or remove. */
  needsPerson?: true
}
