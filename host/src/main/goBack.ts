// Go back: an item's source files written back from the history as an earlier build had them, after the person's yes.
// Nothing is rewound: what follows is a new build with a new number, whose record says where it went back to, and every
// record, the history and the build folders stay. It never destroys bytes it cannot give back: each file it would write
// over or remove has to be in the history as it is now, or the whole is refused. No tool of the agent's goes back.

import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { BuildRecord, ItemInfo, KindDef } from '@molda/sdk'
import type { GoBackDone, GoBackShown } from '../shared/bridge/goBack'
import type { ProjectInfo } from '../shared/project'
import { said, within } from '../shared/within'
import type { Builds } from './builds'
import { readSource } from './builds/history'
import { type BuildRecords, MOST_RECORDS } from './builds/records'
import { MAX_SOURCE_BYTES, readSources, type SharedRead, sharedRead, sourceMatcher, type Sources, TOO_LARGE_TO_KEEP } from './builds/sources'
import type { Items } from './items'
import { isItemPath, writeItemFiles } from './own'

/** How long a kind's `wentBack` is given. */
export const WENT_BACK_TIMEOUT_MS = 10_000
/** The most times of going back that one prompt tells of, the newest. */
export const MOST_TOLD = 5

const MiB = 1024 * 1024

export interface GoBackPlan {
  item: string
  to: number
  /** Paths inside the item: written back, with their bytes in the history. */
  write: string[]
  /** Sources the folder has now that the build had not: removed. Each one's bytes are in the history, or the plan is refused. */
  remove: string[]
  /** Why it cannot be done, in words; then nothing is done. */
  refusal: string | null
  /** What the folder's sources were when the plan was made, by path and SHA-256: the yes is for this. */
  seen: Record<string, string>
  /**
   * The shared files (`KindDef.shared`), by path from the project's folder, that are not as the build had them: they
   * stay as they are, since writing one would change the project's other items under the person's hand.
   */
  shared: string[]
}

/** Whether `path`, a source of the item's or with `shared` a shared file, was left out of the history for its size. */
const tooLarge = (skipped: Sources['skipped'], path: string, shared: boolean): boolean =>
  skipped.some((one) => one.path === path && (one.shared ?? false) === shared && one.why === TOO_LARGE_TO_KEEP)

/** Why a file of a build's record cannot be had from the history, as it is said of it. */
export function notKeptWords(record: Pick<BuildRecord, 'number' | 'skipped'>, path: string, shared = false): string {
  const large = tooLarge(record.skipped ?? [], path, shared)
  return `#${record.number}'s ${path} was not kept: ${large ? `it is over ${MAX_SOURCE_BYTES / MiB} MiB` : 'the history does not have it'}`
}

/** What a path inside the item leads to, no link followed on the way. `none` is also for a folder on the way that is not there. */
export async function standingAt(dir: string, path: string): Promise<'file' | 'none' | 'link' | 'other'> {
  const names = path.split('/')
  let at = dir
  for (const [i, name] of names.entries()) {
    at = join(at, name)
    const standing = await lstat(at).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null
      throw e
    })
    if (!standing) return 'none'
    if (standing.isSymbolicLink()) return 'link'
    if (i === names.length - 1) return standing.isFile() ? 'file' : 'other'
    if (!standing.isDirectory()) return 'other'
  }
  return 'none'
}

const throughLink = (path: string): string => `${path} is a link, or is behind one: MOLDA writes nothing through a link`

/** The paths, by name, whose file is not as it was: added, gone or another. */
function differing(before: Record<string, string>, now: Record<string, string>): string[] {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort()
  return paths.filter((path) => !Object.hasOwn(before, path) || !Object.hasOwn(now, path) || before[path] !== now[path])
}

/** The first of them. Null when all are as they were. */
const changedPath = (before: Record<string, string>, now: Record<string, string>): string | null => differing(before, now)[0] ?? null

const changedWords = (what: string): string => `${what} changed since you looked: look again`

