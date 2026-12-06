// "Move to Trash…" of a project in the Projects room: the project's folder goes to the system's Trash, never to a delete
// of MOLDA's own, and then it is taken off the list by whoever asked (`ipc.ts`). The Trash itself is handed in.

import { lstat } from 'node:fs/promises'
import type { TrashResult } from '../shared/bridge'
import type { ProjectInfo } from '../shared/project'
import { isFolderOf } from './project'

export interface TrashDeps {
  /** Whether the folder is on the list of known projects, by whichever of its paths. */
  isKnown(dir: string): boolean
  open(): Pick<ProjectInfo, 'id' | 'name'> | null
  /** Whether a project is being opened or made right now. */
  opening(): boolean
  /** Moves a folder to the system's Trash (`shell.trashItem`). It rejects where the Trash cannot take it. */
  trash(path: string): Promise<void>
}

/**
 * Moves the folder of a known project to the Trash. It answers why not, in words for the person, and changes nothing
 * for a folder that is not known, is a link or no folder, is the open project's or while a project is being opened.
 */
export async function trashProject(dir: string, deps: TrashDeps): Promise<TrashResult> {
  const refuse = (problem: string): TrashResult => ({ ok: false, problem })
  if (!deps.isKnown(dir)) return refuse(`${dir} is no project MOLDA knows.`)
  if (deps.opening()) return refuse('MOLDA is opening a project. Try again in a moment.')
  const found = await lstat(dir).catch(() => null)
  if (found?.isSymbolicLink()) return refuse(`${dir} is a link, and only a folder itself goes to the Trash.`)
  if (!found?.isDirectory()) return refuse(`${dir} is not a folder.`)
  const open = deps.open()
  if (open !== null && (await isFolderOf(open, dir))) return refuse(`Close ${open.name} before moving it to the Trash.`)
  try {
    await deps.trash(dir)
  } catch (e) {
    return refuse(`The Trash could not take ${dir}: ${e instanceof Error ? e.message : String(e)}`)
  }
  return { ok: true }
}
