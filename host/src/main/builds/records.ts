// The records of one project's builds: `<project>/.molda/builds/<item>.jsonl`, a line for each, oldest first. An
// item's file is read once, when it is first asked about, and held: from then on this run is what writes it. A record
// is known as soon as it is added; the file is written after, whole, one write at a time.
//
// A line also names, under `folder`, the toolkit whose folder its build had (`outs.ts`), which is not part of the
// record: `kept`, whether that folder is there, is asked of the disk each time a record is read. And under `version`,
// the version of the item's toolkit that was loaded when its build began, which is no part of the record either, and
// under `where` where its engines ran (SDK 1.2): `native`, or `container:` and the first 12 hex of the image's digest.

import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BuildRecord } from '@molda/sdk'
import { alternatesProblem } from '../../shared/alternates'
import { said } from '../../shared/within'
import { ITEM_ID } from '../../shared/ref'
import { FOLDER, ownFolder, writeOwn } from '../own'
import { countsOf } from './answer'
import { isCardPath } from './card'
import { causeOf, changedOf } from './cause'
import { deleteOut, isHeld, NEWEST_FOLDERS_KEPT, outPath, standingOuts } from './outs'

/** The most records kept for an item. The newest `ok` one is kept beside them when it is older than all of those. */
export const MOST_RECORDS = 500
const BUILDS = 'builds'

/** A record as it is held and written. */
type Line = BuildRecord & { folder?: string; version?: string; where?: string }

/** The name of a toolkit, as a folder's: it comes from a file in the project, and is deleted by. */
const FOLDER_NAME = /^[a-z][a-z0-9-]{1,30}$/

/** A toolkit's version, as semver writes one. It comes from a file in the project, and the window shows it. */
const VERSION = /^[0-9A-Za-z.+-]{1,64}$/

/** Where a build's engines ran, as its line says it. */
const WHERE = /^(native|container:[0-9a-f]{12})$/

interface Held {
  /** Oldest first. */
  list: Line[]
  /** The records that have left the list since the last `prune`. */
  left: Line[]
  /** False when there is a file that could not be read: it is not written over. */
  writable: boolean
}

/** A line of an item's file as a record of it, or null for what is none. */
export function recordOf(line: string, item: string): Line | null {
  let r: Partial<Line> | null
  try {
    r = JSON.parse(line) as Partial<Line> | null
  } catch {
    return null
  }
  const whole =
    r?.item === item &&
    Number.isSafeInteger(r.number) &&
    r.number! >= 1 &&
    (r.status === 'ok' || r.status === 'failed') &&
    [r.startedAt, r.endedAt, r.verdict].every((text) => typeof text === 'string') &&
    Array.isArray(r.problems) &&
    typeof r.sources === 'object' &&
    r.sources !== null
  if (!whole) return null
  // A line written before SDK 0.4.0 has neither: its build had no folder of its own.
  const { folder, version, where, backTo, reads, cause, changed, changedMore, changedShared, alternates, shared, card, ...read } = r as Line
  // Held to the rules a build's answer is, whole: what the window is told of them is read from here.
  const others = alternates !== undefined && alternatesProblem(alternates) === null && alternates.length > 0 ? { alternates } : {}
  const named = typeof folder === 'string' && FOLDER_NAME.test(folder) ? { folder } : {}
  const by = typeof version === 'string' && VERSION.test(version) ? { version } : {}
  const ran = typeof where === 'string' && WHERE.test(where) ? { where } : {}
  const back = isNumber(backTo) ? { backTo } : {}
  return { ...read, kept: false, counts: read.counts ?? countsOf(read.problems), ...others, ...back,...readOf(reads), ...causeOf(cause), ...changedOf(changed, changedMore, changedShared), ...sharedOf(shared), ...(isCardPath(card) ? { card } : {}), ...named, ...by, ...ran }
}

/** The shared files a line says its build was made of, when it says them as paths with their hashes. */
function sharedOf(shared: unknown): { shared?: Record<string, string> } {
  if (typeof shared !== 'object' || shared === null || Array.isArray(shared)) return {}
  const all = Object.entries(shared)
  return all.length > 0 && all.every(([, hash]) => typeof hash === 'string') ? { shared: shared as Record<string, string> } : {}
}

const isNumber = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 1

