// What the Projects room shows of a project that is known: its toolkits and items, the questions that wait there, its
// newest build and its picture, read from its folder without opening it. Nothing is written, and no link is followed.
// The verdicts are not read (`brief-state.json`): a waiting question needs none.

import { constants } from 'node:fs'
import { type FileHandle, open } from 'node:fs/promises'
import { join } from 'node:path'
import { BRIEF_FILE, idNumber, MAX_BRIEF_BYTES, readBriefFile, scopeWords } from '../../shared/brief'
import type { KnownProject } from '../../shared/project'
import { PROJECT_FILE, type ProjectFile, readProjectFile } from '../../shared/projectFile'
import { MAX_PROJECT_PICTURE_BYTES, type ProjectSummary, type WaitingQuestion } from '../../shared/projectSummary'
import { within } from '../../shared/within'
import { recordOf } from '../builds/records'
import { FOLDER, whyNotOwn } from '../own'

export type { ProjectSummary, WaitingQuestion }

/** How long one project is read for. What is read by then is what is told of it. */
export const SUMMARY_MS = 2000
/** How many projects are read at once. */
export const MOST_AT_ONCE = 8

/** The most of `molda.json` that is read here. */
const MAX_PROJECT_BYTES = 4 * 1024 * 1024
/** The most of the end of a file of builds that is looked through for its last line. */
const MAX_LINE_BYTES = 4 * 1024 * 1024
const PIECE = 64 * 1024
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** What `read` makes of a plain file, never through a link; null for anything else, or none, or one it cannot read. */
async function ofFile<T>(path: string, read: (handle: FileHandle, size: number) => Promise<T>): Promise<T | null> {
  let handle: FileHandle | undefined
  try {
    // A link is not followed, and a pipe is not waited on.
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const what = await handle.stat()
    return what.isFile() ? await read(handle, what.size) : null
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => {})
  }
}

export const bytesOf = (path: string, most: number): Promise<Buffer | null> => ofFile(path, async (handle, size) => (size <= most ? handle.readFile() : null))

/** The last line of a file that has something on it. */
const lastLine = (path: string): Promise<string | null> =>
  ofFile(path, async (handle, size) => {
    let tail = Buffer.alloc(0)
    for (let from = size; from > 0 && tail.length < MAX_LINE_BYTES; ) {
      const piece = Buffer.alloc(Math.min(PIECE, from))
      from -= piece.length
      await handle.read(piece, 0, piece.length, from)
      tail = Buffer.concat([piece, tail])
      const lines = tail.toString('utf8').trimEnd()
      // A line break before the last words: the line is whole.
      const at = lines.lastIndexOf('\n')
      if (at >= 0) return lines.slice(at + 1)
    }
    return tail.length < MAX_LINE_BYTES ? tail.toString('utf8').trim() : null
  })

/** A folder under the app's own that may be read through: real folders all the way. */
const readable = async (dir: string, ...inside: string[]): Promise<boolean> => (await whyNotOwn(dir, ...inside)) === null

/** A project's `molda.json`; null for none that can be read. */
export async function projectFile(dir: string): Promise<ProjectFile | null> {
  const bytes = await bytesOf(join(dir, PROJECT_FILE), MAX_PROJECT_BYTES)
  const read = bytes ? readProjectFile(bytes.toString('utf8')) : null
  return read?.ok ? read.file : null
}

async function waitingIn({ dir, name }: KnownProject, file: ProjectFile | null): Promise<WaitingQuestion[]> {
  if (!(await readable(dir))) return []
  const bytes = await bytesOf(join(dir, FOLDER, BRIEF_FILE), MAX_BRIEF_BYTES)
  const read = bytes ? readBriefFile(bytes.toString('utf8')) : null
  if (!read?.ok) return []
  const items = new Set(file?.items.map((item) => item.id))
  return read.file.entries
    .filter((entry) => entry.question?.state === 'open')
    .sort((a, b) => idNumber(a.id) - idNumber(b.id))
    .map(({ seq: _seq, ...entry }) => {
      const { scope } = entry
      // With no `molda.json` to read, nothing is said to be gone: an id is all that is known.
      const byId = !file && scope.on !== 'project'
      const scopeLabel = byId ? (scope.on === 'item' ? scope.item : scope.link) : scopeWords(scope, file?.links ?? [], items)
      return { dir, projectName: name, entry, scopeLabel }
    })
}

async function newestBuild(dir: string, file: ProjectFile | null): Promise<ProjectSummary['lastBuild']> {
  if (!file || !(await readable(dir, 'builds'))) return null
  let newest: ProjectSummary['lastBuild'] = null
  // One at a time: a project may list many items, and eight projects are read at once.
  for (const { id } of file.items) {
    const line = await lastLine(join(dir, FOLDER, 'builds', `${id}.jsonl`))
    const record = line ? recordOf(line, id) : null
    if (!record || (newest && !(Date.parse(record.endedAt) > Date.parse(newest.endedAt)))) continue
    newest = { item: id, status: record.status as 'ok' | 'failed', endedAt: record.endedAt, verdict: record.verdict }
  }
  return newest
}

async function pictureOf(dir: string): Promise<string | null> {
  if (!(await readable(dir, 'pictures'))) return null
  const bytes = await bytesOf(join(dir, FOLDER, 'pictures', 'project.png'), MAX_PROJECT_PICTURE_BYTES)
  return bytes?.subarray(0, PNG.length).equals(PNG) ? `data:image/png;base64,${bytes.toString('base64')}` : null
}

/** Reads only, follows no link, never throws: what it cannot read is left out. 2 s for a project. */
export async function projectSummary(known: KnownProject): Promise<ProjectSummary> {
  const found: ProjectSummary = { dir: known.dir, toolkits: [], items: 0, waiting: [], lastBuild: null, picture: null }
  if (known.missing) return found
  const left = (e: unknown): void => console.error(e)
  const reading = async (): Promise<void> => {
    const file = await projectFile(known.dir)
    found.toolkits = file?.toolkits ?? []
    found.items = file?.items.length ?? 0
    await Promise.all([
      waitingIn(known, file).then((waiting) => void (found.waiting = waiting), left),
      newestBuild(known.dir, file).then((build) => void (found.lastBuild = build), left),
      pictureOf(known.dir).then((picture) => void (found.picture = picture), left)
    ])
  }
  await within(reading().catch(left), SUMMARY_MS)
  // A copy: a read that was given up on may still fill in what it has.
  return { ...found }
}

/** What `read` makes of each of these projects, in their order, 8 read at once. */
export async function eightAtOnce<T>(known: readonly KnownProject[], read: (one: KnownProject) => Promise<T>): Promise<T[]> {
  const all = new Array<T>(known.length)
  let next = 0
  const reader = async (): Promise<void> => {
    while (next < known.length) {
      const at = next++
      all[at] = await read(known[at]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(MOST_AT_ONCE, known.length) }, reader))
  return all
}

/** The summaries of these projects, in their order. */
export const summaries = (known: readonly KnownProject[], read: (one: KnownProject) => Promise<ProjectSummary> = projectSummary): Promise<ProjectSummary[]> =>
  eightAtOnce(known, read)
