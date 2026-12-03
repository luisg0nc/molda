// Which files of an item's folder are its sources, and the hash of each. What is passed over is said here once, for
// the watcher and for whoever reads the sources.

import { createHash } from 'node:crypto'
import { constants, type Dirent } from 'node:fs'
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { BuildRecord } from '@molda/sdk'
import { spelled } from '../exactName'

/** Folders that hold what tools make, never an item's sources. Every name that starts with a dot is passed over too. */
const PASSED_OVER = new Set(['__pycache__', 'node_modules', '.venv'])

export const ignoredName = (name: string): boolean => name.startsWith('.') || PASSED_OVER.has(name)

/** The largest source the history keeps. */
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024
/** The largest file that is a source: one over `MAX_SOURCE_BYTES` is hashed, so that a change to it is seen. */
export const MAX_HASHED_BYTES = 256 * 1024 * 1024
/** The most sources one build has: the first in the order the folder is walked. */
export const MOST_SOURCE_FILES = 2000

const OUT = 'a link that leads out of the item folder'
const UNREADABLE = 'cannot be read'
const MiB = 1024 * 1024
export const TOO_LARGE_TO_KEEP =`larger than ${MAX_SOURCE_BYTES / MiB} MiB, not kept`
const TOO_LARGE_TO_READ = `larger than ${MAX_HASHED_BYTES / MiB} MiB, not read`
const SHARED_LINK = 'a link, and a shared file is a regular file'
const tooMany = (most: number): string => `more than ${most} source files`
const NOT_KEPT = 'could not be kept in the history'

/** Is given the bytes a source's hash was made of. */
export type KeepFile = (hash: string, bytes: Uint8Array) => Promise<void>

/** One glob as a pattern: `**` is any number of folders, `*` and `?` stay in a name, `{a,b}` is either. */
function patternOf(glob: string): string {
  return glob
    .split(/(\*\*\/|\*\*|\*|\?|\{[^{}]*\})/)
    .map((part) => {
      if (part === '**/') return '(?:[^/]*/)*'
      if (part === '**') return '.*'
      if (part === '*') return '[^/]*'
      if (part === '?') return '[^/]'
      if (part.startsWith('{') && part.endsWith('}')) return `(?:${part.slice(1, -1).split(',').map(patternOf).join('|')})`
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('')
}

/** Whether a path inside an item's folder, written with `/`, matches one of the globs. */
export function sourceMatcher(globs: readonly string[]): (path: string) => boolean {
  const patterns = globs.map((glob) => new RegExp(`^${patternOf(glob)}$`))
  return (path) => patterns.some((pattern) => pattern.test(path))
}

export interface Sources {
  /** The SHA-256 of each source file, by its path inside the item. */
  sources: Record<string, string>
  /** The SHA-256 of each shared file (`KindDef.shared`), by its path from the project's folder. Empty for none. */
  shared: Record<string, string>
  /** Left out, with why: a shared file, which says `shared: true`, by its path from the project's folder, any other inside the item. */
  skipped: NonNullable<BuildRecord['skipped']>
}

/** What a kind shares across its items, and where to look for it. */
export interface SharedRead {
  /** The project's folder. */
  root: string
  globs: readonly string[]
  /** The folders of the project's items: what is inside one of them is that item's. */
  items: readonly string[]
}

/** Where a kind's shared files are looked for in a project, given the project's items; undefined for a kind that shares none. */
export function sharedRead(root: string, kind: { shared?: readonly string[] }, items: ReadonlyArray<{ dir: string }>): SharedRead | undefined {
  return kind.shared?.length ? { root, globs: kind.shared, items: items.map((item) => item.dir) } : undefined
}

/** The names of the project's folder that are never shared: what the host keeps there, and what it writes for the person. */
const NOT_SHARED = new Set(['exports'])

/** Whether two reads of an item's folder found the same sources, by their paths and hashes. */
export const sameSources = (a: Sources['sources'], b: Sources['sources']): boolean => {
  const paths = Object.keys(a)
  return paths.length === Object.keys(b).length && paths.every((path) => a[path] === b[path])
}

export const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/**
 * Reads the regular file at a path, which is no link by now, a chunk at a time, and says whether it was read whole:
 * false for one over `most` bytes. It rejects for anything else.
 */
async function readUpTo(path: string, most: number, chunk: (bytes: Buffer) => void): Promise<boolean> {
  // What was looked at may have been replaced since: no link is followed now, and nothing is waited for.
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const standing = await handle.stat()
    if (!standing.isFile()) throw new Error('not a file')
    if (standing.size > most) return false
    let length = 0
    // One that grows while it is read is read no further than one byte past the most (`end` is the last byte read).
    for await (const read of handle.createReadStream({ autoClose: false, end: most })) {
      length += (read as Buffer).length
      if (length > most) return false
      chunk(read as Buffer)
    }
    return true
  } finally {
    await handle.close()
  }
}

/** The bytes of the file at a path (`readUpTo`), or null for one too large to be kept. */
export async function bytesOf(path: string): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  return (await readUpTo(path, MAX_SOURCE_BYTES, (bytes) => chunks.push(bytes))) ? Buffer.concat(chunks) : null
}

/** The hash of a file too large to be kept, which is never held whole; null for one too large to be a source. */
async function largeHashOf(path: string): Promise<string | null> {
  const hash = createHash('sha256')
  return (await readUpTo(path, MAX_HASHED_BYTES, (bytes) => hash.update(bytes))) ? hash.digest('hex') : null
}

