// Adding a toolkit from a folder, an archive or an archive's https address, and taking an added one away. What is added
// is first staged: copied or unpacked into a folder of its own among the added toolkits, under a name no toolkit is
// looked for by. The person is asked about what was staged, and on their yes it is renamed to `<into>/<id>`, so it is
// there whole or not at all, and what is added is what was asked about. An older added copy of the same id is replaced,
// and one of the two is whole whatever fails. Nothing of a toolkit's code is run here, and what it comes from is only
// read. No refusal says where the person's folder or file is, or the address.

import { randomBytes } from 'node:crypto'
import { copyFile, lstat, mkdir, mkdtemp, readdir, readlink, realpath, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ToolkitManifest } from '@molda/sdk'
import { compare } from 'semver'
import { isFinderFile } from '../../shared/finderFiles'
import { APP_TITLE } from '../../shared/app'
import type { AddSource } from '../../shared/toolkits'
import { said } from '../../shared/within'
import { MAX_TOOLKIT_BYTES, unpack } from './archive'
import { download } from './download'
import { inFolder, readToolkit } from './locate'

export { MAX_TOOLKIT_BYTES }

/** What is an author's own and no part of a toolkit, at any depth: neither copied nor looked into. */
const SKIPPED = new Set(['.git', 'node_modules'])

/** How the names of what is staged begin, and of an old copy on its way out. A name that starts with a dot is nobody's toolkit (`locate.ts`). */
const STAGED = '.adding-'
const GONE = '.gone-'

/** Why a toolkit is not added, in words for the person. */
class Refused extends Error {}

/** The manifest of the toolkit in `folder`, or why there is none to take: every problem it has, one line each. */
export async function inspect(folder: string): Promise<{ ok: true; manifest: ToolkitManifest } | { ok: false; problem: string }> {
  const found = await readToolkit(folder, false)
  if (!found) return { ok: false, problem: 'There is no toolkit.json in this folder.' }
  return 'manifest' in found ? { ok: true, manifest: found.manifest } : { ok: false, problem: found.problems.join('\n') }
}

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

/**
 * What is copied of the toolkit at `root` (a real path): its plain folders, each before what is in it, and its plain
 * files, with what those add up to. A link that stays inside is left out like anything else that is neither; one that
 * leads out refuses the whole, as does more than a toolkit may be.
 */
async function contents(root: string): Promise<{ folders: string[]; files: string[]; bytes: number }> {
  const folders: string[] = []
  const files: string[] = []
  let bytes = 0
  const walk = async (inside: string): Promise<void> => {
    for (const name of (await readdir(join(root, inside))).sort()) {
      if (SKIPPED.has(name) || isFinderFile(name)) continue
      const path = join(inside, name)
      const what = await lstat(join(root, path))
      if (what.isSymbolicLink()) {
        if (!(await staysIn(root, join(root, path)))) throw new Refused(`${path} is a link that leads out of the folder: ${APP_TITLE} adds only what the folder itself holds.`)
      } else if (what.isDirectory()) {
        folders.push(path)
        await walk(path)
      } else if (what.isFile()) {
        bytes += what.size
        if (bytes > MAX_TOOLKIT_BYTES) throw new Refused(`This folder holds more than ${MAX_TOOLKIT_BYTES / 1024 / 1024} MB, the most a toolkit may be.`)
        files.push(path)
      }
    }
  }
  await walk('')
  return { folders, files, bytes }
}

const there = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return false
      throw e
    }
  )

/** Where a toolkit goes, and the added copy it takes the place of, when there is one. */
interface Placing {
  target: string
  old?: { dir: string; version: string }
}

const taken = (id: string): Refused =>
  new Refused(`A folder named ${id} is among the added toolkits already, and it is no copy of ${id} that ${APP_TITLE} can read: remove it first.`)

/**
 * Where `manifest`'s toolkit goes among the added ones, as the folder stands now. An added copy of its id has to be
 * older, every one of them: then the one at `<into>/<id>`, else the newest, is replaced. A toolkit of the same id that
 * comes with the app is no concern here: which of the two runs is the loader's to say.
 */
