import { createHash, randomBytes } from 'node:crypto'
import { constants, lstatSync, mkdirSync, type Stats } from 'node:fs'
import { copyFile, link, lstat, mkdir, open, readdir, rename, rm, rmdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ItemInfo } from '@molda/sdk'
import { APP, APP_TITLE } from '../shared/app'
import type { ProjectInfo } from '../shared/project'
import { PROJECT_FILE } from '../shared/projectFile'
import { ITEM_ID } from '../shared/ref'
import { writeFileAtomic } from './atomic'
import { ignoredName } from './builds/sources'

// `<project>/.molda/`: the one folder of a project MOLDA writes into. Its name comes from here and nowhere else,
// and so is the rule every write there is held to: it is a real folder inside the project. A link in its place
// (a project cloned or copied from elsewhere may hold one) would have MOLDA write wherever it leads, outside
// the project; a file in its place is nothing to write into. Either is refused before anything is written, with
// a sentence the person can act on, and the window is told of it once for each folder.
//
// The folders MOLDA keeps under it (`chat`, and one for each toolkit) are held to the
// same rule by the same function: whoever writes or deletes there names the folder, and a link in its place is
// refused before anything is written or deleted, and told once.
//
// What MOLDA writes outside `.molda/` is the project's own file, at its root (`writeProjectFile`), and an item's source
// files when the person goes back to a build (`writeItemFiles`).

/** The name of MOLDA's own folder in a project's folder. */
export const FOLDER = APP.folder

/**
 * Who hears of a folder that is not MOLDA's own: the project's folder, the refusal, and which folder under
 * `.molda` it is of (`chat`); null for `.molda` itself, where nothing of the project is kept.
 */
export type NotOwnListener = (dir: string, message: string, inside: string | null) => void

/** The folders the window was told of, by their paths. */
const told = new Set<string>()
let listener: NotOwnListener | null = null

/** Who is told, once for each folder, that it is not MOLDA's own to write into. Null for no one, and whoever is named next is told anew. */
export function onNotOwn(cb: NotOwnListener | null): void {
  listener = cb
  told.clear()
}

function refused(dir: string, path: string, inside: string | null, message: string): Error {
  if (!told.has(path)) {
    told.add(path)
    try {
      listener?.(dir, message, inside)
    } catch {
      // Whoever listens is not a reason to say something else of the folder.
    }
  }
  return new Error(message)
}

/** What is at a path, a link not followed; null for nothing. */
const standing = (path: string) => lstatSync(path, { throwIfNoEntry: false }) ?? null

/**
 * What stands at `<dir>/.molda` and the names under it: the folder MOLDA may write into, or why it may not.
 * With `make`, each folder that is not there is made on the way down, and then looked at as any other. One at a
 * time, never with its parents: a project folder that is gone is not brought back.
 */
function look(dir: string, inside: string[], make = false): { folder: string } | { path: string; name: string | null; message: string } {
  // Each is one folder's name: nothing else may be joined to the path, or the walk would not see every step of it.
  const wrong = inside.find((name) => name === '' || name === '.' || name === '..' || name.includes('/'))
  if (wrong !== undefined) throw new Error(`${JSON.stringify(wrong)} is not the name of a folder in ${join(dir, FOLDER)}: ${APP_TITLE} writes nothing there.`)
  let path = join(dir, FOLDER)
  for (let depth = 0; ; depth++) {
    let what = standing(path)
    if (what === null && make) {
      try {
        mkdirSync(path)
      } catch (e) {
        // Made by someone else meanwhile: what it is, is looked at next.
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      }
      what = standing(path)
    }
    // Not there: nothing under it is either, and whoever writes makes real folders.
    if (what === null) return { folder: join(dir, FOLDER, ...inside) }
    const name = depth === 0 ? null : inside.slice(0, depth).join('/')
    if (what.isSymbolicLink()) {
      const message =
        name === null
          ? `${path} is a link, not a folder of ${APP_TITLE}'s own inside the project: ${APP_TITLE} writes nothing there. Put a real folder in its place.`
          : `${path} is a link, not a folder of ${APP_TITLE}'s own inside the project: ${APP_TITLE} writes nothing there and deletes nothing through it. Take the link away.`
      return { path, name, message }
    }
    if (!what.isDirectory()) return { path, name, message: `${path} is a file, not a folder: ${APP_TITLE} writes nothing there. Remove it.` }
    if (depth === inside.length) return { folder: path }
    path = join(path, inside[depth])
  }
}

