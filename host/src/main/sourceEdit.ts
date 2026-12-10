// The person's change to a source of an item, made in its toolkit's own panel (`MainHost.items.writeSource`, SDK 1.3),
// and the read it is made over (`readSource`). The host writes the file for the person: one source of the item, by its
// kind's own `sources`, whole, over the very bytes the toolkit read, once those bytes are in the history. Nothing is
// made or removed, and no other file is touched. A build follows, as after any save, and is the person's; the next
// prompt says it once. That only the person's press in the toolkit's own UI may ask is held where the call comes in
// (`toolkits/mainHost.ts`).

import { join } from 'node:path'
import type { ItemInfo, KindDef } from '@molda/sdk'
import type { ProjectInfo } from '../shared/project'
import { said } from '../shared/within'
import type { Builds } from './builds'
import { keepBytes } from './builds/history'
import { bytesOf, hashOf, MAX_SOURCE_BYTES, readSources, type SharedRead, sourceMatcher, type Sources } from './builds/sources'
import { MOST_TOLD, standingAt } from './goBack'
import { ChangedMeanwhile, isItemPath, writeItemFiles } from './own'

const MiB = 1024 * 1024
const SHA256 = /^[0-9a-f]{64}$/
/** A lone surrogate, which no UTF-8 can hold. */
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
/** The most characters of a path that a prompt's line names: the rest is cut. */
export const MOST_PATH_SAID = 200

/** A source of an item as it is now, and all the item's sources and shared files as they were read with it. */
interface SourceFile {
  bytes: Buffer
  sha256: string
  read: Sources
}

/**
 * The bytes of a source of the item, by its kind's `sources` as the builds read them; it throws, in words, for a path
 * that is no source a toolkit may read or change: not a file of the item, not matched, left out of the sources or not
 * kept by the history, a link or behind one, or not there.
 */
async function sourceOf(item: ItemInfo, kind: KindDef, path: unknown, shared?: SharedRead): Promise<SourceFile> {
  if (!kind.sources) throw new Error(`${item.id} is not built from sources, so it has none to change`)
  if (typeof path !== 'string' || !isItemPath(path)) throw new Error(`${JSON.stringify(path)} is not the path of a file in ${item.id}, written with /`)
  if (!sourceMatcher(kind.sources)(path)) throw new Error(`${path} is no source of ${item.id}`)
  const read = await readSources(item.dir, kind.sources, undefined, shared)
  if (!read) throw new Error(`${item.id}'s folder is not there`)
  const standing = await standingAt(item.dir, path)
  if (standing === 'link') throw new Error(`${path} is a link, or is behind one: MOLDA changes no file through a link`)
  if (standing === 'none') throw new Error(`${item.id} has no ${path}: MOLDA changes a file that is there, and makes none`)
  if (standing === 'other') throw new Error(`${path} is not a file`)
  const left = read.skipped.find((one) => one.path === path && !one.shared)
  if (left) throw new Error(`${path} is left out of ${item.id}'s sources: ${left.why}`)
  if (!Object.hasOwn(read.sources, path)) throw new Error(`${path} is not among ${item.id}'s sources`)
  const bytes = await bytesOf(join(item.dir, path)).catch(() => {
    throw new Error(`${path} cannot be read`)
  })
  if (!bytes) throw new Error(`${path} is over ${MAX_SOURCE_BYTES / MiB} MiB, so the history does not keep it`)
  return { bytes, sha256: hashOf(bytes), read }
}

/** The text of a file's bytes, read as UTF-8 with a byte order mark kept; it throws for bytes that are not UTF-8. */
function textOf(bytes: Uint8Array, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error(`${path} is not UTF-8 text`)
  }
}

/** `readSource`: a source of the item as it is now, as text, and the SHA-256 of its bytes. */
export async function readItemSource(item: ItemInfo, kind: KindDef, path: unknown): Promise<{ text: string; sha256: string }> {
  const { bytes, sha256 } = await sourceOf(item, kind, path)
  return { text: textOf(bytes, path as string), sha256 }
}

/** What `writeSource` was asked to do, held to its rules; it throws, in words, for anything else. */
function editOf(edit: unknown, item: ItemInfo): { path: string; bytes: Buffer; was: string } {
  const { path, text, was } = (typeof edit === 'object' && edit !== null ? edit : {}) as Record<string, unknown>
  if (typeof path !== 'string' || !isItemPath(path)) throw new Error(`writeSource takes the path of a source of ${item.id}, written with /`)
  if (typeof text !== 'string') throw new Error(`writeSource takes the text ${path} is to have`)
  if (LONE.test(text)) throw new Error(`The text for ${path} has a lone surrogate, which UTF-8 cannot hold: nothing is written`)
  if (typeof was !== 'string' || !SHA256.test(was)) throw new Error(`writeSource takes was, the SHA-256 that readSource answered for ${path}`)
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > MAX_SOURCE_BYTES) throw new Error(`The text for ${path} is over ${MAX_SOURCE_BYTES / MiB} MiB as UTF-8: nothing is written`)
  return { path, bytes, was }
}

const changedWords = (path: string): string => `${path} changed since it was read: nothing is written. Read it again, and show what it says now`