async function placing({ id, version }: ToolkitManifest, into: string): Promise<Placing> {
  const target = join(into, id)
  const copies = (await inFolder(into, false))
    .flatMap((found) => ('manifest' in found && found.manifest.id === id ? [{ dir: found.dir, version: found.manifest.version }] : []))
    .sort((a, b) => compare(b.version, a.version))
  const newest = copies[0]
  if (newest) {
    const way = compare(newest.version, version)
    if (way === 0) throw new Refused(`${id} ${newest.version} is already added.`)
    if (way > 0) throw new Refused(`${id} ${newest.version} is added, which is newer: remove it first.`)
  }
  const old = copies.find((copy) => copy.dir === target) ?? newest
  if (old?.dir !== target && (await there(target))) throw taken(id)
  return { target, ...(old ? { old } : {}) }
}

/** A toolkit staged among the added ones, whole. */
interface Staged {
  /** Its folder. */
  dir: string
  manifest: ToolkitManifest
  /** What its files add up to. */
  bytes: number
  /** Of an archive: of the very bytes that were unpacked here. */
  sha256?: string
}

/** Copies the folder into `temp`, which is empty, once `check` has let its manifest through. */
async function stageFolder(folder: string, temp: string, check: (manifest: ToolkitManifest) => Promise<unknown>): Promise<Staged> {
  const looked = await inspect(folder)
  if (!looked.ok) throw new Refused(looked.problem)
  const { id } = looked.manifest
  await check(looked.manifest)
  const root = await realpath(folder)
  const { folders, files, bytes } = await contents(root)
  for (const path of folders) await mkdir(join(temp, path))
  for (const path of files) await copyFile(join(root, path), join(temp, path))
  // What was copied is what is added: the folder may have changed while it was read.
  const got = await inspect(temp)
  if (!got.ok || got.manifest.id !== id) throw new Refused('The folder changed while it was being copied.')
  return { dir: temp, manifest: got.manifest, bytes }
}

/** `unpack` and `download` word their own refusals, with no path and no address in them. */
const inTheirWords = (e: unknown): never => {
  throw new Refused(said(e))
}

/** Unpacks the archive into `temp`, which is empty. */
async function stageArchive(file: string, temp: string, signal?: AbortSignal): Promise<Staged> {
  const { top, bytes, sha256 } = await unpack(file, temp, signal).catch(inTheirWords)
  const dir = join(temp, top)
  const found = await readToolkit(dir, false)
  if (!found) throw new Refused("There is no toolkit.json in the archive's top folder.")
  if (!('manifest' in found)) throw new Refused(found.problems.join('\n'))
  const { id } = found.manifest
  if (id !== top) throw new Refused(`The archive's top folder is ${JSON.stringify(top)}, and its toolkit.json says the id is ${id}: they have to be the same.`)
  return { dir, manifest: found.manifest, bytes, sha256 }
}

/** Saves the address in the cache, unpacks that into `temp`, and deletes what was saved. */
async function stageAddress(url: string, temp: string, { downloads, fetcher, signal = new AbortController().signal, downloading }: AddDeps): Promise<Staged> {
  await mkdir(downloads, { recursive: true })
  const file = join(downloads, `${randomBytes(8).toString('hex')}.tgz`)
  const from = shownAddress(url)
  downloading?.({ from, bytes: 0 })
  try {
    await download(url, file, signal, fetcher, (bytes, total) => downloading?.({ from, bytes, ...(total === undefined ? {} : { total }) })).catch(inTheirWords)
    return await stageArchive(file, temp, signal)
  } finally {
    await rm(file, { force: true })
    downloading?.(null)
  }
}

/**
 * An address as it is shown: without a query or a fragment, where a key may be, and without a name or password. Empty
 * for what is no address, which `download` refuses.
 */
function shownAddress(url: string): string {
  if (!URL.canParse(url)) return ''
  const { protocol, host, pathname } = new URL(url)
  return `${protocol}//${host}${pathname}`
}

