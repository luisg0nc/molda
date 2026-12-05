// Whether a folder holds a name spelled exactly so. A computer that takes names that differ only in capitals for one
// file answers a `stat` for any of them, so the folder's listing is what is asked, never a `stat`.

import { readdir } from 'node:fs/promises'
import { otherSpelling } from '../shared/fileNames'

/** How a folder is listed: an object of its own, so that a test may stand in for the disk of another computer. */
export const disk = { list: (folder: string): Promise<string[]> => readdir(folder) }

/** Whether the name is in the folder as written, and how else it is spelled there, if it is. */
export interface Spelled {
  exact: boolean
  other: string | null
}

/** A folder that is not there holds neither. Rejects for one that cannot be listed. */
export async function spelled(folder: string, name: string): Promise<Spelled> {
  const names = await disk.list(folder).catch((e: NodeJS.ErrnoException): string[] => {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return []
    throw e
  })
  return { exact: names.includes(name), other: otherSpelling(names, name) }
}

/** Why an item's folder that is there only in another spelling is not taken for it. */
export const spelledWords = (id: string, other: string): string => `The folder ${id} is there as ${other}, and must be named exactly ${id}.`
