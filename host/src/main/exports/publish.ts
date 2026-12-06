// The writes into `<project>/exports/<item>/`: the files of the person's saved exports, under the same names every time.
// Every folder on the way is a real one, and no link is followed (`own.ts`'s rule). A file there is written over only
// when it is MOLDA's: listed in `exports.json` with the bytes it still has. Each file is written to a temporary name
// beside its place and renamed, so a program that watches it never reads half a file.

import { createHash, randomBytes } from 'node:crypto'
import { constants, lstatSync, mkdirSync, type Stats } from 'node:fs'
import { copyFile, open, readdir, rename, rm, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { APP_TITLE } from '../../shared/app'
import { EXPORTS_FOLDER, sameNamesWords } from '../../shared/exports'
import { apartIn, oneFileTwice, sameFile } from '../../shared/fileNames'
import type { ProjectInfo } from '../../shared/project'
import { plainFile } from './prune'
import type { ExportRecords, ExportStore, SavedExport, SavedFile } from './store'

/** A file that is not MOLDA's and stands where one of an export's goes, with the SHA-256 of what is there. */
export interface Foreign {
  name: string
  seen: string
}

/** Why nothing was written, in words for the person and the agent. */
export class NotWritten extends Error {
  constructor(
    message: string,
    readonly foreign: Foreign[] = []
  ) {
    super(message)
  }
}

/** A file of `exports/<item>/` as the person is told of it. */
export const shownAs = (item: string, name: string): string => `${EXPORTS_FOLDER}/${item}/${name}`

export const listed = (names: string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const standing = (path: string): Stats | null => lstatSync(path, { throwIfNoEntry: false }) ?? null

/**
 * The folder these names lead to from the project's, each a real folder. With `make`, each that is not there is made,
 * never the project's own; without it, null where one is not there.
 */
function folderAt(dir: string, names: string[], make: boolean): string | null {
  let path = dir
  for (let i = 0; i < names.length; i++) {
    path = join(path, names[i]!)
    let what = standing(path)
    if (what === null && make) {
      try {
        mkdirSync(path)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
      what = standing(path)
    }
    if (what === null) return null
    const shown = names.slice(0, i + 1).join('/')
    if (what.isSymbolicLink()) throw new NotWritten(`${shown} is a link: ${APP_TITLE} writes nothing through it.`)
    if (!what.isDirectory()) throw new NotWritten(`${shown} is a file, not a folder: ${APP_TITLE} writes nothing there.`)
  }
  return path
}

/** The project's exports folder, or an item's in it, to be shown. Throws where nothing has been written yet. */
export function exportsFolder(dir: string, item: string | null): string {
  const names = item === null ? [EXPORTS_FOLDER] : [EXPORTS_FOLDER, item]
  const folder = folderAt(dir, names, false)
  if (folder === null) throw new NotWritten(`Nothing has been written to ${names.join('/')}/ yet.`)
  return folder
}

async function hashOf(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const hash = createHash('sha256')
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk as Buffer)
    return hash.digest('hex')
  } finally {
    await file.close()
  }
}

/** What marks a file as the one that was looked at. */
const markOf = (what: Stats | null): string => (what ? `${what.ino} ${what.size} ${what.mtimeMs}` : '')

interface There {
  /** Of a plain file; null for nothing there. */
  sha256: string | null
  mark: string
}

const folders = (item: string, name: string): string[] => [EXPORTS_FOLDER, item, ...name.split('/').slice(0, -1)]
const pathOf = (dir: string, item: string, name: string): string => join(dir, EXPORTS_FOLDER, item, ...name.split('/'))

/** What stands where the file goes. Rejects for what is no plain file, and for a way there that is not MOLDA's to take. */
export async function lookAt(dir: string, item: string, name: string): Promise<There> {
  const none: There = { sha256: null, mark: '' }
  if (folderAt(dir, folders(item, name), false) === null) return none
  const path = pathOf(dir, item, name)
  const what = standing(path)
  if (what === null) return none
  if (!what.isFile()) throw new NotWritten(`${shownAs(item, name)} is not a plain file: ${APP_TITLE} writes nothing there.`)
  return { sha256: await hashOf(path), mark: markOf(what) }
}

export interface Publish {
  store: ExportStore
  project: ProjectInfo
  savedId: string
  /** The set's folder, and the files of it to write out. */
  from: string
  files: string[]
  build: number
  pieces: string[]
  /** Files the person said to replace, each by what was there when they said it. */
  allow: ReadonlyMap<string, string>
  /** What a saved export is called, for the words of a refusal. */
  nameOf(saved: SavedExport): string
  signal: AbortSignal
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')

/** The record of this name among `records`: the one spelled the same, else one that is the same file somewhere. */
const recordOf = <T extends { name: string }>(records: readonly T[], name: string): T | undefined =>
  records.find((one) => one.name === name) ?? records.find((one) => sameFile(one.name, name))

const has = (names: readonly string[], name: string): boolean => names.some((one) => sameFile(one, name))

/**
 * The recorded names that a run writing `files` takes the place of under another spelling, as the disk stands now: what
 * is there under the old name is the very file at the new one, or nothing. Where the disk tells the two apart, the old
 * file is another and stays recorded.
 */
function respelled(dir: string, item: string, recorded: readonly string[], files: readonly string[]): Set<string> {
  const gone = recorded.filter((old) => {
    const name = files.find((one) => sameFile(one, old))
    if (name === undefined || files.includes(old)) return false
    const was = standing(pathOf(dir, item, old))
    if (was === null) return true
    const now = standing(pathOf(dir, item, name))
    return now !== null && now.ino === was.ino && now.dev === was.dev
  })
  return new Set(gone)
}

/** For the same pieces as the last time, the files have the same names. */
function checkNames(saved: SavedExport, files: string[], pieces: string[]): void {
  const { last } = saved
  if (!last || last.build === 0 || !same(last.pieces, pieces)) return
  const before = last.files.filter((file) => !file.left).map((file) => file.name)
  const came = files.filter((name) => !has(before, name)).sort()
  const went = before.filter((name) => !has(files, name)).sort()
  if (came.length === 0 && went.length === 0) return
  const changes = [came.length ? `${listed(came)} came` : '', went.length ? `${listed(went)} went` : ''].filter(Boolean).join(', ')
  throw new NotWritten(
    `The files of ${saved.id} changed their names, though it makes the same pieces as for #${last.build}: ${changes}. Nothing was written. Remove the saved export and save it again to take the new names.`
  )
}

/** A file as it is staged beside its place, before it is renamed to it. */
const STAGED = /^\.[0-9a-f]{16}\.tmp$/
const stagedName = (): string => `.${randomBytes(8).toString('hex')}.tmp`

/**
 * Takes away what runs that never ended, as by a crash, left staged in an item's exports folder, at any depth. No link is
 * followed. What cannot be read or taken away stays. One run of an item publishes at a time, so none of it is another's.
 */
async function clearStaged(folder: string): Promise<void> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) await clearStaged(path)
    else if (entry.isFile() && STAGED.test(entry.name)) await rm(path, { force: true }).catch(() => {})
  }
}

