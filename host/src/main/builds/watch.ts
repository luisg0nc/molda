// The one watcher of a project: it says which source was written, moved or removed, and in which item.
//
// It watches the project's folder and passes over all but the items' folders. A watch on an item's folder itself would
// be lost for good when the folder is removed and made again, as a checkout may do; seen from the project's, it is not.
// No link is followed: what a link leads to is watched only where it stands, if that is inside an item.
//
// On macOS the watch is `lookWatch`'s, since a watch for each folder loses events there. Elsewhere it is chokidar's.
// What is passed over and what a file is a source of are the same for both.

import { relative, sep } from 'node:path'
import { watch } from 'chokidar'
import { type Listen, lookWatch, type PassedOver } from './lookWatch'
import { ignoredName, sourceMatcher } from './sources'

/** An item whose sources are watched for: its folder, which is inside the project's, and its kind's globs. */
export interface SourceFolder {
  item: string
  dir: string
  globs: readonly string[]
  /** The globs of the files its kind shares (`KindDef.shared`), matched against a path from the project's folder. */
  shared?: readonly string[]
}

export interface SourceWatch {
  /**
   * The folders watched from now on. `items` are the folders of all the project's items, whether or not they build:
   * a shared file is never one inside any of them.
   */
  set(folders: SourceFolder[], items?: readonly string[]): void
  /** Once what was there when the watch began has been looked at. */
  ready(): Promise<void>
  close(): Promise<void>
}

/** What the folders watched make of a path, given by its names from the project's folder. */
interface Rules {
  passedOver: PassedOver
  /** The items a file there is a source of. */
  sourceOf(names: string[]): string[]
  anyShared: boolean
}

function rulesOf(folders: SourceFolder[], items: readonly string[], namesOf: (path: string) => string[]): Rules {
  const watched = folders.map((folder) => ({
    ...folder,
    way: namesOf(folder.dir),
    matches: sourceMatcher(folder.globs),
    sharedMatches: folder.shared?.length ? sourceMatcher(folder.shared) : null
  }))
  /** The ways to the folders of all the project's items. */
  const itemWays = [...new Set([...items, ...folders.map(({ dir }) => dir)])].map(namesOf)
  /** The watched folder these names are inside, and the path from it; null for what is no item's. */
  const inside = (names: string[]) => {
    for (const folder of watched) {
      if (names.length <= folder.way.length || !folder.way.every((name, i) => names[i] === name)) continue
      const below = names.slice(folder.way.length)
      return below.some(ignoredName) ? null : { folder, path: below.join('/') }
    }
    return null
  }
  /** Whether these names lead to a watched folder, or are one. */
  const onTheWay = (names: string[]): boolean => watched.some((folder) => names.every((name, i) => folder.way[i] === name))
  const anyShared = watched.some((folder) => folder.sharedMatches !== null)
  /** Whether these names are where no shared file is: an item's folder, `exports`, `.molda` and the other names passed over. */
  const notShared = (names: string[]): boolean =>
    names.some(ignoredName) || names[0] === 'exports' || itemWays.some((way) => way.length <= names.length && way.every((name, i) => names[i] === name))
  return {
    anyShared,
    passedOver: (names) => {
      // The project's folder itself always: it is asked about before any folder is set.
      if (names.length === 0 || onTheWay(names) || inside(names)) return false
      // What is left may hold a shared file: all of it is looked at when a kind shares any, and its events are sorted below.
      return !anyShared || notShared(names)
    },
    sourceOf: (names) => {
      const found = inside(names)
      if (found) return found.folder.matches(found.path) ? [found.folder.item] : []
      // Not in an item: a shared file is a source of each item whose kind says it matches.
      if (notShared(names)) return []
      const whole = names.join('/')
      return watched.filter((folder) => folder.sharedMatches?.(whole)).map((folder) => folder.item)
    }
  }
}

