// The small pictures of a project, under `.molda/pictures/`, which git is told to pass over: `<item>.png`, an item's
// 3D view, and `project.png`, the Assembly. The window takes them, as it takes a `look`'s; main asks after a good
// build, and as the project is left. They are for the eye alone: one that is not taken is passed over, and logged.

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Picture } from '@molda/sdk/ui'
import { LOOK_TIMEOUT_MS, type LookRequest, type PictureSize, pictureProblem } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import { MAX_PROJECT_PICTURE_BYTES } from '../shared/projectSummary'
import { ITEM_ID } from '../shared/ref'
import { said, within } from '../shared/within'
import { ensureIgnored } from './ignored'
import { FOLDER, ownFolder, whyNotOwn, writeOwn } from './own'

/** The least time between the pictures a project's builds ask for. */
export const PICTURE_EVERY_MS = 60_000
/** How long the leaving of a project waits for its last picture. */
export const LEAVE_MS = 3_000

const FOLDER_OF_PICTURES = 'pictures'
const ITEM_SIZE: PictureSize = { width: 320, height: 200 }
const PROJECT_SIZE: PictureSize = { width: 480, height: 300 }
/** The name of the project's own picture. An item of this id has none kept, whose file would be that one. */
const OF_PROJECT = 'project'
/** The most pictures of items that are told. */
const MOST_LISTED = 500

const versionOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 12)

/** The bytes of a plain file of a size a picture has, never through a link; null for anything else. */
async function pictureBytes(path: string): Promise<Buffer | null> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null)
  if (!handle) return null
  try {
    const what = await handle.stat()
    return what.isFile() && what.size <= MAX_PROJECT_PICTURE_BYTES ? await handle.readFile() : null
  } catch {
    return null
  } finally {
    await handle.close()
  }
}

/** A picture that was written: an item's, or with `item` null the project's. `version` is another for other bytes. */
export interface PictureTaken {
  projectId: string
  item: string | null
  version: string
}

export interface PicturesDeps {
  /** Asks the window for a picture. It rejects when there is no window, or no picture. */
  look(request: LookRequest): Promise<Picture>
  /** The project that is open. */
  open(): ProjectInfo | null
  /** Whether the window is up and shows this project: before it says so, a request sent to it is lost. */
  up(projectId: string): boolean
  /** Whether the item's kind draws something: one that draws nothing has no 3D view to take, and no place in the Assembly. Absent: it does. */
  draws?(projectId: string, itemId: string): boolean
  now?(): number
  /** Does `fn` in `ms`; answers what takes that back. */
  later?(fn: () => void, ms: number): () => void
  log?(line: string): void
}

/** A timer that keeps nothing running by itself. */
const inTime = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms)
  timer.unref?.()
  return () => clearTimeout(timer)
}

export class Pictures {
  /** When each project's builds last asked for pictures, by its id. */
  private readonly asked = new Map<string, number>()
  private readonly listeners = new Set<(m: PictureTaken) => void>()
  /** By project: the items with a good build whose pictures are still to be taken, in the order they were first held. */
  private readonly held = new Map<string, Set<string>>()
  /** By project: what takes back the timer to the end of its minute. */
  private readonly due = new Map<string, () => void>()
  /** One picture at a time: each is a scene of its own in the window. */
  private line: Promise<void> = Promise.resolve()

  constructor(private readonly deps: PicturesDeps) {}

  /**
   * A good build of an item: its picture and the project's are taken, at most once a minute for a project. The limit
   * delays and loses nothing: what is held back is taken when the minute is over, or as the project is left.
   */
  after(projectId: string, itemId: string): void {
    if (this.deps.open()?.id !== projectId || this.deps.draws?.(projectId, itemId) === false) return
    this.held.set(projectId, (this.held.get(projectId) ?? new Set()).add(itemId))
    this.flush(projectId)
  }

  /** The window says it shows this project: what waited for it is taken. */
  shown(projectId: string): void {
    this.flush(projectId)
  }

