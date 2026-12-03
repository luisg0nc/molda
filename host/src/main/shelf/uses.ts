// Where the entries of the shelf are used: the copies `shelf_use` made in the projects MOLDA knows, each told by its
// `.shelf.json`. A project is read as the Projects room reads one (`brief/summary.ts`): from its folder, without opening
// it, with nothing written and no link followed. A copy is looked for where its kind puts one, so one that was moved is
// not found.

import { join } from 'node:path'
import type { ItemInfo } from '@molda/sdk'
import type { KnownProject } from '../../shared/project'
import { COPY_FILE, readCopyFile, type ShelfUse } from '../../shared/shelf'
import { within } from '../../shared/within'
import { bytesOf, eightAtOnce, projectFile, SUMMARY_MS } from '../brief/summary'
import { standing, walkDown } from './copy'

const MAX_MARKER_BYTES = 4096

/** An entry that copies are looked for of. */
export interface Sought {
  entry: string
  toolkit: string
  /** The item kinds it goes into. */
  into: readonly string[]
  /** The folder inside the item where a copy goes, as names; null where its kind cannot say. */
  placeIn(item: ItemInfo): string[] | null
}

/** The version of the copy of `entry` at `names` inside `dir`, every step of it a real folder; null for none. */
async function heldAt(dir: string, names: string[], entry: string): Promise<number | null> {
  try {
    const place = await walkDown(dir, names)
    if (!place.there) return null
    const bytes = await bytesOf(join(place.path, COPY_FILE), MAX_MARKER_BYTES)
    const copy = bytes ? readCopyFile(bytes.toString('utf8')) : null
    return copy?.entry === entry ? copy.version : null
  } catch {
    // A link or a file on the way: there is no copy there.
    return null
  }
}

/** The copies in one project: what is found in 2 s. A folder that is gone, or has no `molda.json`, has none. */
async function usesOf({ dir, name, missing }: KnownProject, sought: readonly Sought[]): Promise<Array<ShelfUse & { entry: string }>> {
  const found: Array<ShelfUse & { entry: string }> = []
  if (missing) return found
  let over = false
  const reading = async (): Promise<void> => {
    if (!(await standing(dir))?.isDirectory()) return
    const file = await projectFile(dir)
    for (const { id, toolkit, kind, folder } of file?.items ?? []) {
      const item: ItemInfo = { id, toolkit, kind, dir: join(dir, folder) }
      for (const one of sought) {
        if (over) return
        if (one.toolkit !== toolkit || !one.into.includes(kind)) continue
        const place = one.placeIn(item)
        const version = place ? await heldAt(dir, [folder, ...place], one.entry) : null
        if (version !== null) found.push({ entry: one.entry, dir, project: name, item: id, version })
      }
    }
  }
  await within(reading().catch((e: unknown) => console.error(e)), SUMMARY_MS)
  over = true
  return [...found]
}

/** Each sought entry's copies, in the order of the projects and of each project's items. */
export async function usesAmong(known: readonly KnownProject[], sought: readonly Sought[]): Promise<Record<string, ShelfUse[]>> {
  const all: Record<string, ShelfUse[]> = Object.fromEntries(sought.map((one) => [one.entry, []]))
  const found = sought.length === 0 ? [] : await eightAtOnce(known, (project) => usesOf(project, sought))
  for (const { entry, ...use } of found.flat()) all[entry]!.push(use)
  return all
}