/** Of two saved exports that name one file, the one that wrote it first has it. */
function checkOwners({ saved }: ExportRecords, mine: SavedExport, files: string[], nameOf: Publish['nameOf']): void {
  for (const other of saved) {
    if (other.id === mine.id || other.item !== mine.item) continue
    for (const name of files) {
      const theirs = recordOf(other.last?.files ?? [], name)?.name
      if (theirs === undefined) continue
      const also = theirs === name ? '' : `, and ${name} differs from it only ${apartIn(theirs, name)}`
      throw new NotWritten(`${shownAs(mine.item, theirs)} is written by the saved export ${other.id} (${nameOf(other)})${also}, so nothing was exported.`)
    }
  }
}

export const foreignWords = (item: string, names: string[]): string => {
  const one = names.length === 1
  return `${listed(names.map((name) => shownAs(item, name)))} ${one ? 'was' : 'were'} not written by ${APP_TITLE}, or ${one ? 'was' : 'were'} changed since, so nothing was exported. ${APP_TITLE} leaves ${one ? 'it' : 'them'} alone unless you choose Replace it or Remove it on the Export page.`
}

const savedIn = (records: ExportRecords, id: string): SavedExport => {
  const found = records.saved.find((one) => one.id === id)
  if (!found) throw new NotWritten('That saved export is not there any more.')
  return found
}

/**
 * Writes a saved export's files out, all or, for anything that stands in the way, none. Answers the files of earlier
 * runs that this one did not make, which stay.
 */