/**
 * `<dir>/.molda`, when MOLDA may write there: it is a real folder, or not there yet (whoever writes makes it).
 * Rejects, with a plain reason, when a link or a file is in its place. Asked before every write under it.
 *
 * With names after the folder (`ownFolder(dir, 'chat')`), the folder of that name under it, held to the
 * same at every step down, and made when it is not there: asked before every write into it and before every
 * delete in it. Whoever only reads asks `whyNotOwn`, which makes nothing. A name that is not one folder's
 * (`..`, one with a `/`) is refused.
 */
export async function ownFolder(dir: string, ...inside: string[]): Promise<string> {
  return ownFolderSync(dir, ...inside)
}

/** `ownFolder` for whoever cannot wait: it throws where that one rejects. */
export function ownFolderSync(dir: string, ...inside: string[]): string {
  return asked(dir, inside, inside.length > 0)
}

/** `ownFolder`, saying whether what is not there is made. */
function asked(dir: string, inside: string[], make: boolean): string {
  const found = look(dir, inside, make)
  if ('folder' in found) return found.folder
  throw refused(dir, found.path, found.name, found.message)
}

/**
 * Why MOLDA may not use `<dir>/.molda/...`, or null when it may, said to the caller alone: the window is not told, so
 * that what is only read, or shown elsewhere, does not use up the one time it is told of a folder.
 */
export async function whyNotOwn(dir: string, ...inside: string[]): Promise<string | null> {
  return whyNotOwnSync(dir, ...inside)
}

/** `whyNotOwn` for whoever cannot wait. */
export function whyNotOwnSync(dir: string, ...inside: string[]): string | null {
  const found = look(dir, inside)
  return 'folder' in found ? null : found.message
}

/**
 * Writes `<dir>/molda.json` whole or not at all. A project folder that
 * is gone stays gone, and the write rejects. Only `ProjectBook` calls it, which first holds the file to what it read
 * (`projectFile.ts`).
 */
export function writeProjectFile(dir: string, text: string): Promise<void> {
  return writeFileAtomic(join(dir, PROJECT_FILE), text, { makeFolder: false })
}

/** The last `writeOwn` of each file: the folder check is awaited before `writeFileAtomic` has the path, so the line is kept here, taken before any await. */
const saves = new Map<string, Promise<void>>()

/**
 * Writes `<dir>/.molda/<name>` whole or not at all (`writeFileAtomic`), once the folder is known to be MOLDA's own.
 * Writes of one file land in the order `writeOwn` was called, however long each folder check takes.
 * `.molda` is made when it is not there, never the project folder: one that is gone stays gone, and the write rejects.
 */
export function writeOwn(dir: string, name: string, data: string | Uint8Array): Promise<void> {
  const key = join(dir, FOLDER, name)
  const save = (saves.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => writeFileAtomic(join(asked(dir, [], true), name), data, { makeFolder: false }))
    .finally(() => {
      if (saves.get(key) === save) saves.delete(key)
    })
  saves.set(key, save)
  return save
}

/** Whether this is the path of a file inside a folder, written with `/`, with nothing hidden on the way. */
export const isItemPath = (path: string): boolean => !path.includes('\0') && path.split('/').every((name) => name !== '' && !name.startsWith('.'))

const lookedAt = (path: string): Promise<Stats | null> =>
  lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })

/** The name `writeItemFiles` gives what it puts beside a file while it works. */
const LEFT_BESIDE = /^\..+\.molda-back-[0-9a-f]{6}$/