/** What going back to the build of `record` would do to the item's folder as it is now, or why it cannot be done. */
export async function planGoBack(project: ProjectInfo, item: ItemInfo, kind: KindDef, record: BuildRecord, shared?: SharedRead): Promise<GoBackPlan> {
  const { number: to } = record
  const refuse = (refusal: string, seen: Record<string, string> = {}): GoBackPlan => ({ item: item.id, to, write: [], remove: [], refusal, seen, shared: [] })
  if (record.status !== 'ok') return refuse(`#${to} failed, so it has no sources to go back to`)
  if (!kind.sources) return refuse(`${item.id} is not built, so it has no sources to go back to`)
  const now = await readSources(item.dir, kind.sources, undefined, shared)
  if (!now) return refuse(`${item.id}'s folder is not there`)
  // Only said: Go back writes no shared file.
  const left = shared ? differing(record.shared ?? {}, now.shared) : []
  const seen = now.sources
  const matches = sourceMatcher(kind.sources)

  /** Why the file that stands at `path` could not be given back once gone; null when the history has it. */
  const lost = async (path: string, as: string, then: string): Promise<string | null> => {
    if (Object.hasOwn(seen, path) && (await readSource(project, seen[path]))) return null
    const large = tooLarge(now.skipped, path, false)
    const why = large ? `is over ${MAX_SOURCE_BYTES / MiB} MiB, so the history does not keep it and` : 'was never in a build, so'
    return `${path}${as} ${why} MOLDA could not give it back: ${then} it out of ${item.id} first`
  }

  const write: string[] = []
  for (const path of Object.keys(record.sources).sort()) {
    const hash = record.sources[path]
    if (Object.hasOwn(seen, path) && seen[path] === hash) continue
    // The record is a line of a file in the project: what it names is held to what a source of the item can be.
    if (!isItemPath(path) || !matches(path)) return refuse(`#${to} lists ${path}, which is no source of ${item.id}: nothing is written`, seen)
    const standing = await standingAt(item.dir, path)
    if (standing === 'link') return refuse(throughLink(path), seen)
    if (standing === 'other') return refuse(`${path} is not a file: move it out of ${item.id} first`, seen)
    if (!(await readSource(project, hash))) return refuse(notKeptWords(record, path), seen)
    if (standing === 'file') {
      // One that stands there and was not read as a source (too large to be one, or unreadable) is not written over.
      const why = Object.hasOwn(seen, path) ? await lost(path, ' as it is now', 'copy') : `${path} is in the way, and is not among ${item.id}'s sources: move it out of ${item.id} first`
      if (why !== null) return refuse(why, seen)
    }
    write.push(path)
  }

  const remove: string[] = []
  for (const path of Object.keys(seen).sort()) {
    if (Object.hasOwn(record.sources, path)) continue
    if ((await standingAt(item.dir, path)) === 'link') return refuse(throughLink(path), seen)
    const why = await lost(path, '', 'move')
    if (why !== null) return refuse(why, seen)
    remove.push(path)
  }
  return { item: item.id, to, write, remove, refusal: null, seen, shared: left }
}

export interface GoBackRun {
  /** Why nothing may be done now, in words; null when it may. Asked before anything, and again just before the write. */
  busy(): string | null
  records: BuildRecords
  log?(line: string): void
}

/**
 * Does what a plan says, which the person has said yes to: the files are written and removed, all of them or none, the
 * item's next record is to say where it went back to, and the kind's `wentBack` is waited for. The build that follows is
 * the caller's to ask for, and nothing is to build in the folder until this has answered (`Builds.personWrites`). A refusal
 * means that nothing was done.
 */
export async function goBack(project: ProjectInfo, item: ItemInfo, kind: KindDef, plan: GoBackPlan, deps: GoBackRun): Promise<{ done: true } | { refusal: string }> {
  const refusal = plan.refusal ?? deps.busy()
  if (refusal !== null) return { refusal }
  const record = deps.records.latest(item.id, MOST_RECORDS + 1).find((one) => one.number === plan.to)
  if (!record) return { refusal: `#${plan.to} is not in ${item.id}'s records` }

  // The plan anew: the yes was for the folder as it was seen, and for what was shown.
  const fresh = await planGoBack(project, item, kind, record)
  if (fresh.refusal !== null && Object.keys(fresh.seen).length === 0) return { refusal: fresh.refusal }
  const moved = changedPath(plan.seen, fresh.seen)
  if (moved !== null) return { refusal: changedWords(moved) }
  if (fresh.refusal !== null) return { refusal: fresh.refusal }
  if (fresh.write.join('\0') !== plan.write.join('\0') || fresh.remove.join('\0') !== plan.remove.join('\0')) return { refusal: changedWords(item.id) }

  const files: Record<string, Uint8Array> = {}
  for (const path of fresh.write) {
    const bytes = await readSource(project, record.sources[path])
    if (!bytes) return { refusal: notKeptWords(record, path) }
    files[path] = bytes
  }
  // Looked at once more, as near the write as can be.
  const last = await readSources(item.dir, kind.sources!)
  const since = last ? changedPath(plan.seen, last.sources) : item.id
  if (since !== null) return { refusal: changedWords(since) }
  const now = deps.busy()
  if (now !== null) return { refusal: now }

  try {
    await writeItemFiles(project, item, files, fresh.remove)
  } catch (e) {
    return { refusal: `Nothing was written: ${said(e)}` }
  }
  deps.records.wentBack(item.id, plan.to, record.sources, record.shared)
  await restore(project, item, kind, record, deps)
  return { done: true }
}

/** The kind restores what it keeps of the item beside its sources. It does not reject: one that fails is logged, and nothing is undone. */
async function restore(project: ProjectInfo, item: ItemInfo, kind: KindDef, to: BuildRecord, deps: GoBackRun): Promise<void> {
  if (!kind.wentBack) return
  const controller = new AbortController()
  const failed = (why: string): void => deps.log?.(`${item.toolkit} ${why} as ${item.id} went back to #${to.number}`)
  try {
    const done = await within(Promise.resolve(kind.wentBack({ ...item }, { project: { ...project }, to: structuredClone(to), signal: controller.signal })), WENT_BACK_TIMEOUT_MS)
    if (!done) {
      controller.abort()
      failed(`did not answer in ${WENT_BACK_TIMEOUT_MS / 1000} s`)
    }
  } catch (e) {
    failed(`failed (${said(e)})`)
  }
}

