// The one watcher of a project: it says which source was written, moved or removed, and in which item.
//
// It watches the project's folder and passes over all but the items' folders. A watch on an item's folder itself would
// be lost for good when the folder is removed and made again, as a checkout may do; seen from the project's, it is not.
// No link is followed: what a link leads to is watched only where it stands, if that is inside an item.

import { relative, sep } from 'node:path'
import { watch } from 'chokidar'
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

export function watchSources(root: string, onChange: (item: string, path: string) => void,log: (line: string) => void = () => {}): SourceWatch {
  let watched: Array<SourceFolder & { way: string[]; matches(path: string): boolean; sharedMatches: ((path: string) => boolean) | null }> = []
  /** The ways to the folders of all the project's items. */
  let itemWays: string[][] = []
  let closed = false
  let first = true
  const namesOf = (path: string): string[] => {
    const way = relative(root, path)
    return way === '' ? [] : way.split(sep)
  }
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

  const anyShared = (): boolean => watched.some((folder) => folder.sharedMatches !== null)
  /** Whether these names are where no shared file is: an item's folder, `exports`, `.molda` and the other names passed over. */
  const notShared = (names: string[]): boolean =>
    names.some(ignoredName) || names[0] === 'exports' || itemWays.some((way) => way.length <= names.length && way.every((name, i) => names[i] === name))

  const watcher = watch(root, {
    ignoreInitial: true,
    followSymlinks: false,
    ignored: (path) => {
      const names = namesOf(path)
      // The project's folder itself always: it is asked about before any folder is set.
      if (names.length === 0 || onTheWay(names) || inside(names)) return false
      // What is left may hold a shared file: all of it is looked at when a kind shares any, and its events are sorted below.
      return !anyShared() || notShared(names)
    }
  })
  const ready = new Promise<void>((resolve) => watcher.once('ready', () => resolve()))
  watcher.on('all', (event, path) => {
    // A folder that comes or goes is told of by the files in it.
    if (closed || (event !== 'add' && event !== 'change' && event !== 'unlink')) return
    // Asked again: a folder taken away from those watched may still be told of.
    const names = namesOf(path)
    const found = inside(names)
    if (found) return found.folder.matches(found.path) ? onChange(found.folder.item, path) : undefined
    // Not in an item: a shared file is a source of each item whose kind says it matches.
    if (notShared(names)) return
    const whole = names.join('/')
    for (const folder of watched) if (folder.sharedMatches?.(whole)) onChange(folder.item, path)
  })
  let failed = false
  watcher.on('error', (e) => {
    if (failed) return
    failed = true
    log(`changes in ${root} may not be seen: ${String(e)}`)
  })

  return {
    set: (folders, items = []) => {
      if (closed) return
      const before = new Set(watched.map((folder) => folder.dir))
      const hadShared = anyShared()
      watched = folders.map((folder) => ({
        ...folder,
        way: namesOf(folder.dir),
        matches: sourceMatcher(folder.globs),
        sharedMatches: folder.shared?.length ? sourceMatcher(folder.shared) : null
      }))
      itemWays = [...new Set([...items, ...folders.map(({ dir }) => dir)])].map(namesOf)
      // One passed over until now is found by looking at the project's folder again, as are the folders that hold shared
      // files once a kind says it shares some; one not there yet is seen when it is made. The first are given before
      // the watch has looked at anything. An item's folder is never asked for by itself: it would be watched as a root
      // of its own.
      if (!first && (folders.some(({ dir }) => !before.has(dir)) || (!hadShared && anyShared()))) watcher.add(root)
      first = false
    },
    ready: () => ready,
    close: () => {
      closed = true
      return watcher.close()
    }
  }
}
