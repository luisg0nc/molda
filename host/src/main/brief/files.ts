// The files of the brief's references, kept with the project in `.molda/brief/files/`. A file's name there begins with
// a hash of its bytes, so that one dropped twice is kept once.

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, readFile, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { type Entry, MAX_REFERENCE_BYTES, REFERENCE_FOLDERS } from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import { writeFileAtomic } from '../atomic'
import { FOLDER, ownFolder, whyNotOwn } from '../own'

type Reference = NonNullable<Entry['reference']>

const TYPES: Record<string, Reference['type']> = {
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.gif': 'image',
  '.pdf': 'pdf',
  '.step': 'step',
  '.stp': 'step'
}
/** The most characters of a file's name that its copy keeps. */
const MOST_NAME = 80

/** A name a URL and every file system take as it is, cut so that its ending stays. */
function safeName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '-')
  const ending = extname(safe)
  return safe.length > MOST_NAME ? `${safe.slice(0, MOST_NAME - ending.length)}${ending}` : safe
}

/** What a plain file holds, never through a link; null for anything else, or none. */
async function plainBytes(path: string): Promise<Buffer | null> {
  const what = await lstat(path).catch(() => null)
  return what?.isFile() ? readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW }) : null
}

/**
 * Copies a file the person dropped into the project's references, and says what an entry holds of it. `named` answers
 * the reference file an entry already names that is this one somewhere, as that entry writes it: its name is taken, so
 * that no two names of one file are made.
 */
export async function addReference(project: ProjectInfo, source: string, named: (file: string) => string | null = () => null): Promise<Reference> {
  const name = basename(source)
  const ending = extname(name).toLowerCase()
  const type = Object.hasOwn(TYPES, ending) ? TYPES[ending] : undefined
  if (!type) throw new Error(`Only photos, PDFs and STEP files are references: ${name} is none.`)
  const what = await lstat(source).catch((e: NodeJS.ErrnoException) => {
    throw new Error(`${name} cannot be read (${e.code ?? e.message}).`)
  })
  if (!what.isFile()) throw new Error(`${name} is not a plain file: a link or a folder is not a reference.`)
  const tooLarge = `${name} is over ${MAX_REFERENCE_BYTES / 1024 / 1024} MB, the most a reference may be.`
  if (what.size > MAX_REFERENCE_BYTES) throw new Error(tooLarge)
  const data = await readFile(source, { flag: constants.O_RDONLY | constants.O_NOFOLLOW })
  // It may have grown since it was looked at.
  if (data.length > MAX_REFERENCE_BYTES) throw new Error(tooLarge)
  const made = [...REFERENCE_FOLDERS, `${createHash('sha256').update(data).digest('hex').slice(0, 16)}-${safeName(name)}`].join('/')
  // The same name somewhere is the same hash, so the same bytes.
  const file = named(made) ?? made
  const path = join(await ownFolder(project.dir, ...REFERENCE_FOLDERS), basename(file))
  // The rename of a whole file takes the place of a link or of half a file, and writes through neither.
  if (!(await plainBytes(path))?.equals(data)) await writeFileAtomic(path, data, { makeFolder: false })
  return { file, name, type, bytes: data.length }
}

/** Deletes a reference's file, which no entry names any more. `file` is one `isReferenceFile` takes. */
export async function deleteReference(project: ProjectInfo, file: string): Promise<void> {
  if ((await whyNotOwn(project.dir, ...REFERENCE_FOLDERS)) !== null) return
  await unlink(join(project.dir, FOLDER, file)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
  })
}