/** The builds a line says its build read, when it says that of one or more and all are builds' numbers. */
function readOf(reads: unknown): { reads?: Record<string, number> } {
  if (typeof reads !== 'object' || reads === null || Array.isArray(reads)) return {}
  const all = Object.entries(reads)
  return all.length > 0 && all.every(([id, number]) => ITEM_ID.test(id) && isNumber(number)) ? { reads: reads as Record<string, number> } : {}
}

/** What is at a path, a link not followed; null for nothing. */
const standing = (path: string) => lstatSync(path, { throwIfNoEntry: false }) ?? null

/**
 * What the person last wrote of an item's sources, for the build after it: a build gone back to, and the sources that
 * were written back; or, with no `to`, the sources as a change made in a toolkit's panel left them (`sourceEdit.ts`).
 * A build that read exactly these is the person's.
 */
export interface WentBack {
  to?: number
  sources: Record<string, string>
  /** The shared files there were. Neither writes one, so the next build is the person's only if they still are these. */
  shared: Record<string, string>
}

export class BuildRecords {
  private readonly items = new Map<string, Held>()
  private readonly writes = new Map<string, Promise<void>>()
  /**
   * By item: what the person last wrote that the item's next build is the first after: a going back
   * (`BuildRecord.backTo`), or a change in a toolkit's panel. Held for this run only.
   */
  private readonly back = new Map<string, WentBack>()

  constructor(
    /** The project's folder. */
    private readonly dir: string,
    private readonly log: (line: string) => void = () => {}
  ) {}

  /** The item's last builds, newest first, at most `most`. Copies. */
  latest(item: string, most = 1): BuildRecord[] {
    return most >= 1 ? this.told(this.of(item).list.slice(-Math.floor(most)).reverse()) : []
  }

  newest(item: string): BuildRecord | undefined {
    return this.told(this.of(item).list.slice(-1))[0]
  }

  newestOk(item: string): BuildRecord | undefined {
    const found = this.of(item).list.findLast((record) => record.status === 'ok')
    return found && this.told([found])[0]
  }

  /** The number of the item's next build. */
  next(item: string): number {
    return this.of(item).list.reduce((most, record) => Math.max(most, record.number), 0) + 1
  }

  /** The item's sources are those of build `to` again, which are `sources`, by path and SHA-256. */
  wentBack(item: string, to: number, sources: Record<string, string>, shared: Record<string, string> = {}): void {
    this.back.set(item, { to, sources: { ...sources }, shared: { ...shared } })
  }

  /**
   * The person changed a source of the item in its toolkit's panel, which left its sources as `sources` and its shared
   * files as `shared`, by path and SHA-256. It takes the place of a going back not yet built, as it would of the files.
   */
  personWrote(item: string, sources: Record<string, string>, shared: Record<string, string> = {}): void {
    this.back.set(item, { sources: { ...sources }, shared: { ...shared } })
  }

  /**
   * For the build that is starting: what the person wrote that it is the first after; undefined for none. It is said
   * once, so a build that is cancelled takes it with it.
   */
  takeWentBack(item: string): WentBack | undefined {
    const back = this.back.get(item)
    this.back.delete(item)
    return back
  }

  /** The folder of a build of the item that is recorded, if it is still there. */
  out(item: string, number: number): string | null {
    const line = this.of(item).list.findLast((one) => one.number === number)
    return line?.folder && standingOuts(this.dir, line.folder, item).has(number) ? outPath(this.dir, line.folder, item, number) : null
  }

  /** The version of the toolkit that made a recorded build of the item; undefined where its line says none. */
  versionOf(item: string, number: number): string | undefined {
    return this.of(item).list.findLast((one) => one.number === number)?.version
  }

  /** Where the engines of a recorded build of the item ran; undefined where its line says nowhere. */
  whereOf(item: string, number: number): string | undefined {
    return this.of(item).list.findLast((one) => one.number === number)?.where
  }

  /**
   * Keeps a record. `folder` is the id of the toolkit in whose folder the build's own was made, for one that had one,
   * and `version` that toolkit's, as the build began, and `where` where its engines ran. Older folders stay until
   * `prune`, which is asked once the refs of the build before have been carried.
   */
  add(record: BuildRecord, folder?: string, version?: string, where?: string): void {
    const { item, number } = record
    const held = this.of(item)
    const line: Line = {
      ...structuredClone(record),
      kept: folder !== undefined,
      ...(folder === undefined ? {} : { folder }),
      ...(version === undefined ? {} : { version }),
      ...(where === undefined ? {} : { where })
    }
    const all: Line[] = [...held.list, line]
    const kept = all.slice(-MOST_RECORDS)
    const good = all.findLast((one) => one.status === 'ok')
    if (good && !kept.includes(good)) kept.unshift(good)
    held.list = kept
    // A record which leaves the list takes its folder with it, at the next prune.
    held.left.push(...all.filter((one) => !kept.includes(one)))
    if (!held.writable) return
    const text = kept.map((one) => `${JSON.stringify(one)}\n`).join('')
    this.queued(item, `the record of build ${number} of ${item} was not written`, async () => {
      // Asked before every write: the folder of the builds is MOLDA's own, as `.molda` is.
      await ownFolder(this.dir, BUILDS)
      await writeOwn(this.dir, `${BUILDS}/${item}.jsonl`, text)
    })
  }

