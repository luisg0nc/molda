// The shelf's rules, as main holds them and the window says them: a folder of its own outside any project, one folder
// to an entry, `<shelf>/<entry id>/` with `shelf.json` and the entry's files in `files/`. A copy of an entry in an item
// has `.shelf.json` beside its files, which says which entry and version it is.

import { z } from 'zod'
import { APP } from './app'

export const SHELF_ENTRY_ID = /^[a-z][a-z0-9_]{1,47}$/
export const SHELF_FILE = 'shelf.json'
/** The folder of an entry's files, in the entry's folder. */
export const SHELF_FILES = 'files'
export const COPY_FILE = '.shelf.json'
export const SHELF_FORMAT = 1
export const MOST_SHELF_ENTRIES = 500
export const MAX_SHELF_ENTRY_BYTES = 64 * 1024 * 1024
export const SHELF_READ_TIMEOUT_MS = 10_000
/**
 * The most characters of an entry's name, of the line its kind says as the agent is told it, and of each problem; and of
 * that line as it is kept for the person, who can open it whole.
 */
export const MAX_SHELF_NAME = 80
export const MAX_SHELF_LINE = 300
export const MAX_SHELF_LINE_KEPT = 2000
/** The most entries the agent's list holds, and the characters of each one's line there. */
export const MOST_LISTED_SHELF = 50
export const MAX_SHELF_LINE_LISTED = 120

/** `text` in at most `most` characters: a longer one is cut after a word, where it has one, and ends in `…`. */
export function cutWords(text: string, most: number): string {
  if (text.length <= most) return text
  const head = text.slice(0, most)
  const at = head.lastIndexOf(' ')
  return `${(at > 0 ? head.slice(0, at) : head.slice(0, most - 1)).trimEnd()}…`
}

/** Cut to `MAX_SHELF_LINE_KEPT` at the last space of any kind, and never ending in a line that is only a dash. */
function cutKept(text: string): string {
  if (text.length <= MAX_SHELF_LINE_KEPT) return text
  const head = text.slice(0, MAX_SHELF_LINE_KEPT)
  const at = head.search(/\s\S*$/)
  const lines = (at > 0 ? head.slice(0, at) : head.slice(0, MAX_SHELF_LINE_KEPT - 1)).trimEnd().split('\n')
  while (lines.length > 1 && ['-', ''].includes(lines[lines.length - 1]!.trim())) lines.pop()
  return `${lines.join('\n').trimEnd()}…`
}

/**
 * The line a shelf kind says, shaped to be kept: blank lines between paragraphs and lines that begin with `- ` are kept
 * (`\n\n` between paragraphs, `\n` between list items), any other run of whitespace is one space. Cut to
 * `MAX_SHELF_LINE_KEPT`.
 */
export function keptLine(text: string): string {
  const paragraphs = text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .map((paragraph) => {
      const lines: string[] = []
      for (const raw of paragraph.split('\n')) {
        const one = raw.replace(/[^\S\n]+/g, ' ').trim()
        if (one === '') continue
        if (one.startsWith('- ') || lines.length === 0) lines.push(one)
        else lines[lines.length - 1] += ` ${one}`
      }
      return lines.join('\n')
    })
    .filter((paragraph) => paragraph !== '')
  return cutKept(paragraphs.join('\n\n'))
}

const shelfFile = z.object({
  format: z.literal(SHELF_FORMAT),
  id: z.string().regex(SHELF_ENTRY_ID),
  toolkit: z.string().min(1),
  kind: z.string().min(1),
  name: z.string(),
  version: z.number().int().positive(),
  madeAt: z.string(),
  from: z.object({ project: z.string(), item: z.string() })
})

/** `shelf.json`. */
export type ShelfFile = z.infer<typeof shelfFile>

/**
 * `hash` is a fingerprint of the copy's files as they were when it was made or put (`copy.ts`, `fingerprint`), which says
 * later whether they were changed. A copy made before it was kept has none.
 */
const copyFile = z.object({ entry: z.string().regex(SHELF_ENTRY_ID), version: z.number().int().positive(), copiedAt: z.string(), hash: z.string().optional() })

/** `.shelf.json`, in an item's copy. */
export type CopyFile = z.infer<typeof copyFile>

function readAs<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    const read = schema.safeParse(JSON.parse(text))
    return read.success ? read.data : null
  } catch {
    return null
  }
}

const written = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

/** What a `shelf.json` says; null for one this app cannot read. */
export const readShelfFile = (text: string): ShelfFile | null => readAs(shelfFile, text)
export const writeShelfFile = (file: ShelfFile): string => written(file)
export const readCopyFile = (text: string): CopyFile | null => readAs(copyFile, text)
export const writeCopyFile = (copy: CopyFile): string => written(copy)

/** Names no copy goes into or comes from: version control's own, and the app's folder in a project. */
const KEPT_NAMES = new Set(['.git', APP.folder])

/**
 * The names of a folder inside an item, from a path written with `/`; null for what is none: no step of it leads
 * anywhere but down, and none is version control's or the app's.
 */
export function innerFolder(path: unknown): string[] | null {
  if (typeof path !== 'string' || /[\\\0]/.test(path)) return null
  const names = path.split('/')
  return names.every((name) => name !== '' && name !== '.' && name !== '..' && !KEPT_NAMES.has(name.toLowerCase())) ? names : null
}

/** An entry of the shelf, as the Shelf room, the window's overlay and the `shelf` tool are told of it. */
export interface ShelfRow {
  id: string
  name: string
  toolkit: string
  toolkitName: string
  kind: string
  kindName: string
  version: number
  /** When that version was put, as `shelf.json` says it. */
  madeAt: string
  /** What its kind says it is; '' when no kind is there to say. */
  line: string
  problems: string[]
  /** The items of the open project it can be put into, each with the version of the copy it holds, null for none. */
  items: Array<{ item: string; has: number | null }>
}

export interface ShelfListing {
  /** The shelf's folder. */
  dir: string
  entries: ShelfRow[]
}

/** A copy of an entry in an item of a project MOLDA knows. */
export interface ShelfUse {
  /** The project's folder, and what it is called. */
  dir: string
  project: string
  item: string
  /** The version the copy holds. */
  version: number
}

/** Each entry's copies, by its id. An entry that could not be looked for, with no kind to say where, is not there. */
export type ShelfUses = Record<string, ShelfUse[]>

/**
 * What `shelf:use` answers: the copy was made, or it was not written over because its files have changes of their own.
 * Any other refusal is thrown. `folder` is `<item>/<place>`, and `version` the one the copy would become.
 */
export type ShelfUseResult = { used: true } | { used: false; changes: { folder: string; version: number } }

/** The question the window asks before a copy with changes of its own is replaced: what is lost, and what it becomes. */
export const lostChangesWords = (folder: string, version: number): string =>
  `The copy in ${folder} has changes of its own. They will be lost, and the copy will become v${version}.`

export const olderWords =(version: number, item: string, has: number): string => `v${version} on the shelf, ${item} has v${has}`
