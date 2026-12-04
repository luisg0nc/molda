// The watch of a project on macOS. There Node tells of folders through one stream of the system's for the whole
// process, and any watch of a folder that starts or stops replaces that stream, which drops what it had not yet told
// of. A watch for each folder, as chokidar makes, would so lose a file written as another folder came or went.
//
// So there is one watch, of everything below the root, and what it says is only that something may have changed: the
// files are then looked at, and what differs from the last look is told of. An event has the folder it is in looked at,
// so that what is written elsewhere costs nothing there. An event that names nothing, or the root, has all looked at,
// as does a new rule of what is passed over.
//
// And all is looked at once a minute, whatever was said. The system drops events (its watch replaced as above, or its
// queue full) and Node passes on no word of it, so a change may have no event at all, or none in its folder. A minute
// is the longest such a change waits. It is counted from the end of the last look at all, so that on a project that
// takes long to look at, one such look never follows another.

import { type Dirent, watch } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'

/** Whether what these names lead to from the root, a file or a folder, is passed over, with all below it. */
export type PassedOver = (names: string[]) => boolean

/** Opens a watch of everything below `root` and answers how it is closed. An event names a path from the root, or none. */
export type Listen = (root: string, onEvent: (path: string | null) => void, onError: (e: unknown) => void) => () => void

/** What a look reads of the disk. */
export interface Disk {
  readdir(path: string): Promise<Dirent[]>
  lstat(path: string): Promise<{ mtimeNs: bigint; size: bigint; ino: bigint }>
}

export interface How {
  listen?: Listen
  disk?: Disk
  /** How long after a look at all the next one comes. */
  sweepMs?: number
}

export interface LookWatch {
  /** Asks for a look at all with no event, as when what is passed over has changed. */
  look(): void
  /** Once what was there when the watch began has been looked at. */
  ready(): Promise<void>
  close(): Promise<void>
}

/** How long an event waits for those that come with it, so that one look answers them all. */
const GATHER_MS = 20
const SWEEP_MS = 60_000
/** A look that takes longer than this is logged, once: what changes while it runs waits for it. */
const SLOW_MS = 1000

const ofTheSystem: Listen = (root, onEvent, onError) => {
  const watcher = watch(root, { recursive: true }, (_event, path) => onEvent(path === null ? null : String(path)))
  watcher.on('error', onError)
  return () => watcher.close()
}

export const ofTheDisk: Disk = {
  readdir: (path) => readdir(path, { withFileTypes: true }),
  lstat: (path) => lstat(path, { bigint: true })
}

const inSight = (passed: PassedOver, names: string[]): boolean => names.every((_name, i) => !passed(names.slice(0, i + 1)))

/** A folder as it was last looked at: each file and link in it with what tells it from itself once changed, and its folders. */
interface Folder {
  files: Map<string, string>
  folders: Map<string, Folder>
}

const nothing = (): Folder => ({ files: new Map(), folders: new Map() })

/** What is in sight directly in a folder; null for one that cannot be listed. No link is followed. */
async function list(disk: Disk, root: string, way: string[], passed: PassedOver): Promise<{ files: Map<string, string>; folders: string[] } | null> {
  const entries = await disk.readdir(join(root, ...way)).catch(() => null)
  if (!entries) return null
  const files = new Map<string, string>()
  const folders: string[] = []
  for (const entry of entries) {
    const names = [...way, entry.name]
    if (passed(names)) continue
    if (entry.isDirectory()) folders.push(entry.name)
    else if (entry.isFile() || entry.isSymbolicLink()) {
      const standing = await disk.lstat(join(root, ...names)).catch(() => null)
      if (standing) files.set(entry.name, `${standing.mtimeNs} ${standing.size} ${standing.ino}`)
    }
  }
  return { files, folders }
}

/** A folder and all below it. One that cannot be listed has gone, or never was one that could be read: it holds nothing. */
async function walk(disk: Disk, root: string, way: string[], passed: PassedOver): Promise<Folder> {
  const found = await list(disk, root, way, passed)
  const folder = nothing()
  if (!found) return folder
  folder.files = found.files
  for (const name of found.folders) folder.folders.set(name, await walk(disk, root, [...way, name], passed))
  return folder
}

interface Differences {
  came: string[][]
  went: string[][]
}

/** What is told of between two looks at one folder. A file that came into sight, or went out of it, with the rule is not. */
function compare(before: Folder, after: Folder, way: string[], passedBefore: PassedOver, passedAfter: PassedOver, found: Differences): void {
  if (before === after) return
  for (const [name, mark] of after.files) {
    const was = before.files.get(name)
    if (was === undefined ? inSight(passedBefore, [...way, name]) : was !== mark) found.came.push([...way, name])
  }
  for (const name of before.files.keys()) if (!after.files.has(name) && inSight(passedAfter, [...way, name])) found.went.push([...way, name])
  for (const name of new Set([...after.folders.keys(), ...before.folders.keys()])) {
    compare(before.folders.get(name) ?? nothing(), after.folders.get(name) ?? nothing(), [...way, name], passedBefore, passedAfter, found)
  }
}

/** The folder at the end of `way`, as it was last looked at. */
const folderAt = (top: Folder, way: string[]): Folder | undefined => way.reduce<Folder | undefined>((folder, name) => folder?.folders.get(name), top)

