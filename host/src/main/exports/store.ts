// `<project>/.molda/exports.json`: the sets the host made, the saved exports with the files MOLDA wrote for them, and
// the files left by saved exports that were removed. It is held from when the project opens, so that a toolkit's list
// is answered at once. This is its one writer. A change is held once it is written. It is kept in git: what it says
// came from a file of the project, so every name in it that becomes a path is checked as it is read.

import { lstat, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { EXPORTS_FILE, type ExportSet,safeName, type SavedPieces } from '../../shared/exports'
import type { ProjectInfo } from '../../shared/project'
import { ITEM_ID } from '../../shared/ref'
import { said } from '../../shared/within'
import type { Notices } from '../notices'
import { FOLDER, whyNotOwn, writeOwn } from '../own'
import { EXPORT_ID } from '../toolkits/hostParts/exports'

const MAX_FILE_BYTES = 32 * 1024 * 1024

/** A file of `exports/<item>/` that MOLDA wrote. */
export interface SavedFile {
  name: string
  /** Of the bytes MOLDA wrote there. */
  sha256: string
  /** The build they are of. */
  build: number
  /** The last run did not make it. It stays where it is. */
  left?: true
  /** What a run under way is writing over it: both are MOLDA's until the run ends, so one that stops loses nothing. */
  next?: { sha256: string; build: number }
}

export interface SavedExport {
  id: string
  item: string
  toolkit: string
  export: string
  options: Record<string, unknown>
  pieces: SavedPieces
  keepUpToDate: boolean
  /** What its last run wrote; `build` is 0 until one has ended. */
  last?: { build: number; pieces: string[]; files: SavedFile[] }
}

/** A file a saved export wrote before it was removed: still MOLDA's, for whichever saved export makes that name next. */
export interface OrphanFile {
  item: string
  name: string
  sha256: string
}

export interface ExportRecords {
  /** Oldest first. */
  sets: ExportSet[]
  saved: SavedExport[]
  orphans: OrphanFile[]
}

const hash = z.string().regex(/^[0-9a-f]{64}$/)
const count = z.number().int().min(0)
const item = z.string().regex(ITEM_ID)
const exportId = z.string().regex(EXPORT_ID)
const toolkit = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)
const name = z.string().refine(safeName, 'is no name of a file in a folder')
const options = z.record(z.string(), z.unknown())

const setSchema = z.object({
  item,
  toolkit,
  export: exportId,
  build: count.min(1),
  options,
  pieces: z.array(z.string()),
  files: z.array(name),
  verdict: z.string(),
  madeAt: z.string(),
  kept: z.boolean()
})

const savedSchema = z.object({
  id: z.string().regex(/^S[1-9]\d{0,5}$/),
  item,
  toolkit,
  export: exportId,
  options,
  pieces: z.union([z.literal('all'), z.array(z.string())]),
  keepUpToDate: z.boolean(),
  last: z
    .object({
      build: count,
      pieces: z.array(z.string()),
      files: z.array(z.object({ name, sha256: hash, build: count, left: z.literal(true).optional(), next: z.object({ sha256: hash, build: count }).optional() }))
    })
    .optional()
})

const fileSchema = z.object({
  format: z.literal(1),
  sets: z.array(setSchema),
  saved: z.array(savedSchema),
  orphans: z.array(z.object({ item, name, sha256: hash })).optional()
})

const none = (): ExportRecords => ({ sets: [], saved: [], orphans: [] })
const oneLine = (words: string): string => words.replace(/\s*\n\s*/g, ' ')

interface Held {
  project: ProjectInfo
  records: ExportRecords
  /** Why its file must not be written over: it could not be read, nor moved aside. */
  keep?: string
}

export interface ExportStoreDeps {
  project(id: string): ProjectInfo | undefined
  notices: Pick<Notices, 'notify'>
}

export class ExportStore {
  private readonly held = new Map<string, Held>()
  /** One change at a time for each project's file, by its folder: a project reads what was written. */
  private readonly lines = new Map<string, Promise<unknown>>()
  private readonly listeners = new Set<(projectId: string) => void>()

