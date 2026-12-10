// The history of a project's sources: every file a build was made of, stored once by its hash in
// `<project>/.molda/history/files/<first 2 of the hash>/<the hash>`. A build's record names its files by those hashes.
// Which files are sources, and which are left out, is `sources.ts`. Nothing is taken out of the history.

import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ItemInfo, ProjectRef } from '@molda/sdk'
import { FOLDER, ownFolder, whyNotOwn, writeOwn } from '../own'
import { bytesOf, hashOf, type KeepFile, readSources, type SharedRead, type Sources } from './sources'

const FILES = ['history', 'files']
const HASH = /^[0-9a-f]{64}$/

/** Writes the file of a hash, when it is not there. */
async function store(dir: string, hash: string, bytes: Uint8Array): Promise<void> {
  const inside = [...FILES, hash.slice(0, 2)]
  // Asked first: what is seen through a link in the place of a folder is not the history's.
  const path = join(await ownFolder(dir, ...inside), hash)
  if ((await lstat(path).catch(() => null))?.isFile()) return
  await writeOwn(dir, [...inside, hash].join('/'), bytes)
}

/**
 * The sources of an item as `readSources` says them, each of them stored. Null when the item's folder is not there. A
 * file that cannot be stored is listed in `skipped` and does not reject: the history is no reason for a build to fail.
 */
export function keepSources(project: ProjectRef, item: ItemInfo, globs: string[], shared?: SharedRead): Promise<Sources | null> {
  const keep: KeepFile = (hash, bytes) => store(project.dir, hash, bytes)
  return readSources(item.dir, globs, keep, shared)
}

/**
 * Keeps these bytes in the project's history, as a build's source is kept, and answers their hash once the history
 * holds them. It rejects where they cannot be kept, or where what the history then holds under the hash is not them.
 */
export async function keepBytes(project: ProjectRef, bytes: Uint8Array): Promise<string> {
  const hash = hashOf(bytes)
  await store(project.dir, hash, bytes)
  if (!(await readSource(project, hash))) throw new Error('the history does not hold them after they were written')
  return hash
}

/** The bytes the history holds under a hash, or null when it holds none that are the hash's. No link is followed. */
export async function readSource(project: ProjectRef, hash: string): Promise<Uint8Array | null> {
  // The hash is a file's name, and the start of it a folder's.
  if (!HASH.test(hash)) return null
  const inside = [...FILES, hash.slice(0, 2)]
  try {
    if ((await whyNotOwn(project.dir, ...inside)) !== null) return null
    const bytes = await bytesOf(join(project.dir, FOLDER, ...inside, hash))
    return bytes && hashOf(bytes) === hash ? bytes : null
  } catch {
    return null
  }
}
