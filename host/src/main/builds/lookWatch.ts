// The watch of a project on macOS. There Node tells of folders through one stream of the system's for the whole
// process, and any watch of a folder that starts or stops replaces that stream, which drops what it had not yet told
// of. A watch for each folder, as chokidar makes, would so lose a file written as another folder came or went.
//
// So there is one watch, of everything below the root, and what it says is only that something may have changed: the
// files are then looked at, and what differs from the last look is told of. An event that is lost all the same is made
// good by the next one.

import { watch } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'

/** Whether what these names lead to from the root, a file or a folder, is passed over, with all below it. */
export type PassedOver = (names: string[]) => boolean

/** Opens a watch of everything below `root` and answers how it is closed. An event names a path from the root, or none. */
export type Listen = (root: string, onEvent: (path: string | null) => void, onError: (e: unknown) => void) => () => void

export interface LookWatch {
  /** Asks for a look with no event, as when what is passed over has changed. */
  look(): void
  /** Once what was there when the watch began has been looked at. */
  ready(): Promise<void>
  close(): Promise<void>
}

/** How long an event waits for those that come with it, so that one look answers them all. */
const GATHER_MS = 20

const ofTheSystem: Listen = (root, onEvent, onError) => {
  const watcher = watch(root, { recursive: true }, (_event, path) => onEvent(path === null ? null : String(path)))
  watcher.on('error', onError)
  return () => watcher.close()
}

const inSight = (passed: PassedOver, names: string[]): boolean => names.every((_name, i) => !passed(names.slice(0, i + 1)))

/** Each file and link in sight, by its path from the root, with what tells it from itself once changed. No link is followed. */
async function filesIn(root: string, passed: PassedOver): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  const walk = async (way: string[]): Promise<void> => {
    // A folder that cannot be listed has gone, or never was one that could be read.
    const entries = await readdir(join(root, ...way), { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const names = [...way, entry.name]
      if (passed(names)) continue
      if (entry.isDirectory()) await walk(names)
      else if (entry.isFile() || entry.isSymbolicLink()) {
        const standing = await lstat(join(root, ...names), { bigint: true }).catch(() => null)
        if (standing) files.set(names.join('/'), `${standing.mtimeNs} ${standing.size} ${standing.ino}`)
      }
    }
  }
  await walk([])
  return files
}

/**
 * Tells of each file below `root` that is added, changed, moved or removed, by its whole path. `passedOver` is asked at
 * each look, and answers a rule that stays as it is: a file that comes into sight or goes out of it because the rule
 * changed is not told of.
 */
export function lookWatch(root: string, passedOver: () => PassedOver, onFile: (path: string) => void, log: (line: string) => void, listen: Listen = ofTheSystem): LookWatch {
  let last: { passed: PassedOver; files: Map<string, string> } | null = null
  let closed = false
  let wanted = false
  let looking: Promise<void> | null = null
  let failed = false
  const fail = (e: unknown): void => {
    if (failed) return
    failed = true
    log(`changes in ${root} may not be seen: ${String(e)}`)
  }
  let seen: () => void
  const ready = new Promise<void>((resolve) => (seen = resolve))

  const lookOnce = async (): Promise<void> => {
    const passed = passedOver()
    const files = await filesIn(root, passed)
    if (closed) return
    const before = last
    last = { passed, files }
    if (!before) return
    const changed: string[] = []
    for (const [path, mark] of files) {
      const was = before.files.get(path)
      if (was === undefined ? inSight(before.passed, path.split('/')) : was !== mark) changed.push(path)
    }
    for (const path of before.files.keys()) if (!files.has(path) && inSight(passed, path.split('/'))) changed.push(path)
    for (const path of changed) onFile(join(root, ...path.split('/')))
  }

  const ask = (): void => {
    if (closed) return
    wanted = true
    // One look at a time: what is asked for while one runs makes one more after it.
    looking ??= (async () => {
      while (wanted && !closed) {
        await new Promise((done) => setTimeout(done, GATHER_MS))
        wanted = false
        await lookOnce().catch(fail)
        seen()
      }
      looking = null
    })()
  }

  let unlisten = (): void => {}
  try {
    unlisten = listen(root, (path) => (path === null || inSight(passedOver(), path.split(sep)) ? ask() : undefined), fail)
  } catch (e) {
    fail(e)
  }
  // The first look, after whoever made the watch has said what is passed over.
  ask()

  return {
    look: ask,
    ready: () => ready,
    close: async () => {
      if (closed) return
      closed = true
      unlisten()
      await looking
      seen()
    }
  }
}