/**
 * Takes away what a write that never finished left in an item's folder, as a crash does: the files of those names, where
 * a source can be. No link is followed, and no hidden folder nor one of what tools make is entered. What cannot be read
 * or taken away stays.
 */
async function clearLeft(dir: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory() && !ignoredName(entry.name)) await clearLeft(path)
    else if (entry.isFile() && LEFT_BESIDE.test(entry.name)) await rm(path, { force: true }).catch(() => {})
  }
}

/** A file `writeItemFiles` was to write over did not have the bytes it was told, or was not there: nothing is written. */
export class ChangedMeanwhile extends Error {
  constructor(readonly path: string) {
    super(`${path} changed while it was being written: nothing is written`)
  }
}

/** Whether a file, a plain one, has the bytes of this SHA-256. */
async function holds(path: string, sha256: string): Promise<boolean> {
  if (!(await lstat(path)).isFile()) return false
  const hash = createHash('sha256')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk as Buffer)
  } finally {
    await file.close()
  }
  return hash.digest('hex') === sha256
}

/** Puts a file at `target` under a second name, over nothing; a copy where the file system has no such thing. */
const placeNew = (from: string, target: string): Promise<void> =>
  link(from, target).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'EEXIST') throw e
    return copyFile(from, target, constants.COPYFILE_EXCL)
  })

/**
 * Writes and removes files of an item's folder, all of it or nothing: what Go back does. No link is followed on the way,
 * and the item's folder is not made. Each file is first written whole beside its place, as
 * `.<name>.molda-back-<6 hex>`; then all are renamed into place, and the removals come last. A failure before the
 * renames takes the temporary files away, and nothing was written. One after them puts every file back as it was, from
 * a second name each old file was given meanwhile, and rejects. What an earlier write left behind goes first
 * (`clearLeft`): whoever writes sees to it that no other write of the item runs.
 *
 * `over` holds a file written to the bytes it must have as it is replaced, by their SHA-256: what stands there is renamed
 * aside in one step and only then judged, and the new file is put in place by a link, which writes over nothing. So a
 * save that lands at any moment before is found, or stays where it landed, and nothing is written: it rejects with
 * `ChangedMeanwhile`.
 */