/** What the person is asked about. */
export interface Asked {
  /** The folder it is staged in, which its icon is shown from. */
  staged: string
  manifest: ToolkitManifest
  /** Where it came from: the folder, the file, or the address as `shownAddress` says it. */
  from: string
  /** Of an archive. */
  sha256?: string
  bytes: number
  /** The version of the added copy it takes the place of. */
  replaces?: string
  /** Where it goes on a yes, and the folder of the copy it replaces. */
  target: string
  old?: string
}

export interface AddDeps {
  /** The folder of the added toolkits. */
  into: string
  /** Where a download is saved while it is added: in MOLDA's cache. */
  downloads: string
  ask(asked: Asked): Promise<boolean>
  /**
   * Runs `move`, which puts the new toolkit at `target` in the place of the copy at `old`, if one: what runs is stopped
   * before and what is there after is loaded. Left out, `move` is run alone.
   */
  load?(target: string, old: string | undefined, move: () => Promise<void>): Promise<void>
  /** For `download`. */
  fetcher?: typeof fetch
  /** Cancels a download. It is heard until the question is asked, and not after. */
  signal?: AbortSignal
  /** Told how far a download is, from before it starts, and null once it and its unpacking are over, however they end. */
  downloading?(now: { from: string; bytes: number; total?: number } | null): void
  /** For a test of a swap that fails. */
  rename?(from: string, to: string): Promise<void>
}

/** Renames what is staged into its place. With an old copy there, one of the two is whole whatever fails. */
async function put(staged: string, { target, old }: Placing, id: string, into: string, move: NonNullable<AddDeps['rename']>): Promise<void> {
  if (!old) {
    return move(staged, target).catch((e: NodeJS.ErrnoException) => {
      throw e.code === 'ENOTEMPTY' || e.code === 'EEXIST' || e.code === 'ENOTDIR' ? taken(id) : e
    })
  }
  // Renamed, not copied: of a linked one the link goes, and what it leads to is left.
  const gone = join(into, `${GONE}${randomBytes(6).toString('hex')}`)
  await move(old.dir, gone)
  try {
    await move(staged, target)
  } catch (e) {
    // Where the old one will not go back either, the first failure is still the one told. The next start sees to what
    // is left under its other name (`sweep`).
    await move(gone, old.dir).catch((back: unknown) => {
      if (e instanceof Error) e.cause = back
    })
    throw e
  }
  // The new one is in. An old one that will not be deleted stays under a name nothing loads.
  await rm(gone, { recursive: true, force: true }).catch(() => {})
}

/** A failure that is no refusal, such as the disk's, without the folders its message names. */
function scrubbed(e: unknown, folders: string[]): string {
  // The longest first, since one may be inside another.
  return [...folders]
    .sort((a, b) => b.length - a.length)
    .reduce((text, folder) => text.replaceAll(`${folder}${sep}`, '').replaceAll(folder, 'the folder'), said(e))
}

async function staging(source: AddSource, deps: AddDeps, temp: string): Promise<{ id: string; dir: string } | null> {
  const { into, signal } = deps
  let staged: Staged
  try {
    staged =
      'folder' in source
        ? await stageFolder(source.folder, temp, (manifest) => placing(manifest, into))
        : 'file' in source
          ? await stageArchive(source.file, temp)
          : await stageAddress(source.url, temp, deps)
  } catch (e) {
    // A cancel is no refusal: there is nothing to say of what the person stopped.
    if (signal?.aborted) return null
    throw e
  }
  // One that came as the last of it did.
  if (signal?.aborted) return null
  const { manifest } = staged
  const planned = await placing(manifest, into)
  const yes = await deps.ask({
    target: planned.target,
    ...(planned.old ? { old: planned.old.dir } : {}),
    staged: staged.dir,
    manifest,
    from: 'folder' in source ? source.folder : 'file' in source ? source.file : shownAddress(source.url),
    ...(staged.sha256 === undefined ? {} : { sha256: staged.sha256 }),
    bytes: staged.bytes,
    ...(planned.old ? { replaces: planned.old.version } : {})
  })
  if (!yes) return null
  // The yes is to what was said, and the folder may have changed since.
  const now = await placing(manifest, into)
  if (now.old?.dir !== planned.old?.dir || now.old?.version !== planned.old?.version) {
    throw new Refused('The added toolkits changed while you were asked: add it again.')
  }
  const move = (): Promise<void> => put(staged.dir, now, manifest.id, into, deps.rename ?? rename)
  if (deps.load) await deps.load(now.target, now.old?.dir, move)
  else await move()
  return { id: manifest.id, dir: now.target }
}