export interface SourceEditsDeps {
  builds: Pick<Builds, 'personWrites' | 'standing'>
  /** The item of the project as it is listed now; null for one that has gone. */
  item(project: ProjectInfo, itemId: string): ItemInfo | null
  /** Whether the project's file has the toolkit switched on. */
  switchedOn(project: ProjectInfo, toolkit: string): boolean
  /** Whether the project's turn runs, or waits for the person. */
  turn(projectId: string): boolean
  /** What the job that runs on the item is called; null for none. */
  job(projectId: string, itemId: string): string | null
  /** Whether the project is no longer the open one, or is being left. */
  closing(projectId: string): boolean
  /** Where the kind's shared files are looked for in the project, as its builds look. */
  shared(project: ProjectInfo, kind: KindDef): SharedRead | undefined
  /** Keeps bytes in the project's history; `keepBytes` of `builds/history.ts` unless a test says otherwise. */
  keep?(project: ProjectInfo, bytes: Uint8Array): Promise<string>
}

/** The person's changes in toolkits' panels: the writes, one after another for an item, and the lines a prompt is told. */
export class SourceEdits {
  /** By project, then by `<item>/<path>`: what no prompt has been told, oldest first. */
  private readonly untold = new Map<string, Map<string, string>>()

  constructor(private readonly deps: SourceEditsDeps) {}

  /**
   * `writeSource` of a toolkit called `name`, for its own item, whose kind is `kind`: the person's yes is the press.
   * `pressed` says whether that press is still under way, the window still waiting for the answer: asked again just
   * before the write, since the item's turn, the read and the history may take longer than the window waits.
   */
  async write(project: ProjectInfo, item: ItemInfo, kind: KindDef, name: string, edit: unknown, pressed: () => boolean): Promise<{ sha256: string }> {
    const { path, bytes, was } = editOf(edit, item)
    const busy = this.busy(project, item, kind, name)
    if (busy !== null) throw new Error(busy)
    const done = await this.deps.builds.personWrites(
      item.id,
      async (records) => {
        // Asked again in the item's own turn, as everything after.
        const now = this.busy(project, item, kind, name)
        if (now !== null) throw new Error(now)
        const found = await sourceOf(item, kind, path, this.deps.shared(project, kind))
        if (found.sha256 !== was) throw new Error(changedWords(path))
        if (found.bytes.equals(bytes)) return { sha256: was, wrote: false }
        // What is written over can be given back.
        try {
          await (this.deps.keep ?? keepBytes)(project, found.bytes)
        } catch (e) {
          throw new Error(`${path} as it is now could not be kept in the history, so MOLDA could not give it back: nothing is written (${said(e)})`)
        }
        const late = this.busy(project, item, kind, name)
        if (late !== null) throw new Error(late)
        // The person was told the answer did not come: no write may follow it.
        if (!pressed()) throw new Error(`The press in ${name}'s panel has ended, and the window no longer waits for its answer: nothing is written`)
        // Held to `was` in the write itself, so that a save that lands at any moment before it is never written over.
        try {
          await writeItemFiles(project, item, { [path]: bytes }, [], { [path]: was })
        } catch (e) {
          if (e instanceof ChangedMeanwhile) throw new Error(changedWords(path))
          throw new Error(`Nothing was written: ${said(e)}`)
        }
        const sha256 = hashOf(bytes)
        // The build that reads them is the person's, whatever the watcher hears of the file after.
        records.personWrote(item.id, { ...found.read.sources, [path]: sha256 }, found.read.shared)
        // No build has started since the write, so the next record's number is known.
        const named = path.length > MOST_PATH_SAID ? `${path.slice(0, MOST_PATH_SAID - 1)}…` : path
        this.tell(project.id, `${item.id}/${path}`, `The person changed ${item.id}/${named} in ${name}'s panel; #${records.next(item.id)} builds it. Read it again before you change it.`)
        return { sha256, wrote: true }
      },
      (answer) => answer.wrote
    )
    return { sha256: done.sha256 }
  }

  /** The lines of a prompt about the person's changes in panels since the last one, which are then told; '' for none. */
  takeLines(projectId: string): string {
    const lines = this.untold.get(projectId)
    this.untold.delete(projectId)
    return lines ? [...lines.values()].join('\n') : ''
  }

  /** One line for a file: a newer change of it is told in its place, and only the newest `MOST_TOLD` are kept. */
  private tell(projectId: string, file: string, line: string): void {
    const lines = this.untold.get(projectId) ?? new Map<string, string>()
    lines.delete(file)
    lines.set(file, line)
    for (const old of [...lines.keys()].slice(0, Math.max(0, lines.size - MOST_TOLD))) lines.delete(old)
    this.untold.set(projectId, lines)
  }

  /**
   * Why nothing of the item is changed now: the project closing, the item gone, its toolkit switched off, the turn at
   * work, a job of the item, or a long build of it that runs, which a change would lose.
   */
  private busy(project: ProjectInfo, item: ItemInfo, kind: KindDef, name: string): string | null {
    if (this.deps.closing(project.id)) return `${project.name} is closing: nothing is written`
    const now = this.deps.item(project, item.id)
    if (now?.toolkit !== item.toolkit || now.kind !== item.kind) return `${item.id} is no longer in ${project.name}: nothing is written`
    if (!this.deps.switchedOn(project, item.toolkit)) return `${name} is switched off in this project: nothing is written`
    if (this.deps.turn(project.id)) return 'Claude is working, or waits for you in the chat: change it when its turn has ended'
    const job = this.deps.job(project.id, item.id)
    if (job !== null) return `${job} is running for ${item.id}: cancel it, or wait for it to end`
    if (kind.long && this.deps.builds.standing(item.id).status === 'building') {
      return `${item.id} is being built, and a change would lose that build: cancel it first, or wait for it to end`
    }
    return null
  }
}