/**
 * The sources of the item whose folder is `dir`, and the ones left out, with why. A link that stays inside is read as
 * what it leads to; one that leads out is never read through. A linked folder inside is not walked, since what is in it
 * is found where it is. Null when `dir` is not a folder of its own. With `keep`, each source no larger than
 * `MAX_SOURCE_BYTES` is handed to it as it is hashed. One it rejects, and one too large to hand to it, keeps its hash,
 * which says what the item is, and is listed as left out too.
 *
 * With `shared`, the files of the project's folder that its globs match are read the same way, but a link is no shared
 * file, wherever it leads: it is listed as left out and not read. They come after the item's, by
 * their paths from the project's folder (`Sources.shared`), and counted with the sources in the `most` files. The folders
 * of the project's items, `exports/` and the names passed over are not looked into. A project folder that is not there
 * has no shared files.
 */
export async function readSources(dir: string, globs: readonly string[], keep?: KeepFile, shared?: SharedRead, most = MOST_SOURCE_FILES): Promise<Sources | null> {
  const standing = await lstat(dir).catch(() => null)
  // One that is there only in other capitals, as some computers answer for it, is not there.
  if (!standing?.isDirectory() || !(await spelled(dirname(dir), basename(dir))).exact) return null
  const found: Sources = { sources: {}, shared: {}, skipped: [] }
  /** `into` is the map the file is for, which says whose its path is: the item's sources or the shared files. */
  const skip = (into: Record<string, string>, path: string, why: string): void => void found.skipped.push({ path, why, ...(into === found.shared ? { shared: true as const } : {}) })

  let taken = 0
  // Of the files past the most, the first and how many: a line for each could fill the record.
  let past: { into: Record<string, string>; path: string; count: number } | null = null

  const take = async (into: Record<string, string>, path: string, file: string): Promise<void> => {
    if (taken === most) {
      past ??= { into, path, count: 0 }
      past.count++
      return
    }
    let bytes: Buffer | null
    let hash: string | null
    try {
      bytes = await bytesOf(file)
      hash = bytes ? hashOf(bytes) : await largeHashOf(file)
    } catch {
      return skip(into, path, UNREADABLE)
    }
    if (hash === null) return skip(into, path, TOO_LARGE_TO_READ)
    into[path] = hash
    taken++
    if (!bytes) return skip(into, path, TOO_LARGE_TO_KEEP)
    try {
      await keep?.(hash, bytes)
    } catch {
      skip(into, path, NOT_KEPT)
    }
  }

  /**
   * Walks the real folder `root`, taking the files `matches` into `into`. `passedOver` names the paths (from `root`, with
   * `/`) that are not looked into. `folders` says whether a link to a folder that leads out is listed as left out whether
   * or not its name matches, which is for an item's own folder, where all is a candidate. With `regular`, a link that
   * `matches` is no file, wherever it leads, and is listed as left out with `out`.
   */
  const scan = async (root: string, matches: (path: string) => boolean, into: Record<string, string>, out: string, folders: boolean, regular: boolean, passedOver: (path: string) => boolean): Promise<void> => {
    const link = async (path: string, at: string): Promise<void> => {
      if (regular) {
        if (matches(path)) skip(into, path, out)
        return
      }
      let target: string
      let isFolder: boolean
      try {
        target = await realpath(at)
        isFolder = (await stat(target)).isDirectory()
      } catch {
        if (matches(path)) skip(into, path, UNREADABLE)
        return
      }
      if (target !== root && !target.startsWith(root + sep)) {
        // What is in a folder is not looked at, so it may hold sources.
        if ((folders && isFolder) || matches(path)) skip(into, path, out)
      } else if (!isFolder && matches(path)) await take(into, path, target)
    }

    const walk = async (folder: string, under: string): Promise<void> => {
      let entries: Dirent[]
      try {
        entries = await readdir(folder, { withFileTypes: true })
      } catch (e) {
        if (under === '') throw e
        return skip(into, under.slice(0, -1), UNREADABLE)
      }
      // In the order of their names, so that two reads of one folder say the same.
      for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (ignoredName(entry.name)) continue
        const path = under + entry.name
        if (passedOver(path)) continue
        const at = join(folder, entry.name)
        if (entry.isSymbolicLink()) await link(path, at)
        else if (entry.isDirectory()) await walk(at, `${path}/`)
        else if (entry.isFile() && matches(path)) await take(into, path, at)
      }
    }

    await walk(root, '')
  }

  await scan(await realpath(dir), sourceMatcher(globs), found.sources, OUT, true, false, () => false)
  if (shared && shared.globs.length > 0) {
    const root = await realpath(shared.root).catch(() => null)
    const items = new Set(shared.items.map((item) => relative(shared.root, item).split(sep).join('/')))
    // A project folder that cannot be read has no shared files, and is no reason for a build to fail.
    if (root) await scan(root, sourceMatcher(shared.globs), found.shared, SHARED_LINK, false, true, (path) => NOT_SHARED.has(path) || items.has(path)).catch(() => {})
  }
  const over = past as { into: Record<string, string>; path: string; count: number } | null
  if (over) {
    const more = over.count - 1
    skip(over.into, over.path,more === 0 ? tooMany(most) : `${tooMany(most)}: this one and ${more} more are left out`)
  }
  return found
}
