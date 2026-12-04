// The folders of the sets, `<project>/.molda/<toolkit>/exports/<item>/<build>/<export>-<key>/`, and which of them go.
// The host makes each, and deletes only those, each through no link (`own.ts`).

import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, renameSync, rmdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type ExportSet, MOST_EXPORT_RECORDS, safeName, sameNamesWords, setFolder, setId, setKey, toPrune } from '../../shared/exports'
import { oneFileTwice } from '../../shared/fileNames'
import type { ProjectInfo } from '../../shared/project'
import { FOLDER, ownFolderSync, whyNotOwnSync } from '../own'
import type { ExportStore } from './store'

/** The most files one set holds. */
const MOST_SET_FILES = 2000

/** A set's folder, each name from `.molda/` down. */
export const segmentsOf = (set: ExportSet): string[] => setFolder(set.toolkit, set.item, set.build, set.export, setKey(set.options, set.pieces))

export const setPath = (dir: string, set: ExportSet): string => join(dir, FOLDER, ...segmentsOf(set))

const standing = (path: string) => lstatSync(path, { throwIfNoEntry: false }) ?? null

/** Whether `name`, in `folder`, is a plain file reached through real folders alone. */
export function plainFile(folder: string, name: string): boolean {
  try {
    const steps = name.split('/')
    let path = folder
    return steps.every((step, i) => {
      path = join(path, step)
      const what = standing(path)
      return what !== null && (i === steps.length - 1 ? what.isFile() : what.isDirectory())
    })
  } catch {
    return false
  }
}

/** Whether the set's folder is there: a real one, with no link on the way to it. */
export function setStands(dir: string, set: ExportSet): boolean {
  try {
    return whyNotOwnSync(dir, ...segmentsOf(set)) === null && standing(setPath(dir, set))?.isDirectory() === true
  } catch {
    return false
  }
}

/** Whether it is there with every file it names. */
export const setWhole = (dir: string, set: ExportSet): boolean => setStands(dir, set) && set.files.every((name) => plainFile(setPath(dir, set), name))

/** Takes what is at `path` from its name, and says where it is now; null for nothing there. A link is moved, not followed. */
function away(path: string): string | null {
  if (!standing(path)) return null
  const to = join(dirname(path), `.gone-${randomUUID()}`)
  renameSync(path, to)
  return to
}

/** The folder of a set that is to be made, made, with nothing in it. Throws, with a plain reason, where it may not be. */
export function makeSetFolder(dir: string, segments: string[]): string {
  const folder = join(ownFolderSync(dir, ...segments.slice(0, -1)), segments.at(-1)!)
  const old = away(folder)
  if (old) void rm(old, { recursive: true, force: true }).catch(() => {})
  mkdirSync(folder)
  return folder
}

/**
 * Deletes a set's folder, and the folder of its build number once it is empty. It is gone from its name when this
 * returns; resolves once it is deleted. Behind a link nothing is touched, and a link in its own place is taken away,
 * not followed.
 */
export function removeSetFolder(dir: string, segments: string[]): Promise<void> {
  let gone: string | null = null
  try {
    if (whyNotOwnSync(dir, ...segments.slice(0, -1)) !== null) return Promise.resolve()
    gone = away(join(dir, FOLDER, ...segments))
  } catch (e) {
    return Promise.reject(e as Error)
  }
  return (async () => {
    if (gone) await rm(gone, { recursive: true, force: true })
    try {
      rmdirSync(join(dir, FOLDER, ...segments.slice(0, -1)))
    } catch {
      // It holds another set, or is gone.
    }
  })()
}

/** The files a `make` named, held to being plain files inside its folder. Throws, saying what is wrong. */
export function checkMade(folder: string, files: unknown): string[] {
  if (!Array.isArray(files) || files.length === 0) throw new Error('It made no file.')
  if (files.length > MOST_SET_FILES) throw new Error(`It named more than ${MOST_SET_FILES} files.`)
  const named = new Set<string>()
  for (const name of files as unknown[]) {
    if (!safeName(name)) throw new Error(`It named ${JSON.stringify(name)}, and ${JSON.stringify(name)} is not the name of a file in the set's folder.`)
    if (named.has(name)) throw new Error(`It named ${name} twice.`)
    if (!plainFile(folder, name)) throw new Error(`It named ${name}, and ${name} is not a file in the set's folder.`)
    named.add(name)
  }
  const twins = oneFileTwice([...named])
  if (twins) throw new Error(sameNamesWords(...twins))
  return [...named]
}

/**
 * Prunes the project's sets, by the one rule (`toPrune`): folder and record. Those whose folders are gone go with them,
 * and past `MOST_EXPORT_RECORDS`, the oldest that are neither kept nor running.
 */
export async function pruneSets(store: ExportStore, project: ProjectInfo, running: Set<string>): Promise<void> {
  const { sets } = store.read(project.id)
  const gone = sets.filter((set) => !running.has(setId(set)) && !setStands(project.dir, set))
  const there = sets.filter((set) => !gone.includes(set))
  const pruned = toPrune(there, running)
  const left = there.filter((set) => !pruned.includes(set))
  const over = left.filter((set) => !set.kept && !running.has(setId(set))).slice(0, Math.max(left.length - MOST_EXPORT_RECORDS, 0))
  const going = [...gone, ...pruned, ...over]
  if (going.length === 0) return
  const ids = new Set(going.map(setId))
  await store.change(project.id, (records) => {
    // One the person has kept meanwhile stays, while it is there.
    records.sets = records.sets.filter((set) => !ids.has(setId(set)) || (set.kept && !gone.some((one) => setId(one) === setId(set))))
  })
  const still = new Set(store.read(project.id).sets.map(setId))
  await Promise.all(going.filter((set) => !still.has(setId(set))).map((set) => removeSetFolder(project.dir, segmentsOf(set))))
}