export async function publish(run: Publish): Promise<SavedFile[]> {
  const { store, project, savedId, from, files, build, pieces, allow, nameOf, signal } = run
  const records = store.read(project.id)
  const saved = savedIn(records, savedId)
  const { item } = saved
  // A set an older MOLDA made may hold two such files.
  const twins = oneFileTwice(files)
  if (twins) throw new NotWritten(sameNamesWords(...twins))
  checkNames(saved, files, pieces)
  checkOwners(records, saved, files, nameOf)

  // The way there is looked at whole before anything is made or written.
  folderAt(project.dir, [EXPORTS_FOLDER, item], false)
  const there = new Map<string, There>()
  const foreign: Foreign[] = []
  for (const name of files) {
    const found = await lookAt(project.dir, item, name)
    there.set(name, found)
    if (found.sha256 === null) continue
    const own = saved.last?.files.filter((file) => sameFile(file.name, name)) ?? []
    const mine =
      own.some((file) => file.sha256 === found.sha256 || file.next?.sha256 === found.sha256) ||
      records.orphans.some((one) => one.item === item && sameFile(one.name, name) && one.sha256 === found.sha256) ||
      [...allow].some(([allowed, seen]) => sameFile(allowed, name) && seen === found.sha256)
    if (!mine) foreign.push({ name, seen: found.sha256 })
  }
  if (foreign.length > 0) throw new NotWritten(foreignWords(item, foreign.map((one) => one.name)), foreign)

  const folder = folderAt(project.dir, [EXPORTS_FOLDER, item], false)
  if (folder !== null) await clearStaged(folder)

  // Asked before the renames, while what stands at both names is what was there.
  const recorded = [...(saved.last?.files ?? []), ...records.orphans.filter((one) => one.item === item)].map((one) => one.name)
  const replaced = respelled(project.dir, item, recorded, files)
  /** Whether a record of this name is of a file this run writes. */
  const written = (name: string): boolean => files.includes(name) || replaced.has(name)

  const staged: Array<{ name: string; temp: string; sha256: string }> = []
  try {
    for (const name of files) {
      signal.throwIfAborted()
      if (!plainFile(from, name)) throw new NotWritten(`${name} is not in its set any more: nothing was written.`)
      folderAt(project.dir, folders(item, name), true)
      const target = pathOf(project.dir, item, name)
      // A name of this run alone, and never through what may stand at it.
      const temp = join(dirname(target), stagedName())
      staged.push({ name, temp, sha256: '' })
      await copyFile(join(from, ...name.split('/')), temp, constants.COPYFILE_EXCL)
      const file = await open(temp, 'r+')
      try {
        await file.sync()
      } finally {
        await file.close()
      }
      staged.at(-1)!.sha256 = await hashOf(temp)
    }

    // Recorded before the renames: a run that stops half way leaves both the old bytes and the new known as MOLDA's.
    await store.change(project.id, (next) => {
      const mine = savedIn(next, savedId)
      const last = (mine.last ??= { build: 0, pieces: [], files: [] })
      for (const { name, sha256 } of staged) {
        const was = there.get(name)!.sha256
        const entry = last.files.find((file) => file.name === name) ?? last.files.find((file) => replaced.has(file.name) && sameFile(file.name, name))
        if (!entry) {
          last.files.push({ name, sha256, build })
          continue
        }
        if (was !== null && entry.next?.sha256 === was) entry.build = entry.next.build
        if (was !== null) entry.sha256 = was
        entry.next = { sha256, build }
      }
    })

    /** Where a staged file goes, while what stands there is what was looked at. */
    const targetOf = (name: string): string => {
      folderAt(project.dir, folders(item, name), false)
      const target = pathOf(project.dir, item, name)
      if (markOf(standing(target)) !== there.get(name)!.mark) throw new NotWritten(`${shownAs(item, name)} changed while it was being exported: it is left as it is.`)
      return target
    }
    // All of them before the first rename, so that one which changed refuses the whole with nothing moved. Each again
    // just before its own, since what changes during the renames is not written over either.
    for (const { name } of staged) targetOf(name)
    for (const { name, temp } of staged) await rename(temp, targetOf(name))
  } finally {
    await Promise.all(staged.map(({ temp }) => rm(temp, { force: true }).catch(() => {})))
  }

  // What earlier runs wrote and this one did not make stays, unless it is gone by hand.
  const rest: SavedFile[] = []
  for (const entry of savedIn(store.read(project.id), savedId).last?.files ?? []) {
    if (written(entry.name)) continue
    const found = await lookAt(project.dir, item, entry.name).catch(() => null)
    if (found && found.sha256 === null) continue
    const half = entry.next && found?.sha256 === entry.next.sha256 ? entry.next : null
    rest.push({ name: entry.name, sha256: half?.sha256 ?? entry.sha256, build: half?.build ?? entry.build, left: true })
  }
  await store.change(project.id, (next) => {
    savedIn(next, savedId).last = { build, pieces: [...pieces], files: [...staged.map(({ name, sha256 }) => ({ name, sha256, build })), ...rest] }
    next.orphans = next.orphans.filter((one) => !(one.item === item && written(one.name)))
  })
  return rest
}

/** Deletes one file of `exports/<item>/` the person said to, only while it has the bytes they were shown. */
export async function removeAt(dir: string, item: string, name: string, seen: string): Promise<void> {
  const found = await lookAt(dir, item, name)
  if (found.sha256 !== seen) throw new NotWritten(changedSince(item, name))
  await unlink(pathOf(dir, item, name))
}

export const changedSince = (item: string, name: string): string => `${shownAs(item, name)} has changed since it was offered: look again.`