/**
 * Adds the toolkit of `source` to `deps.into`, once `deps.ask` has said yes to what was staged of it. Null for a no.
 * Rejects with why, in words, adding nothing and leaving whatever was added before as it was.
 */
export async function addFrom(source: AddSource, deps: AddDeps): Promise<{ id: string; dir: string } | null> {
  const { into } = deps
  let temp: string | undefined
  try {
    await mkdir(into, { recursive: true })
    temp = await mkdtemp(join(into, STAGED))
    return await staging(source, deps, temp)
  } catch (e) {
    if (e instanceof Refused) throw e
    const folders = 'folder' in source ? [resolve(source.folder), await realpath(source.folder).catch(() => resolve(source.folder))] : []
    throw new Error(`${APP_TITLE} could not add the toolkit: ${scrubbed(e, [...folders, ...(temp ? [temp] : []), into, deps.downloads])}`, { cause: e })
  } finally {
    // Renamed, it is not there any more.
    if (temp) await rm(temp, { recursive: true, force: true })
  }
}

/**
 * An old copy that was on its way out when a run was cut short, or when a swap could not be undone, may be the one
 * copy. Where its id's place is empty it goes back there. Else it is left, and the person is told: it is never deleted.
 */
async function bringBack(dir: string, tell: (id: string, text: string) => void): Promise<void> {
  const found = await readToolkit(dir, false)
  const manifest = found && 'manifest' in found ? found.manifest : undefined
  let why = 'it cannot be read as a toolkit'
  if (manifest) {
    const target = join(dirname(dir), manifest.id)
    try {
      if (!(await there(target))) return await rename(dir, target)
      why = `another folder is where ${manifest.id} goes`
    } catch (e) {
      why = `it could not be moved back (${(e as NodeJS.ErrnoException).code ?? said(e)})`
    }
  }
  const what = manifest ? `of ${manifest.id} ${manifest.version}` : 'of a toolkit'
  tell(`gone:${dir}`, `A copy ${what} that was being replaced is still in ${dir}. ${APP_TITLE} does not load it, and has left it there: ${why}. Delete that folder if you do not need it.`)
}

/**
 * Sees to what a run that was cut short left of an add: what was staged and what was downloaded are taken away, and an
 * old copy that was on its way out is brought back, or `tell` is told of it. Only at a start, before anything is added
 * and before the toolkits are looked for.
 */
export async function sweep(into: string, downloads: string, tell: (id: string, text: string) => void): Promise<void> {
  const gone = (path: string): Promise<void> => rm(path, { recursive: true, force: true }).catch(() => {})
  const names = (await readdir(into).catch(() => [])).sort()
  await Promise.all([...names.filter((name) => name.startsWith(STAGED)).map((name) => gone(join(into, name))), gone(downloads)])
  // One at a time: two may be of one id, and the first takes its place.
  for (const name of names.filter((name) => name.startsWith(GONE))) await bringBack(join(into, name), tell)
}

/** Deletes `<into>/<id>`. A link there is taken away, and what it leads to is left. */
export async function uninstall(id: string, into: string): Promise<void> {
  if (id === '' || id === '.' || id === '..' || /[/\\]/.test(id)) throw new Error(`${JSON.stringify(id)} is not the name of a folder in ${into}`)
  await rm(join(into, id), { recursive: true, force: true })
}