export async function writeItemFiles(
  project: ProjectInfo,
  item: ItemInfo,
  write: Record<string, Uint8Array>,
  remove: string[],
  over: Record<string, string> = {}
): Promise<void> {
  const root = join(project.dir, item.id)
  if (!ITEM_ID.test(item.id) || item.dir !== root) throw new Error(`${item.dir} is not the folder of ${item.id}.`)
  const wrong = [...Object.keys(write), ...remove].find((path) => !isItemPath(path))
  if (wrong !== undefined) throw new Error(`${JSON.stringify(wrong)} is not the path of a file in ${item.id}.`)
  if (!(await lookedAt(root))?.isDirectory()) throw new Error(`${root} is not a folder: ${APP_TITLE} writes nothing there.`)

  await clearLeft(root)

  /** The folders made for what is written, outermost first. */
  const made: string[] = []
  /** The names of ours that stand beside the files: staged ones, and the second names of old ones. */
  const beside = new Set<string>()
  const nameBeside = (target: string, name: string): string => {
    const path = join(dirname(target), `.${name}.molda-back-${randomBytes(3).toString('hex')}`)
    beside.add(path)
    return path
  }

  /** The file a path names, every folder on the way a real one; and what stands there, if anything. */
  const placeOf = async (path: string, make: boolean): Promise<{ target: string; name: string; standing: Stats | null }> => {
    const names = path.split('/')
    let at = root
    for (const [i, name] of names.slice(0, -1).entries()) {
      at = join(at, name)
      let standing = await lookedAt(at)
      if (standing === null && make) {
        await mkdir(at)
        made.push(at)
        standing = await lstat(at)
      }
      const said = names.slice(0, i + 1).join('/')
      if (standing?.isSymbolicLink()) throw new Error(`${said} is a link: ${APP_TITLE} writes nothing through it.`)
      if (!standing?.isDirectory()) throw new Error(`${said} is not a folder.`)
    }
    const target = join(at, names[names.length - 1])
    const standing = await lookedAt(target)
    if (standing?.isSymbolicLink()) throw new Error(`${path} is a link: ${APP_TITLE} writes nothing through it.`)
    if (standing && !standing.isFile()) throw new Error(`${path} is not a file.`)
    return { target, name: names[names.length - 1], standing }
  }

  const staged: Array<{ path: string; temp: string; target: string; name: string; replaces: boolean }> = []
  const removals: Array<{ target: string; name: string }> = []
  /**
   * What has been renamed, in order: where it went, and the second name of what stood there, if anything did. `placed`
   * is false while what stood there is aside and nothing of ours is in its place, which only a write held to `over` is.
   */
  const done: Array<{ target: string; old: string | null; placed?: boolean }> = []
  try {
    for (const [path, bytes] of Object.entries(write)) {
      const { target, name, standing } = await placeOf(path, true)
      if (over[path] !== undefined && !standing) throw new ChangedMeanwhile(path)
      const temp = nameBeside(target, name)
      const file = await open(temp, 'wx')
      try {
        await file.writeFile(bytes)
        if (standing) await file.chmod(standing.mode & 0o777)
        await file.sync()
      } finally {
        await file.close()
      }
      staged.push({ path, temp, target, name, replaces: standing !== null })
    }
    for (const path of remove) {
      const { target, name, standing } = await placeOf(path, false)
      if (standing) removals.push({ target, name })
    }

    for (const { path, temp, target, name, replaces } of staged) {
      const want = over[path]
      if (want !== undefined) {
        const old = nameBeside(target, name)
        await rename(target, old).catch((e: NodeJS.ErrnoException) => {
          throw e.code === 'ENOENT' ? new ChangedMeanwhile(path) : e
        })
        const entry = { target, old, placed: false }
        done.push(entry)
        if (!(await holds(old, want))) throw new ChangedMeanwhile(path)
        await placeNew(temp, target).catch((e: NodeJS.ErrnoException) => {
          throw e.code === 'EEXIST' ? new ChangedMeanwhile(path) : e
        })
        entry.placed = true
        continue
      }
      let old: string | null = null
      if (replaces) {
        old = nameBeside(target, name)
        // A second name of the file itself, so that what is put back is it; a copy where the file system has no such thing.
        await link(target, old).catch(() => copyFile(target, old!, constants.COPYFILE_EXCL))
      }
      await rename(temp, target)
      done.push({ target, old })
    }
    for (const { target, name } of removals) {
      const old = nameBeside(target, name)
      await rename(target, old)
      done.push({ target, old })
    }
  } catch (e) {
    const stuck: string[] = []
    for (const { target, old, placed } of done.reverse()) {
      try {
        if (old === null) await rm(target)
        // Over nothing: a save that landed in its place since stays, and this one is said.
        else if (placed === false) await placeNew(old, target).catch(async (e: NodeJS.ErrnoException) => {
          // No second name and no room for a copy, as on a full disk with no hard links: with nothing in its place, the
          // file goes back by its own name, rather than be left under one the next write clears.
          if (e.code === 'EEXIST' || (await lookedAt(target)) !== null) throw e
          await rename(old, target)
        })
        else await rename(old, target)
      } catch {
        // The old file stays under its second name, which is said.
        if (old !== null) beside.delete(old)
        stuck.push(old === null ? target : `${target} (as it was, at ${old})`)
      }
    }
    for (const path of beside) await rm(path, { force: true }).catch(() => {})
    for (const folder of made.reverse()) await rmdir(folder).catch(() => {})
    if (stuck.length === 0) throw e
    // A save it could not put back may have been the person's: its file is kept, and named.
    throw new Error(`${(e as Error).message}. These could not be put back: ${stuck.join(', ')}.`)
  }
  // Done: what is left beside are the second names of the old files.
  for (const path of beside) await rm(path, { force: true }).catch(() => {})
}