  constructor(private readonly deps: ExportStoreDeps) {}

  /** Reads the record of a project that is opened. It does not reject: a file that cannot be read is moved aside. */
  async open(project: ProjectInfo): Promise<void> {
    this.held.set(project.id, await this.inLine(project.dir, () => this.load(project)))
  }

  /** The project open now, or none: what is held of any other is let go. */
  keepOnly(projectId: string | null): void {
    for (const id of [...this.held.keys()]) if (id !== projectId) this.held.delete(id)
  }

  /** A copy of what is held of the project; nothing for one that is not open. */
  read(projectId: string): ExportRecords {
    return structuredClone(this.held.get(projectId)?.records ?? none())
  }

  /** Changes the record as it stands then, and writes it. It rejects, with nothing changed, when it cannot. */
  change<T>(projectId: string, change: (records: ExportRecords) => T): Promise<T> {
    const held = this.held.get(projectId)
    if (!held || !this.deps.project(projectId)) return Promise.reject(new Error('That project is not open.'))
    return this.inLine(held.project.dir, async () => {
      if (held.keep !== undefined) throw new Error(held.keep)
      const next = structuredClone(held.records)
      const answer = change(next)
      const { sets, saved, orphans } = next
      const text = `${JSON.stringify({ format: 1, sets, saved, ...(orphans.length ? { orphans } : {}) }, null, 2)}\n`
      if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error(`${this.path(held.project)} would be over ${MAX_FILE_BYTES / 1024 / 1024} MB, so it is not written. Remove some exports.`)
      await writeOwn(held.project.dir, EXPORTS_FILE, text)
      held.records = next
      this.tell(projectId)
      return answer
    })
  }

  onChange(fn: (projectId: string) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** What is still being written, which never rejects; null at rest. */
  writing(): Promise<unknown> | null {
    return this.lines.size ? Promise.allSettled([...this.lines.values()]) : null
  }

  private inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
    const done = (this.lines.get(key) ?? Promise.resolve()).catch(() => {}).then(work)
    this.lines.set(key, done)
    const over = (): void => void (this.lines.get(key) === done && this.lines.delete(key))
    done.then(over, over)
    return done
  }

  private tell(projectId: string): void {
    for (const listener of this.listeners) {
      try {
        listener(projectId)
      } catch (e) {
        console.error(e)
      }
    }
  }

  private path({ dir }: ProjectInfo): string {
    return join(dir, FOLDER, EXPORTS_FILE)
  }

  private async load(project: ProjectInfo): Promise<Held> {
    const empty: Held = { project, records: none() }
    // Not MOLDA's own: nothing is read through it, and a write says why.
    if ((await whyNotOwn(project.dir).catch(said)) !== null) return empty
    const path = this.path(project)
    try {
      const what = await lstat(path)
      if (!what.isFile()) throw new Error('it is not a plain file')
      if (what.size > MAX_FILE_BYTES) throw new Error(`it is over ${MAX_FILE_BYTES / 1024 / 1024} MB`)
      const read = fileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
      if (!read.success) {
        const [issue] = read.error.issues
        throw new Error(`${issue!.path.join('.') || 'it'}: ${issue!.message}`)
      }
      const { sets, saved, orphans = [] } = read.data
      return { project, records: { sets, saved, orphans } }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return empty
      return this.moveAside(empty, path, oneLine(said(e)))
    }
  }

  private async moveAside(held: Held, path: string, why: string): Promise<Held> {
    const aside = `${path}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`
    const told = (words: string): void => this.deps.notices.notify(`exports:${aside}`, `${path} cannot be read (${why}): ${words}`)
    try {
      await rename(path, aside)
    } catch (e) {
      const keep = `${path} cannot be read, and is not written over. Move it away and open the project again.`
      told(`and it could not be moved aside (${oneLine(said(e))}). ${keep}`)
      return { ...held, keep }
    }
    told(`it is kept as ${aside}, and the project starts with no exports recorded. Files in the exports folder are then taken for yours, and none is written over.`)
    return held
  }
}
