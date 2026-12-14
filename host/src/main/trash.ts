// "Move to Trash…" of a project in the Projects room: the project's folder goes to the system's Trash, never to a delete
// of MOLDA's own, and then it is taken off the list by whoever asked (`ipc.ts`). The Trash itself is handed in. Whoever
// asks runs it in the open project's turn (`Opened.exclusive`), so that no project opens or closes while it runs.

import { lstat, realpath } from 'node:fs/promises'
import { sep } from 'node:path'
import type { TrashResult } from '../shared/bridge'
import type { ProjectInfo } from '../shared/project'

export interface TrashDeps {
  /** The folders of the known projects, each as the list holds it. */
  known(): readonly string[]
  /** The open project, with its folder. */
  open(): Pick<ProjectInfo, 'name' | 'dir'> | null
  /** The long builds that go on in projects that were closed (`Builds.awayBuilds`), with their projects' folders. */
  goingOn?(): ReadonlyArray<{ dir: string; project: string; item: string }>
  /** Moves a folder to the system's Trash (`shell.trashItem`). It rejects where the Trash cannot take it. */
  trash(path: string): Promise<void>
}

/** The real path of a folder, or null where it cannot be had. */
const real = (path: string): Promise<string | null> => realpath(path).catch(() => null)

/** Whether one real path is the other or a folder within it. */
const within = (inner: string, outer: string): boolean => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep)

/**
 * Moves the folder of a known project to the Trash. It answers why not, in words for the person, and changes nothing
 * for a folder that is not on the list as it is named, is a link or no folder, holds the open project or is held by it,
 * holds or is held by a project whose long build goes on after it was closed, or holds another known project.
 */
export async function trashProject(dir: string, deps: TrashDeps): Promise<TrashResult> {
  const refuse = (problem: string): TrashResult => ({ ok: false, problem })
  // By the very path the list holds: another of its names may be a link to another project's folder.
  if (!deps.known().includes(dir)) return refuse(`${dir} is no project MOLDA knows.`)
  const found = await lstat(dir).catch(() => null)
  if (found?.isSymbolicLink()) return refuse(`${dir} is a link, and only a folder itself goes to the Trash.`)
  if (!found?.isDirectory()) return refuse(`${dir} is not a folder.`)
  const itself = await real(dir)
  if (itself === null) return refuse(`${dir} is not a folder.`)
  const open = deps.open()
  if (open !== null) {
    const openAt = await real(open.dir)
    if (openAt !== null && (within(openAt, itself) || within(itself, openAt))) return refuse(`Close ${open.name} before moving ${dir} to the Trash.`)
  }
  for (const build of deps.goingOn?.() ?? []) {
    const at = await real(build.dir)
    if (at !== null && (within(at, itself) || within(itself, at))) {
      return refuse(`${build.item} is still building in ${build.project}. Cancel it in the Projects room, or wait for it to end, before moving ${dir} to the Trash.`)
    }
  }
  for (const other of deps.known()) {
    if (other === dir) continue
    const at = await real(other)
    if (at !== null && within(at, itself)) return refuse(`${dir} holds another project on the list, ${other}. Move that one first.`)
  }
  try {
    await deps.trash(dir)
  } catch (e) {
    return refuse(`The Trash could not take ${dir}: ${e instanceof Error ? e.message : String(e)}`)
  }
  return { ok: true }
}