export interface GoBackDeskDeps {
  /** The item and its kind, or why there is none to ask. */
  items: Pick<Items, 'all' | 'find'>
  builds: Pick<Builds, 'latest' | 'underWay' | 'personWrites'>
  /** Whether the turn of the project's session runs, or waits for the person. */
  turn(projectId: string): boolean
  /** What the job that runs on the item is called; null for none. */
  job(projectId: string, itemId: string): string | null
  log?(line: string): void
}

const sentence = (words: string): string => `${words[0].toUpperCase()}${words.slice(1).replace(/\.$/, '')}.`

const files = (count: number): string => `${count} ${count === 1 ? 'file' : 'files'}`

/**
 * Go back as the window asks of it, the person's alone: the plan it is shown, which main keeps, the yes to that plan,
 * and the line the next prompt carries.
 */
export class GoBackDesk {
  /** By `<project id> <item>`: the plan last shown, which a yes is to. */
  private readonly shown = new Map<string, GoBackPlan>()
  /** By project: what no prompt has been told, oldest first. */
  private readonly untold = new Map<string, string[]>()

  constructor(private readonly deps: GoBackDeskDeps) {}

  async plan(project: ProjectInfo, itemId: string, number: number): Promise<GoBackShown> {
    const key = `${project.id} ${itemId}`
    this.shown.delete(key)
    const nothing = (refusal: string): GoBackShown => ({ item: itemId, to: number, write: [], remove: [], shared: [], refusal })
    const busy = this.busy(project, itemId)
    if (busy !== null) return nothing(busy)
    const found = await this.deps.items.find(project, itemId)
    if ('problem' in found) return nothing(sentence(found.problem))
    const record = this.deps.builds.latest(itemId, MOST_RECORDS + 1).find((one) => one.number === number)
    if (!record) return nothing(`#${number} is not in ${itemId}'s records`)
    const plan = await planGoBack(project, found.item, found.kind, record, sharedRead(project.dir, found.kind, this.deps.items.all(project)))
    if (plan.refusal === null) this.shown.set(key, plan)
    const { seen: _, ...shown } = plan
    return shown
  }

  async go(project: ProjectInfo, itemId: string, number: number): Promise<GoBackDone> {
    const refused = (refusal: string): GoBackDone => ({ ok: false, refusal })
    const busy = this.busy(project, itemId)
    if (busy !== null) return refused(busy)
    const key = `${project.id} ${itemId}`
    const plan = this.shown.get(key)
    if (!plan || plan.to !== number) return refused(changedWords(itemId))
    // One yes to one plan.
    this.shown.delete(key)
    const found = await this.deps.items.find(project, itemId)
    if ('problem' in found) return refused(sentence(found.problem))
    const { item, kind } = found
    try {
      const answer = await this.deps.builds.personWrites(
        itemId,
        async (records) => {
          const done = await goBack(project, item, kind, plan, { busy: () => this.busy(project, itemId), records, ...(this.deps.log ? { log: this.deps.log } : {}) })
          // No build has started since the write, so the next record's number is known.
          // The shared files stay as they are, which the line says, as the next build may not say it went back.
          const left = plan.shared.length === 0 ? '' : `; ${files(plan.shared.length).replace('file', 'shared file')} left as ${plan.shared.length === 1 ? 'it is' : 'they are'}`
          if ('done' in done) this.tell(project.id, `The person went back: ${itemId} to #${number} (${files(plan.write.length)} written, ${plan.remove.length} removed${left}); this is #${records.next(itemId)}.`)
          return done
        },
        (done) => 'done' in done
      )
      return 'done' in answer ? { ok: true } : refused(answer.refusal)
    } catch (e) {
      return refused(said(e))
    }
  }

  /** The lines of a prompt about the times the person went back since the last one, which are then told; '' for none. */
  takeLines(projectId: string): string {
    const lines = this.untold.get(projectId)
    this.untold.delete(projectId)
    return lines?.join('\n') ?? ''
  }

  private tell(projectId: string, line: string): void {
    this.untold.set(projectId, [...(this.untold.get(projectId) ?? []), line].slice(-MOST_TOLD))
  }

  /** Why nothing of the item goes back now: the turn at work, a job of the item, or a build of it. */
  private busy(project: ProjectInfo, itemId: string): string | null {
    if (this.deps.turn(project.id)) return 'Claude is working, or waits for you in the chat: go back when its turn has ended'
    const job = this.deps.job(project.id, itemId)
    if (job !== null) return `${job} is running for ${itemId}: cancel it, or wait for it to end`
    return this.deps.builds.underWay(project.id).some((one) => one.item === itemId) ? `${itemId} is being built: go back when its build has ended` : null
  }
}