  /** Deletes the folder of a build that leaves no record. It is gone from its name at once; `writing` waits for the rest. */
  discard(toolkit: string, item: string, number: number): void {
    // At once, and not behind the writes: the next build may be given this number.
    const gone = deleteOut(this.dir, toolkit, item, number).catch((e: unknown) =>
      this.log(`the folder of build ${number} of ${item} was not deleted: ${said(e)}`)
    )
    this.queued(item, '', () => gone)
  }

  /** The folders of the records past the newest few go, but the newest good one's and those held (`holdOut`). */
  prune(item: string): void {
    const held = this.of(item)
    const good = held.list.findLast((one) => one.status === 'ok')
    const standing = new Map<string, Set<number>>()
    const gone = held.left.splice(0)
    for (const line of [...gone, ...held.list.slice(0, -NEWEST_FOLDERS_KEPT)]) {
      const { folder, number } = line
      if (!folder || line === good) continue
      if (isHeld(outPath(this.dir, folder, item, number))) {
        // One that has left the list is looked at again at a later prune.
        if (gone.includes(line)) held.left.push(line)
        continue
      }
      let there = standing.get(folder)
      if (!there) standing.set(folder, (there = standingOuts(this.dir, folder, item)))
      if (there.has(number)) this.discard(folder, item, number)
    }
  }

  /** The records as they are told: copies, each saying whether its folder is there now. */
  private told(lines: Line[]): BuildRecord[] {
    // One look at the folders, however many records are asked for.
    const standing = new Map<string, Set<number>>()
    return lines.map(({ folder, version: _version, where: _where, ...record }) => {
      if (folder && !standing.has(folder)) standing.set(folder, standingOuts(this.dir, folder, record.item))
      return { ...structuredClone(record), kept: folder !== undefined && standing.get(folder)!.has(record.number) }
    })
  }

  /** Does `work` after what was queued of the item before it. It does not reject: `failed` begins what is logged. */
  private queued(item: string, failed: string, work: () => Promise<void>): void {
    const done: Promise<void> = (this.writes.get(item) ?? Promise.resolve())
      .then(work)
      .catch((e: unknown) => this.log(`${failed}: ${said(e)}`))
      .finally(() => {
        if (this.writes.get(item) === done) this.writes.delete(item)
      })
    this.writes.set(item, done)
  }

  /** What is still being written, or null. It does not reject. */
  writing(): Promise<void> | null {
    return this.writes.size === 0 ? null : Promise.all(this.writes.values()).then(() => {})
  }

  private of(item: string): Held {
    // The id is a file's name.
    if (!ITEM_ID.test(item)) throw new Error(`${JSON.stringify(item)} is not an item id`)
    let held = this.items.get(item)
    if (!held) this.items.set(item, (held = this.read(item)))
    return held
  }

  /** Read at once, since a toolkit asks for the records and is answered, not promised them. */
  private read(item: string): Held {
    const none = { list: [], left: [], writable: true }
    const folder = join(this.dir, FOLDER, BUILDS)
    try {
      // Never through a link in the place of a folder (a cloned project may hold one). A write says why it is refused.
      if (![join(this.dir, FOLDER), folder].every((path) => standing(path)?.isDirectory())) return none
      const path = join(folder, `${item}.jsonl`)
      const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      try {
        if (!fstatSync(file).isFile()) throw new Error(`${path} is not a file`)
        const lines = readFileSync(file, 'utf8').split('\n')
        const list = lines.map((line) => recordOf(line, item)).filter((record) => record !== null)
        return { list, left: [], writable: true }
      } finally {
        closeSync(file)
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return none
      this.log(`the builds of ${item} cannot be read, so none are written: ${said(e)}`)
      return { list: [], left: [], writable: false }
    }
  }
}
