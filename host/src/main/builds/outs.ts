// The folder of each build: `<project>/.molda/<toolkit>/builds/<item>/<number>/`. The host makes it, empty, before the
// kind's `build` is called, and says when it goes. Every step to it is held to the rule of `own.ts`: nothing is made,
// read or deleted through a link. All of it is done at once, so that a folder is there or not as soon as anyone is
// told of its record; only the emptying of one that has gone is waited for.

import { randomUUID } from 'node:crypto'
import { type Dirent, lstatSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { BUILDS_FOLDER } from '../../shared/builds'
import { FOLDER, ownFolderSync, whyNotOwnSync } from '../own'

export { NEWEST_FOLDERS_KEPT } from '../../shared/builds'

/** What a folder that has gone is named until it is emptied. No build's number starts with a dot. */
const GONE = '.gone-'

const wayTo = (toolkit: string, item: string): [string, string, string] => [toolkit, BUILDS_FOLDER, item]

export const outPath = (dir: string, toolkit: string, item: string, number: number): string => join(dir, FOLDER, ...wayTo(toolkit, item), String(number))

/** By its path, how many running builds were handed each folder that is not to be pruned. */
const held = new Map<string, number>()

/**
 * Keeps a build's folder from being pruned, as while a build that was handed it runs. What this answers lets it go;
 * calling that again does nothing.
 */
export function holdOut(out: string): () => void {
  held.set(out, (held.get(out) ?? 0) + 1)
  let letGo = false
  return () => {
    if (letGo) return
    letGo = true
    const others = held.get(out)! - 1
    if (others > 0) held.set(out, others)
    else held.delete(out)
  }
}

export const isHeld = (out: string): boolean => held.has(out)

/** Whether a path is that of a file inside a build's folder, by its words. */
export function insideOut(out: string, path: string): boolean {
  if (!isAbsolute(path)) return false
  const way = relative(out, resolve(path))
  return way !== '' && way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/** The folder of a build, made, with nothing in it. Throws, with a plain reason, where it may not be made. */
export function makeOut(dir: string, toolkit: string, item: string, number: number): string {
  const parent = ownFolderSync(dir, ...wayTo(toolkit, item))
  // What a run that ended too soon left half emptied.
  for (const name of readdirSync(parent)) if (name.startsWith(GONE)) void rm(join(parent, name), { recursive: true, force: true }).catch(() => {})
  const out = join(parent, String(number))
  // Of a build of this number that was never recorded, as one under way when the app was killed.
  const old = away(parent, out)
  if (old) void rm(old, { recursive: true, force: true }).catch(() => {})
  mkdirSync(out)
  return out
}

/** Takes what is at `path` from its name, and says where it is now; null for nothing there. A link is moved, not followed. */
function away(parent: string, path: string): string | null {
  if (!lstatSync(path, { throwIfNoEntry: false })) return null
  const to = join(parent, `${GONE}${randomUUID()}`)
  renameSync(path, to)
  return to
}

/**
 * Deletes the folder of a build. It is gone from its name when this returns; resolves once it is deleted. Nothing is
 * deleted through a link, and for a folder that is not there nothing is done.
 */
export async function deleteOut(dir: string, toolkit: string, item: string, number: number): Promise<void> {
  const why = whyNotOwnSync(dir, ...wayTo(toolkit, item))
  if (why !== null) throw new Error(why)
  const out = outPath(dir, toolkit, item, number)
  const gone = away(join(dir, FOLDER, ...wayTo(toolkit, item)), out)
  if (gone) await rm(gone, { recursive: true, force: true })
}

/** The numbers of the item's builds whose folders are there: real folders, with no link on the way to them. */
export function standingOuts(dir: string, toolkit: string, item: string): Set<number> {
  let entries: Dirent[]
  try {
    if (whyNotOwnSync(dir, ...wayTo(toolkit, item)) !== null) return new Set()
    entries = readdirSync(join(dir, FOLDER, ...wayTo(toolkit, item)), { withFileTypes: true })
  } catch {
    return new Set()
  }
  return new Set(entries.filter((entry) => entry.isDirectory() && /^[1-9]\d*$/.test(entry.name)).map((entry) => Number(entry.name)))
}
