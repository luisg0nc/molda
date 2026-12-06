// Copies of whole folders, to the shelf and from it into an item's folder: the one code that writes either. As a
// toolkit that is added (`toolkits/install.ts`), a copy is made beside its place under a hidden name and renamed, so
// that it is there whole or not at all. Only plain files and folders are copied. A link that stays inside the folder is
// left out, one that leads out refuses the whole, and so does more than an entry may be. The folder copied from is only
// read.

import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readdir, readlink, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { APP_TITLE } from '../../shared/app'
import { sameFile } from '../../shared/fileNames'
import { isFinderFile } from '../../shared/finderFiles'
import { MAX_SHELF_ENTRY_BYTES } from '../../shared/shelf'

/** What is an author's own and no part of an entry, at any depth: neither copied nor looked into. */
const SKIPPED = new Set(['.git', 'node_modules'])
/** The most files and folders of a copy: so many empty ones weigh nothing and would not end. */
const MOST_PATHS = 5000

const TOO_BIG = `This folder holds more than ${MAX_SHELF_ENTRY_BYTES / 1024 / 1024} MB, the most a shelf entry may be.`
const leadsOut = (path: string): Error => new Error(`${path} is a link that leads out of the folder: ${APP_TITLE} copies only what the folder itself holds.`)

/** What is at a path, a link not followed; null for nothing. */
export const standing = (path: string) =>
  lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null
    throw e
  })

/** Whether `path` is `root` or under it, by their names alone. */
function under(root: string, path: string): boolean {
  const from = relative(root, path)
  return from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)
}

/** Whether the link at `path` leads to somewhere in `root`: by where it ends up, or for one that leads nowhere, by what it says. */
async function staysIn(root: string, path: string): Promise<boolean> {
  const to = await realpath(path).catch(async () => resolve(dirname(path), await readlink(path)))
  return under(root, to)
}

/** The folders and files to copy of the folder at `root` (a real path), each folder before what is in it. */
async function contents(root: string, skip: ReadonlySet<string>): Promise<{ folders: string[]; files: string[] }> {
  const folders: string[] = []
  const files: string[] = []
  let bytes = 0
  const walk = async (inside: string): Promise<void> => {
    for (const name of (await readdir(join(root, inside))).sort()) {
      if (SKIPPED.has(name) || isFinderFile(name) || (inside === '' && skip.has(name))) continue
      const path = join(inside, name)
      const what = await lstat(join(root, path))
      if (what.isSymbolicLink()) {
        if (!(await staysIn(root, join(root, path)))) throw leadsOut(path)
        continue
      }
      if (what.isDirectory()) folders.push(path)
      else if (what.isFile()) {
        bytes += what.size
        if (bytes > MAX_SHELF_ENTRY_BYTES) throw new Error(TOO_BIG)
        files.push(path)
      } else continue
      if (folders.length + files.length > MOST_PATHS) throw new Error(`This folder holds more than ${MOST_PATHS} files and folders, the most a shelf entry may be.`)
      if (what.isDirectory()) await walk(path)
    }
  }
  await walk('')
  return { folders, files }
}

/** The bytes of a plain file, never through a link put in its place meanwhile. */
async function bytesOf(path: string): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!(await handle.stat()).isFile()) throw new Error(`${path} is no file any more: the folder changed while it was being copied.`)
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}

/**
 * A fingerprint of the files and folders at `root`, a real folder: their names and what the files hold, as `stage` would
 * copy them, so the copy and what it was made from have the same one. `skip` are names left out at the top.
 */
export async function fingerprint(root: string, skip: readonly string[] = []): Promise<string> {
  const real = await realpath(root)
  const { folders, files } = await contents(real, new Set(skip))
  const hash = createHash('sha256')
  for (const path of folders) hash.update(`d ${path}\0`)
  for (const path of files) hash.update(`f ${path}\0${createHash('sha256').update(await bytesOf(join(real, path))).digest('hex')}\0`)
  return hash.digest('hex')
}

/**
 * Refuses, in words, a folder that holds something whose name is `name` on some computer and is not `name`: writing
 * the app's note there would write over it.
 */
export async function noteIsFree(dir: string, name: string): Promise<void> {
  const other = (await readdir(dir)).find((one) => one !== name && sameFile(one, name))
  if (other !== undefined) throw new Error(`${other} is in the way: ${APP_TITLE} keeps its note of a copy under the name ${name}, and some computers take the two for one file. Rename or move it. Nothing was written.`)
}

/**
 * Writes the file `name` in the real folder `dir`, whole or not at all, over a plain file of that name. Over a link or a
 * folder of that name it writes nothing and says so (false): what it leads to is not ours to change.
 */