  /** Takes what is held of a project, if the window is up for it and its minute is over; else it stays held. */
  private flush(projectId: string): void {
    const project = this.deps.open()
    const held = this.held.get(projectId)
    if (!held || project?.id !== projectId || !this.deps.up(projectId)) return
    const now = (this.deps.now ?? Date.now)()
    const left = (this.asked.get(projectId) ?? -Infinity) + PICTURE_EVERY_MS - now
    if (left > 0) {
      if (!this.due.has(projectId)) {
        this.due.set(
          projectId,
          (this.deps.later ?? inTime)(() => {
            this.due.delete(projectId)
            this.flush(projectId)
          }, left)
        )
      }
      return
    }
    this.asked.set(projectId, now)
    this.drop(projectId)
    this.takeItems(project, held, () => LOOK_TIMEOUT_MS)
    void this.next(() => this.take(project, null, LOOK_TIMEOUT_MS))
  }

  /** Nothing is held of a project from here on, and no timer runs for it. */
  private drop(projectId: string): void {
    this.held.delete(projectId)
    this.due.get(projectId)?.()
    this.due.delete(projectId)
  }

  private takeItems(project: ProjectInfo, items: ReadonlySet<string>, timeoutMs: () => number): void {
    for (const id of items) {
      if (id !== OF_PROJECT) void this.next(() => this.take(project, id, timeoutMs()))
    }
  }

  /**
   * The project is about to be left, and is still the open one: the project's picture, as it is left, and then those of
   * the items still held back, in what is left of the time the leaving waits. It never rejects.
   */
  async leaving(projectId: string): Promise<void> {
    const project = this.deps.open()
    const held = this.held.get(projectId) ?? new Set<string>()
    this.drop(projectId)
    if (project?.id !== projectId || !this.deps.up(projectId)) return
    const until = Date.now() + LEAVE_MS
    void this.next(() => this.take(project, null, LEAVE_MS))
    this.takeItems(project, held, () => Math.max(until - Date.now(), 0))
    await within(this.line, LEAVE_MS)
  }

  /** The pictures of items that are on disk, of the open project: each item's id and its picture's version. */
  async list(projectId: string): Promise<Record<string, string>> {
    const project = this.deps.open()
    const found: Record<string, string> = {}
    if (project?.id !== projectId || (await whyNotOwn(project.dir, FOLDER_OF_PICTURES)) !== null) return found
    const folder = join(project.dir, FOLDER, FOLDER_OF_PICTURES)
    const names = await readdir(folder).catch(() => [])
    const items = names.flatMap((name) => (name.endsWith('.png') ? [name.slice(0, -4)] : [])).filter((id) => ITEM_ID.test(id) && id !== OF_PROJECT)
    for (const id of items.slice(0, MOST_LISTED)) {
      const bytes = await pictureBytes(join(folder, `${id}.png`))
      if (bytes) found[id] = versionOf(bytes)
    }
    return found
  }

  onChange(fn: (m: PictureTaken) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** Once nothing more is being taken. */
  settled(): Promise<void> {
    return this.line
  }

  private next(work: () => Promise<void>): Promise<void> {
    return (this.line = this.line.then(work))
  }

  /** It does not reject. A project left meanwhile has nothing asked for it, and nothing written into it. */
  private async take(project: ProjectInfo, item: string | null, timeoutMs: number): Promise<void> {
    const open = (): boolean => this.deps.open()?.id === project.id
    if (!open()) return
    const view = item === null ? 'assembly' : `${item}/scene`
    const name = `${item ?? OF_PROJECT}.png`
    const size = item === null ? PROJECT_SIZE : ITEM_SIZE
    try {
      const picture = await this.deps.look({ projectId: project.id, view, ref: null, camera: null, size, options: {}, bare: true, timeoutMs })
      // The window is not taken at its word.
      const wrong = pictureProblem(picture, size)
      if (wrong !== null) throw new Error(wrong)
      if (!open()) return
      await ensureIgnored(project.dir, [`${FOLDER_OF_PICTURES}/`])
      await ownFolder(project.dir, FOLDER_OF_PICTURES)
      await writeOwn(project.dir, `${FOLDER_OF_PICTURES}/${name}`, picture.data)
      for (const listener of this.listeners) listener({ projectId: project.id, item, version: versionOf(picture.data) })
    } catch (e) {
      ;(this.deps.log ?? console.error)(`no picture of ${view} was kept: ${said(e)}`)
    }
  }
}