/**
 * Where to look for what these paths name, each by its names from the root: the folder each is in, or the nearest above
 * it that has been looked at, with the names in it that lead to an event. The folders nearest the root come first.
 */
function placesOf(top: Folder, paths: string[][]): { way: string[]; named: Set<string> }[] {
  const places = new Map<string, { way: string[]; named: Set<string> }>()
  for (const names of paths) {
    let folder = top
    let deep = 0
    for (let next = folder.folders.get(names[0]!); next && deep < names.length - 1; next = folder.folders.get(names[deep]!)) {
      folder = next
      deep++
    }
    const way = names.slice(0, deep)
    const key = way.join('/')
    const place = places.get(key) ?? { way, named: new Set<string>() }
    place.named.add(names[deep]!)
    places.set(key, place)
  }
  return [...places.values()].sort((one, other) => one.way.length - other.way.length)
}

/**
 * Looks again at one folder of `top`, and puts what it finds in its place. Its files are all asked about. Of its folders
 * only those are read that are new or named: the rest are as they were. One that cannot be listed is looked for from
 * the folder above.
 */
async function lookIn(disk: Disk, root: string, top: Folder, way: string[], named: Set<string>, passed: PassedOver, found: Differences): Promise<void> {
  const folder = folderAt(top, way)
  // Gone with a folder above it, which has been looked at.
  if (!folder) return
  const now = await list(disk, root, way, passed)
  if (!now && way.length) return lookIn(disk, root, top, way.slice(0, -1), new Set(way.slice(-1)), passed, found)
  const after: Folder = { files: now?.files ?? new Map(), folders: new Map() }
  for (const name of now?.folders ?? []) {
    const known = folder.folders.get(name)
    after.folders.set(name, known && !named.has(name) ? known : await walk(disk, root, [...way, name], passed))
  }
  compare(folder, after, way, passed, passed, found)
  folder.files = after.files
  folder.folders = after.folders
}

/**
 * Tells of each file below `root` that is added, changed, moved or removed, by its whole path. `passedOver` is asked at
 * each look, and answers a rule that stays as it is: a file that comes into sight or goes out of it because the rule
 * changed is not told of.
 */
export function lookWatch(root: string, passedOver: () => PassedOver, onFile: (path: string) => void, log: (line: string) => void, how: How = {}): LookWatch {
  const { listen = ofTheSystem, disk = ofTheDisk, sweepMs = SWEEP_MS } = how
  let last: { passed: PassedOver; top: Folder } | null = null
  let closed = false
  /** What the next look is asked for: all, or what these paths name. */
  let wantsAll = false
  const wanted = new Set<string>()
  let looking: Promise<void> | null = null
  let sweep: NodeJS.Timeout | undefined
  let failed = false
  const fail = (e: unknown): void => {
    if (failed) return
    failed = true
    log(`changes in ${root} may not be seen: ${String(e)}`)
  }
  let slow = false
  let seen: () => void
  const ready = new Promise<void>((resolve) => (seen = resolve))

  const lookOnce = async (all: boolean, paths: string[][]): Promise<void> => {
    const began = performance.now()
    const passed = passedOver()
    const found: Differences = { came: [], went: [] }
    const before = last
    // A rule that is new since the last look is one for all of it.
    const whole = all || !before || before.passed !== passed
    if (whole) {
      clearTimeout(sweep)
      const top = await walk(disk, root, [], passed)
      if (before) compare(before.top, top, [], before.passed, passed, found)
      last = { passed, top }
    } else {
      for (const { way, named } of placesOf(before.top, paths)) await lookIn(disk, root, before.top, way, named, passed, found)
    }
    if (closed) return
    if (whole) sweep = setTimeout(() => ask(null), sweepMs).unref()
    const took = performance.now() - began
    if (took > SLOW_MS && !slow) {
      slow = true
      log(`looking for changes in ${root} took ${Math.round(took)} ms: changes there may be told late`)
    }
    for (const names of [...found.came, ...found.went]) onFile(join(root, ...names))
  }

  /** Asks for a look at what `path` names, or at all for null. */
  const ask = (path: string | null): void => {
    if (closed) return
    if (path === null) wantsAll = true
    else wanted.add(path)
    // One look at a time: what is asked for while one runs makes one more after it.
    looking ??= (async () => {
      while ((wantsAll || wanted.size) && !closed) {
        await new Promise((done) => setTimeout(done, GATHER_MS))
        if (closed) break
        const all = wantsAll
        const paths = [...wanted].map((one) => one.split(sep))
        wantsAll = false
        wanted.clear()
        await lookOnce(all, paths).catch(fail)
        seen()
      }
      looking = null
    })()
  }

  const heard = (path: string | null): void => {
    // For an event on the root itself, as when the system says all below it has to be looked at, Node names the root's
    // own folder. A file of that name in it has all looked at too.
    if (path === null || path === basename(root)) ask(null)
    else if (inSight(passedOver(), path.split(sep))) ask(path)
  }

  let unlisten = (): void => {}
  try {
    unlisten = listen(root, heard, fail)
  } catch (e) {
    fail(e)
  }
  // The first look, after whoever made the watch has said what is passed over.
  ask(null)

  return {
    look: () => ask(null),
    ready: () => ready,
    close: async () => {
      if (closed) return
      closed = true
      unlisten()
      clearTimeout(sweep)
      await looking
      seen()
    }
  }
}