export function watchSources(root: string, onChange: (item: string, path: string) => void, log: (line: string) => void = () => {}, platform: NodeJS.Platform = process.platform, listen?: Listen): SourceWatch {
  const namesOf = (path: string): string[] => {
    const way = relative(root, path)
    return way === '' ? [] : way.split(sep)
  }
  let rules = rulesOf([], [], namesOf)
  let dirs = new Set<string>()
  let closed = false
  let first = true
  /** A file was added, changed or removed. The rules are asked now: a folder taken away from those watched may still be told of. */
  const changed = (path: string): void => {
    if (closed) return
    for (const item of rules.sourceOf(namesOf(path))) onChange(item, path)
  }

  const eyes = platform === 'darwin' ? looking() : following()

  function looking() {
    const watcher = lookWatch(root, () => rules.passedOver, changed, log, { listen })
    // What comes into sight is looked at without a word, and what is not there yet is seen when it is made.
    return { folders: () => watcher.look(), ready: watcher.ready, close: watcher.close }
  }

  function following() {
    let failed = false
    let stopped = false
    const open = () => {
      const watcher = watch(root, { ignoreInitial: true, followSymlinks: false, ignored: (path) => rules.passedOver(namesOf(path)) })
      const ready = new Promise<void>((resolve) => watcher.once('ready', () => resolve()))
      watcher.on('all', (event, path) => {
        // A folder that comes or goes is told of by the files in it.
        if (event === 'add' || event === 'change' || event === 'unlink') changed(path)
      })
      watcher.on('error', (e) => {
        if (failed) return
        failed = true
        log(`changes in ${root} may not be seen: ${String(e)}`)
      })
      return { watcher, ready }
    }
    type Watch = ReturnType<typeof open> & { number: number }
    let opened = 0
    const numbered = (): Watch => ({ ...open(), number: opened++ })
    const first = numbered()
    let current = first
    /** The watches that have not looked at the folder yet. */
    const coming = new Set<Watch>()
    /** The closes of watches that were taken over, which `close` waits for too. */
    const closing = new Set<Promise<void>>()
    const shut = (one: Watch): void => {
      const done: Promise<void> = one.watcher.close().then(
        () => void closing.delete(done),
        (e: unknown) => {
          closing.delete(done)
          log(`a watch of ${root} did not close: ${String(e)}`)
        }
      )
      closing.add(done)
    }
    return {
      // One passed over until now is found by looking at the project's folder anew, as are the folders that hold shared
      // files once a kind says it shares some; one not there yet is seen when it is made. chokidar looks again at a
      // folder it already watches only when it is closed and watched anew, so a second watch looks, and takes over once
      // it has: the first goes on telling of what it sees until then. The first are given before the watch has looked at
      // anything. An item's folder is never asked for by itself: it would be watched as a root of its own.
      folders: (more: boolean) => {
        if (!more || stopped) return
        const next = numbered()
        coming.add(next)
        void next.ready.then(() => {
          // A watch opened earlier read the folder under older rules: it never takes over from a newer one, and the
          // newest that has looked ends every older one, whichever was ready first.
          if (stopped || !coming.delete(next) || next.number < current.number) return
          shut(current)
          current = next
          for (const older of [...coming]) {
            if (older.number > next.number) continue
            coming.delete(older)
            shut(older)
          }
        })
      },
      ready: () => first.ready,
      close: async () => {
        stopped = true
        const open = [current, ...coming]
        coming.clear()
        await Promise.all([...open.map(({ watcher }) => watcher.close()), ...closing])
      }
    }
  }

  return {
    set: (folders, items = []) => {
      if (closed) return
      const before = dirs
      const hadShared = rules.anyShared
      rules = rulesOf(folders, items, namesOf)
      dirs = new Set(folders.map((folder) => folder.dir))
      eyes.folders(!first && (folders.some(({ dir }) => !before.has(dir)) || (!hadShared && rules.anyShared)))
      first = false
    },
    ready: () => eyes.ready(),
    close: () => {
      closed = true
      return eyes.close()
    }
  }
}