export async function writeBeside(dir: string, name: string, text: string): Promise<boolean> {
  const path = join(dir, name)
  const was = await standing(path)
  if (was && !was.isFile()) return false
  if (!(await noteIsFree(dir, name).then(() => true, () => false))) return false
  const aside = join(dir, `.${name}-${randomBytes(4).toString('hex')}`)
  try {
    await writeFile(aside, text, { flag: 'wx' })
    await rename(aside, path)
    return true
  } catch {
    await rm(aside, { force: true })
    return false
  }
}

/** A hidden name beside `path`, which nothing that lists the shelf's entries takes for one. */
const asideOf = (path: string): string => join(dirname(path), `.gone-${basename(path)}-${randomBytes(4).toString('hex')}`)

/** A copy made and not yet in its place. */
export interface Staged {
  /** Where it is meanwhile, and where its files are in it. */
  dir: string
  files: string
  /** A file of the host's own at the top of the copy, over one of that name. */
  write(name: string, text: string): Promise<void>
  /**
   * Renames it to `to`, which must be in the same folder tree. Over what is there only with `replace`, and then whole:
   * what was there is put back when the copy cannot take its place.
   */
  commit(to: string, opts?: { replace?: boolean }): Promise<void>
  /** Takes the copy away; with one that is committed, nothing. */
  drop(): Promise<void>
}

/**
 * Copies the folder at `from`, a real folder, into a new `.adding-*` in `beside`, which must be there. With `under`, the
 * files go into a folder of that name in the copy. `skip` are names left out at the top. It rejects with why, in words,
 * leaving nothing.
 */
export async function stage(from: string, beside: string, { under: sub, skip = [] }: { under?: string; skip?: string[] } = {}): Promise<Staged> {
  const root = await realpath(from)
  // Listed before the copy is made, so that a copy made inside the folder it comes from is no part of itself.
  const { folders, files } = await contents(root, new Set(skip))
  const dir = await mkdtemp(join(beside, '.adding-'))
  let there = true
  const drop = async (): Promise<void> => {
    if (there) await rm(dir, { recursive: true, force: true })
    there = false
  }
  const target = sub === undefined ? dir : join(dir, sub)
  try {
    if (sub !== undefined) await mkdir(target)
    for (const path of folders) await mkdir(join(target, path))
    let bytes = 0
    for (const path of files) {
      // A folder on the way may have become a link since it was listed.
      if (!under(root, await realpath(dirname(join(root, path))))) throw leadsOut(path)
      const data = await bytesOf(join(root, path))
      // What is copied is what is counted: a file may have grown since it was listed.
      bytes += data.length
      if (bytes > MAX_SHELF_ENTRY_BYTES) throw new Error(TOO_BIG)
      await writeFile(join(target, path), data, { flag: 'wx' })
    }
  } catch (e) {
    await drop()
    throw e
  }
  return {
    dir,
    files: target,
    write: async (name, text) => {
      if (name !== basename(name) || name === '.' || name === '..') throw new Error(`${JSON.stringify(name)} is not the name of a file`)
      await noteIsFree(dir, name)
      const path = join(dir, name)
      await rm(path, { recursive: true, force: true })
      await writeFile(path, text, { flag: 'wx' })
    },
    commit: async (to, { replace = false } = {}) => {
      const was = await standing(to)
      if (was && !replace) throw new Error(`${to} is there already.`)
      const aside = was ? asideOf(to) : null
      if (aside) await rename(to, aside)
      try {
        await rename(dir, to)
      } catch (e) {
        if (aside) await rename(aside, to)
        throw e
      }
      there = false
      if (aside) await rm(aside, { recursive: true, force: true })
    },
    drop
  }
}

/** Takes a whole folder away: renamed first, so that it is gone at once. A link is taken away, and what it leads to is left. */
export async function removeWhole(path: string): Promise<void> {
  const aside = asideOf(path)
  await rename(path, aside)
  await rm(aside, { recursive: true, force: true })
}

/**
 * The folder these names lead to inside `root`, each step of it a real folder: it rejects at a link or a file. With
 * `make`, what is not there is made, and `made` names it, outermost first; without, `there` says whether it is.
 */
export async function walkDown(root: string, names: string[], make = false): Promise<{ path: string; there: boolean; made: string[] }> {
  let path = root
  const made: string[] = []
  for (const [at, name] of names.entries()) {
    path = join(path, name)
    let what = await standing(path)
    if (!what) {
      if (!make) return { path: join(root, ...names), there: false, made }
      await mkdir(path)
      made.push(path)
      what = await lstat(path)
    }
    const said = names.slice(0, at + 1).join('/')
    if (what.isSymbolicLink()) throw new Error(`${said} is a link: ${APP_TITLE} copies nothing through it.`)
    if (!what.isDirectory()) throw new Error(`${said} is a file, not a folder.`)
  }
  return { path, there: true, made }
}
