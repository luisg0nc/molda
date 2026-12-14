// The builds of the open project: which items are built, watched and looked at when it opens, and what a kind is told
// when one of its items goes. Each item's own queue is `queue.ts`, what is kept of a build `records.ts`, and the watcher
// `watch.ts`.

import { join, relative, sep } from 'node:path'
import type { Alternate, BuildCause,BuildRecord, BuildState as ItemStanding, CheckBuild, Frame, ItemInfo, KindDef, SceneContent } from '@molda/sdk'
import { alternateNames } from '../../shared/alternates'
import type { AwayBuild, BlockedItem, BuildState } from '../../shared/builds'
import type { ProjectInfo } from '../../shared/project'
import { ITEM_ID } from '../../shared/ref'
import { said, within } from '../../shared/within'
import type { Items } from '../items'
import { FOLDER } from '../own'
import { sceneProblem } from '../sceneContent'
import { type BuildMark, unmarked } from '../toolkits/asker'
import { oneLine } from './answer'
import { causeWith, filesCause, noteOf } from './cause'
import { keepSources } from './history'
import { BuildProgress } from './progress'
import { type Gate, ItemQueue, READS_CODE, readNumbers, recorded, Turns, type UnderWay } from './queue'
import { type LostBuild, lostBuilds } from './lost'
import { ReadsGraph } from './reads'
import { BuildRecords, MOST_RECORDS } from './records'
import { readSources, sameSources, type SharedRead, sharedRead } from './sources'
import { type SourceWatch, watchSources } from './watch'

export { BUILD_TIMEOUT_MS, SETTLE_MS, TURN_HOLD_MS, type UnderWay } from './queue'

/** How long a kind's `forget` is given. */
export const FORGET_TIMEOUT_MS = 5000

export interface BuildsDeps {
  items: Pick<Items, 'all' | 'builders' | 'withKinds' | 'whyGone' | 'standingOf' | 'onChange'>
  toolkitName(id: string): string
  /** The version of the toolkit that is loaded under this id, for each record's line; undefined for none. */
  toolkitVersion?(id: string): string | undefined
  /** Where the toolkit's engines run now, for each record's line: `native`, or `container:` and 12 hex of the image's digest. */
  toolkitWhere?(id: string): string | undefined
  log?(line: string): void
  /** What reads an item's sources to see whether it needs a build, storing nothing. */
  sources?: typeof readSources
  /** What reads them for a build, and keeps them. */
  keep?: typeof keepSources
  sceneProblem?: typeof sceneProblem
  watch?: typeof watchSources
  /** What an item is placed with (`placedWith`) may be another than it was. */
  placedWithChanged?(): void
  /** The items an item reads (`reads`) may be others than they were. */
  readsChanged?(): void
  /** Carries the refs the app holds of an item to its new good build, `to` (`carry.ts`). */
  carry?(project: ProjectInfo, itemId: string, to: number): Promise<void>
  /** The id of the prompt the project's turn answers now, for a build's cause; undefined with no turn. */
  turnNow?(projectId: string): string | undefined
  /** Whether a write or an edit of Claude's named this file for the save just heard (`Sessions.namedBy`). */
  namedBy?(projectId: string, path: string): { turn?: { prompt: string } } | undefined
  /**
   * The kind registered now for a kind of a loaded toolkit; undefined for none, as of a toolkit that is not loaded. What
   * a build that goes on in a project that was left is held to: the list of its items is not read once it is closed.
   */
  kindOf?(toolkit: string, kind: string): KindDef | undefined
  /** Where an item of the open project stands (`Items.frame`), as it is kept for a build that goes on once it is left. */
  frameOf?(project: ProjectInfo, itemId: string): Frame | null
  /**
   * Whether the project is still the open one, and not being left. From the moment a close begins until `leave`, the
   * items can no longer be listed: a change heard then changes nothing of what was followed. Taken as yes where absent.
   */
  isOpen?(project: ProjectInfo): boolean
}

type WithKind = ReturnType<Items['withKinds']>[number]

const sameReads = (a: Record<string, number>, b: Record<string, number>): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, number]) => b[id] === number)

/** Whether the host made the record, for a fault in what the item reads: a build of the kind's has a folder. */
const isHostFault = ({ kept, problems }: BuildRecord): boolean => !kept && problems[0]?.code === READS_CODE
const isRecordOf = (record: BuildRecord | undefined, fault: string): boolean =>
  record !== undefined && isHostFault(record) && record.verdict === oneLine(fault)

type Why = Parameters<NonNullable<KindDef['forget']>>[1]

/** What is held of the project that is open. */
interface Running {
  project: ProjectInfo
  records: BuildRecords
  queues: Map<string, ItemQueue>
  /** The items that have a kind to ask, as they were last listed, by id: what a kind is told of when one goes. */
  had: Map<string, WithKind>
  watch: SourceWatch
  /** By item: what is to be done after its records before its older folders may go. */
  tidying: Map<string, Promise<void>>
  /** What each item that builds reads of the others. */
  reads: ReadsGraph
  /** The folders of the project's items, as they were last listed: where its shared files are not, once it is closed. */
  dirs: string[]
  /** The project's items, as they were last listed: what a build that goes on once it is left reads of them. */
  items: ItemInfo[]
  /** Where each of those stood, as last read while it was open, for such a build. */
  frames?: Map<string, Frame | null>
  /** Set while the project has been left and long builds of it go on, or have ended since (`leave`). */
  away?: Away
}

/** What is held of a project that was left while long builds of it ran. */
interface Away {
  /** Each leave's own: a build that ends after the project was opened again, or left again, is told of once. */
  token: object
  /** By item: each build that goes on, or has ended since. */
  builds: Map<string, AwayBuild>
  /** The items whose build the person cancelled, or stopped with the engines of its toolkit: no mark is kept. */
  cancelled: Set<string>
  /** Why the host stopped a build, where its queue cannot say. */
  stoppedWhy: Map<string, string>
}

/** What a build that goes on in a project that was left reads of it (`Builds.awayView`). */
export interface AwayView extends Pick<Builds, 'latest' | 'standing' | 'current' | 'out'> {
  project: ProjectInfo
  items: ItemInfo[]
  frame(itemId: string): Frame | null
}

export class Builds {
  private running: Running | null = null
  /** The records of the projects left, which may still be being written: each is let go at the next `stop` after it is. */
  private readonly left = new Set<BuildRecords>()
  /**
   * By project id: the projects left while long builds of them ran, which go on (`leave`). Each is held until it is
   * opened again, so that its records have one writer in a run, or until a quit.
   */
  private readonly away = new Map<string, Running>()
  private readonly awayListeners = new Set<() => void>()
  private readonly awayEndedListeners = new Set<(build: AwayBuild) => void>()
  private readonly awayOverListeners = new Set<(dir: string) => void>()
  /** By project id, then item: the builds that went on and have ended since, until the project is opened again. */
  private readonly endedAway = new Map<string, Map<string, AwayBuild>>()
  /**
   * By project id: the records written while the project was away, whose item's older folders are not pruned until it is
   * opened again and its refs have been carried (`tidy`).
   */
  private readonly owed = new Map<string, BuildRecord[]>()
  private readonly turns = new Turns()
  private readonly progress = new BuildProgress((projectId, item) => {
    if (this.running?.project.id === projectId) this.running.queues.get(item)?.retell()
    else if (this.away.get(projectId)?.away?.builds.has(item)) this.tellAway()
  })
  private readonly claims = new Map<string, object>()
  private readonly cancelListeners = new Set<(projectId: string, item: string, number: number) => void>()
  private readonly listeners = new Set<(state: BuildState) => void>()
  private readonly recordListeners = new Set<(projectId: string, record: BuildRecord) => void>()

  constructor(private readonly deps: BuildsDeps) {
    // An item made or deleted, a toolkit switched, loaded or unloaded.
    deps.items.onChange(() => {
      void this.follow()
      this.checkAway()
    })
  }

  /**
   * Watches the project's items and builds those that need it: whose last build is not of their sources as they are,
   * whose newest good build's folder is gone, or whose last good scene cannot be drawn. It resolves once each has been looked at, not once it is built.
   */
  start(project: ProjectInfo): Promise<void> {
    if (this.running?.project.id === project.id) return Promise.resolve()
    void this.leave()
    // Opened: what ended while it was away has been seen, and what its records owe is paid once it is followed.
    const seen = this.endedAway.delete(project.id)
    const owed = this.owed.get(project.id) ?? []
    this.owed.delete(project.id)
    // Left while a long build of it ran: what was held of it is the project's again, the build that goes on with it.
    const back = this.away.get(project.id)
    if (back) {
      this.away.delete(project.id)
      back.away = undefined
      Object.assign(back.project, project)
      back.watch = this.watchOf(back.project)
      for (const queue of back.queues.values()) queue.comeBack()
      this.running = back
      this.tellAway()
      return this.follow().then(() => this.payOwed(back, owed))
    }
    if (seen) this.tellAway()
    const records = new BuildRecords(project.dir, (line) => this.log(line))
    const reads: ReadsGraph = new ReadsGraph({
      standing: (_projectId, itemId) => this.deps.items.standingOf({ ...project }, itemId),
      good: (_projectId, itemId) => Boolean(records.newestOk(itemId)?.kept),
      toolkitName: (toolkit) => this.deps.toolkitName(toolkit),
      // Not of a project that has been left.
      placedChanged: () => {
        if (this.running?.reads === reads) this.deps.placedWithChanged?.()
      },
      readsChanged: () => {
        if (this.running?.reads === reads) this.deps.readsChanged?.()
      }
    })
    this.running = {
      project: { ...project },
      records,
      reads,
      queues: new Map(),
      had: new Map(),
      tidying: new Map(),
      dirs: [],
      items: [],
      watch: this.watchOf(project)
    }
    const running = this.running
    return this.follow().then(() => this.payOwed(running, owed))
  }

  /** Of a project opened again: each item that landed a record while it was away is tidied as after a record now. */
  private payOwed(running: Running, owed: BuildRecord[]): void {
    if (this.running !== running) return
    for (const record of owed) this.tidy(running, record)
  }

  private watchOf(project: ProjectInfo): SourceWatch {
    return (this.deps.watch ?? watchSources)(project.dir, (item, path) => this.queueFor(item)?.change(this.filesCause(project.id, [path])), (line) => this.log(line))
  }

  /**
   * The project is left, by a close or the open of another. A long build that runs goes on to its end, and its record is
   * written as any other's; nothing else of the project starts, and what else runs is aborted, as `stop` does. Resolves
   * once the records are written, but for those of the builds that go on.
   */
  async leave(): Promise<void> {
    const leaving = this.running
    if (!leaving) {
      await this.writing()
      return
    }
    // First: nothing of it is told to the window from here on.
    this.running = null
    const kept = [...leaving.queues].filter(([, queue]) => queue.goAway())
    if (kept.length === 0) return this.stopOpen(leaving)
    const goesOn = new Set(kept.map(([id]) => id))
    for (const [id, had] of leaving.had) if (!goesOn.has(id)) this.letGo(leaving, had, 'closed')
    for (const [id] of leaving.queues) if (!goesOn.has(id)) leaving.reads.forget(leaving.project.id, id)
    const token = {}
    const builds = leaving.away?.builds ?? new Map<string, AwayBuild>()
    leaving.away = { token, builds, cancelled: new Set(), stoppedWhy: new Map() }
    const { project } = leaving
    for (const [id, queue] of kept) {
      const { number, startedAt } = queue.underWay()!
      builds.set(id, { projectId: project.id, dir: project.dir, project: project.name, item: id, number, startedAt: startedAt! })
      void queue.ended().then(() => this.awayEnded(leaving, token, id))
    }
    this.away.set(project.id, leaving)
    this.tellAway()
    await Promise.all([this.writing(), leaving.watch.close().catch((e: unknown) => this.log(said(e)))])
  }

  /**
   * Aborts what runs, which leaves no record, and starts nothing further: of the open project, and the builds that go on
   * in those that were left, as at a quit. Resolves once the records are written: each kind is told its items are let go
   * once their builds have ended, which this does not wait for.
   */
  async stop(): Promise<void> {
    for (const [id, gone] of this.away) {
      this.away.delete(id)
      const builds = gone.away?.builds
      gone.away = undefined
      for (const [item, build] of builds ?? []) {
        const had = gone.had.get(item)
        if (!build.ended && had) this.letGo(gone, had, 'closed')
      }
      for (const queue of gone.queues.values()) queue.drop()
      this.left.add(gone.records)
      this.tellAway()
    }
    return this.stopOpen(this.running)
  }

  /** Of `stop`, what is done to the project that was open. */
  private async stopOpen(leaving: Running | null): Promise<void> {
    if (this.running === leaving) this.running = null
    if (leaving) {
      for (const had of leaving.had.values()) this.letGo(leaving, had, 'closed')
      for (const [id, queue] of leaving.queues) {
        queue.drop()
        leaving.reads.forget(leaving.project.id, id)
      }
      for (const records of this.left) if (records.writing() === null) this.left.delete(records)
      this.left.add(leaving.records)
    }
    await Promise.all([this.writing(), leaving?.watch.close().catch((e: unknown) => this.log(said(e)))])
  }

  /**
   * Builds an item whose kind builds, and nothing for any other. A `request` cancels what runs and builds once the
   * changes have settled; `open` builds at once, unless a build runs or is on its way. `asked` says of a request who
   * made it, with the turn and the note they came with; one that says nobody is a toolkit's.
   */
  request(itemId: string, why: 'request' | 'open', asked?: BuildCause): void {
    const running = this.running
    const queue = running?.queues.get(itemId)
    if (!running || !queue) return
    if (why === 'open') return queue.open('open')
    const { by = 'toolkit', turn, note } = asked ?? {}
    queue.change(causeWith(by, turn?.prompt ?? this.deps.turnNow?.(running.project.id), noteOf(note)))
  }

  private cause(projectId: string, by: BuildCause['by']): BuildCause {
    return causeWith(by, this.deps.turnNow?.(projectId))
  }

  private filesCause(projectId: string, paths: string[]): BuildCause {
    return filesCause(paths, this.deps.turnNow?.(projectId), (path) => this.deps.namedBy?.(projectId, path))
  }

  /**
   * The person's Cancel of the item's long build: no record, and its number is the next one's. The item is not built
   * again until a source changes, an item it reads lands a good build, or `request`. Throws, in words, when no build of
   * it runs or the one that does is not long.
   */
  cancel(projectId: string, itemId: string): void {
    const away = this.goingOn(projectId, itemId)
    const queue = this.running?.project.id === projectId ? this.queueFor(itemId) : away?.queues.get(itemId)
    if (!queue) throw new Error(`No build of ${itemId} is running.`)
    const number = queue.cancel()
    away?.away?.cancelled.add(itemId)
    for (const listener of this.cancelListeners) {
      try {
        listener(projectId, itemId, number)
      } catch (e) {
        console.error(e)
      }
    }
  }

  /**
   * Stops every build of the toolkit's items in the project that runs or is on its way, of any kind, with no record,
   * and none builds again until a change, a new build of what it reads or a request: the person's yes to a change of
   * where the toolkit's engines run. Nothing for a project that is not the one that builds.
   */
  stopToolkit(projectId: string, toolkit: string): void {
    // Wherever it goes on: its engines are about to end.
    for (const gone of this.away.values()) {
      for (const [id] of gone.away?.builds ?? []) {
        if (gone.had.get(id)?.item.toolkit !== toolkit || !this.goingOn(gone.project.id, id)) continue
        gone.away!.cancelled.add(id)
        gone.queues.get(id)!.stop()
      }
    }
    const running = this.running
    if (running?.project.id !== projectId) return
    for (const { item } of this.builders(running.project)) {
      if (item.toolkit === toolkit) running.queues.get(item.id)?.stop()
    }
  }

  /** Told of each build the person cancels. */
  onCancel(fn: (projectId: string, item: string, number: number) => void): () => void {
    this.cancelListeners.add(fn)
    return () => void this.cancelListeners.delete(fn)
  }

  state(itemId: string): BuildState {
    const none: BuildState = { item: itemId, status: 'idle', number: null, stale: false }
    if (!this.running || !ITEM_ID.test(itemId)) return none
    return this.running.queues.get(itemId)?.state() ?? recorded(this.running.records, itemId)
  }

  /** How each item of the open project that builds stands; none for a project that is not it. */
  states(projectId: string): BuildState[] {
    return this.queuesOf(projectId).flatMap(([, queue]) => (queue.following ? [this.forWindow(queue.state())] : []))
  }

  /**
   * What the item's newest ok record says to draw, which a kind that builds is drawn by, or with a number what that
   * build's record says; null when that is nothing, or the build's folder is gone.
   */
  scene(projectId: string, itemId: string, number?: number): SceneContent | null {
    return this.drawn(projectId, itemId, number)?.scene ?? null
  }

  /** The same, with the number of the build it is of. */
  drawn(projectId: string, itemId: string, number?: number): { number: number; scene: SceneContent; alternates?: Alternate[] } | null {
    if (this.running?.project.id !== projectId || !ITEM_ID.test(itemId)) return null
    const record =
      number === undefined
        ? this.running.records.newestOk(itemId)
        : this.latest(itemId, MOST_RECORDS + 1).find((one) => one.number === number)
    if (!record?.kept || !record.scene) return null
    return { number: record.number, scene: record.scene, ...(record.alternates ? { alternates: record.alternates } : {}) }
  }

  /** The folder of a build of the item, if it is recorded and the folder is still there. */
  out(itemId: string, number: number): string | null {
    return ITEM_ID.test(itemId) ? (this.running?.records.out(itemId, number) ?? null) : null
  }

  /**
   * How the item stands as a toolkit is told it (`host.builds.state`): the build that runs, or the one on its way, and
   * otherwise its last record.
   */
  standing(itemId: string): ItemStanding {
    const coming = this.queueFor(itemId)?.underWay()
    if (coming) {
      // With a build on its way, whatever is drawn is of an older one.
      const stale = Boolean(this.scene(this.running!.project.id, itemId))
      const waits = coming.waitsFor ? { waitsFor: coming.waitsFor } : {}
      const progress = coming.progress ? { progress: coming.progress } : {}
      const behind = this.behindOf(itemId)
      return { item: itemId, status: coming.startedAt === null ? 'pending' : 'building', number: coming.number, stale, ...waits, ...progress, ...behind, ...this.failedOf(itemId) }
    }
    const { stale, blocked } = this.state(itemId)
    const why = { ...(blocked === undefined ? {} : { blocked }), ...this.behindOf(itemId), ...this.failedOf(itemId) }
    const last = ITEM_ID.test(itemId) ? this.latest(itemId)[0] : undefined
    if (!last) return { item: itemId, status: 'idle', number: null, stale: false, ...why }
    return { item: itemId, status: last.status, number: last.number, stale, counts: last.counts, ...why }
  }

  /** `{ failed }` of the item, as its state says it; nothing where its newest record is good or it has none. */
  private failedOf(itemId: string): { failed?: NonNullable<ItemStanding['failed']> } {
    const last = ITEM_ID.test(itemId) ? this.latest(itemId)[0] : undefined
    return last?.status === 'failed' ? { failed: { number: last.number, verdict: last.verdict } } : {}
  }

  /** `{ behind }` of the item, as its state says it; nothing where none is behind. */
  private behindOf(itemId: string): { behind?: string[] } {
    const behind = this.queueFor(itemId)?.state().behind
    return behind ? { behind } : {}
  }

  /** The items this one's kind says it reads (`Reads.items`), as last asked; none for a project that is not open. */
  reads(projectId: string, itemId: string): string[] {
    return this.running?.project.id === projectId ? this.running.reads.reads(projectId, itemId) : []
  }

  /** The item this one's kind says it stands with (`Reads.placedWith`), as last asked; null for none. */
  placedWith(projectId: string, itemId: string): string | null {
    return this.running?.project.id === projectId ? this.running.reads.placedWith(projectId, itemId) : null
  }

  /**
   * Resolves once the item's kind has answered what it reads, as it is being asked now: `placedWith` is the answer's from
   * then. At once for an item that is not being asked of, as one that reads nothing, and for a project that is not open.
   */
  asked(projectId: string, itemId: string): Promise<void> {
    return this.running?.project.id === projectId ? this.running.reads.asked(projectId, itemId) : Promise.resolve()
  }

  /** The items that are not built now for a cause outside them,with the words; none for a project that is not open. */
  blocked(projectId: string): BlockedItem[] {
    return this.queuesOf(projectId).flatMap(([item, queue]) => {
      const { blocked } = queue.following ? queue.state() : { blocked: undefined }
      return blocked === undefined ? [] : [{ item, words: blocked }]
    })
  }

  /** Runs `fn` in the item's place in the queue (`ItemQueue.hold`). */
  hold<T>(itemId: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const queue = this.queueFor(itemId)
    return queue?.following ? queue.hold(fn) : Promise.reject(new Error(`${itemId} is not built, so it has no turn to hold.`))
  }

  /**
   * Runs `fn`, which may write the item's sources for the person: put its folder back as an earlier build had it (Go
   * back), or change a source as they asked in a toolkit's panel (`sourceEdit.ts`). Nothing builds in the folder until it
   * has ended, and one such `fn` of an item runs after another. When `wrote` says so of what it answers, a build of the
   * item follows, as after a change, the person's. `fn` is handed the project's records. Rejects, and `fn` never runs,
   * for an item nothing builds.
   */
  personWrites<T>(itemId: string, fn: (records: BuildRecords) => Promise<T>, wrote: (answer: T) => boolean): Promise<T> {
    const running = this.running
    const queue = this.queueFor(itemId)
    if (!running || !queue?.following) return Promise.reject(new Error(`${itemId} is not built.`))
    return new Promise<T>((resolve, reject) => {
      this.turns.holdBack(queue.dir, async () => {
        try {
          const answer = await fn(running.records)
          // Asked for while the folder is still held back, so that what the watcher heard meanwhile does not start first;
          // as nobody's, since what it may start, another item's build among them, is not the call's that wrote.
          if (wrote(answer)) unmarked(() => this.request(itemId, 'request', { by: 'person' }))
          resolve(answer)
        } catch (e) {
          reject(e)
        }
      })
    })
  }

  /** The item's last builds, newest first, at most `most`. */
  latest(itemId: string, most = 1): BuildRecord[] {
    return this.running?.records.latest(itemId, most) ?? []
  }

  /**
   * Whether a ref's rest names the same thing after another build, as the item's kind says. False with nothing to say
   * so: no `lasting`, one that throws, or an answer that is not `true`.
   */
  lasts(itemId: string, rest: string): boolean {
    try {
      return this.queueFor(itemId)?.following?.lasting?.(rest) === true
    } catch (e) {
      this.log(`whether ${itemId}/${rest} lasts could not be told: ${said(e)}`)
      return false
    }
  }

  /** The version of the toolkit that made a recorded build of the item; undefined where its line says none. */
  versionOf(itemId: string, number: number): string | undefined {
    return ITEM_ID.test(itemId) ? this.running?.records.versionOf(itemId, number) : undefined
  }

  /** Where the engines of a recorded build ran, as its line says: `native`, or `container:` and 12 hex. */
  whereOf(itemId: string, number: number): string | undefined {
    return ITEM_ID.test(itemId) ? this.running?.records.whereOf(itemId, number) : undefined
  }

  /** The number of the item's newest good build, whether or not its folder is there; null for none. */
  newestGood(itemId: string): number | null {
    return ITEM_ID.test(itemId) ? (this.running?.records.newestOk(itemId)?.number ?? null) : null
  }

  /** Whether the item's kind carries refs to a new build. */
  carries(itemId: string): boolean {
    return this.queueFor(itemId)?.following?.carry !== undefined
  }

  /** The tail of what the item's latest build printed, if this run made it. */
  output(itemId: string): string | undefined {
    return this.running?.queues.get(itemId)?.output()
  }

  /** Told of each change of an item's state. A build that has landed is told once its record can be read. */
  onChange(fn: (state: BuildState) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** Told of each record as its build lands: once it can be read, and before its state is told. */
  onRecord(fn: (projectId: string, record: BuildRecord) => void): () => void {
    this.recordListeners.add(fn)
    return () => void this.recordListeners.delete(fn)
  }

  /** The ids of the items that are built now; none for a project that is not the one open here. */
  building(projectId: string): string[] {
    return this.queuesOf(projectId)
      .filter(([, queue]) => queue.following)
      .map(([id]) => id)
  }

  /** The builds that run or are on their way. One of an item that nothing builds any more is not among them. */
  underWay(projectId: string): UnderWay[] {
    return this.queuesOf(projectId).flatMap(([, queue]) => queue.underWay() ?? [])
  }

  /**
   * Whether the item's sources are other than those the record is of. False when that cannot be told, as of a folder
   * that cannot be read.
   */
  async changedSince(projectId: string, record: BuildRecord): Promise<boolean> {
    return (await this.asBuilt(projectId, record.item, record)) === false
  }

  /**
   * Whether the item's sources are those the record is of, and what its build read is the newest good build of each
   * still. False when that cannot be told.
   */
  async current(itemId: string, record: BuildRecord): Promise<boolean> {
    if ((await this.asBuilt(this.running?.project.id, itemId, record)) !== true) return false
    return Object.entries(record.reads ?? {}).every(([read, number]) => this.newestGood(read) === number)
  }

  /** The two above: null when it cannot be told, as of an item nothing builds, or a folder that cannot be read. */
  private async asBuilt(projectId: string | undefined, itemId: string, record: BuildRecord): Promise<boolean | null> {
    const queue = this.running?.project.id === projectId ? this.queueFor(itemId) : undefined
    const kind = queue?.following
    const globs = kind?.sources
    if (!queue || !kind || !globs) return null
    try {
      const read = await (this.deps.sources ?? readSources)(queue.dir, globs, undefined, this.sharedOf(this.running!, kind))
      // A folder that is not there has none of the sources of any build.
      return read !== null && sameSources(record.sources, read.sources) && sameSources(record.shared ?? {}, read.shared)
    } catch (e) {
      this.log(`whether ${itemId} has changed could not be told: ${said(e)}`)
      return null
    }
  }

  /**
   * A state as the window is told it: with the newest good build whose folder is there, if any, and how the item stands
   * as a toolkit is told it.
   */
  private forWindow(state: BuildState): BuildState {
    const good = this.running?.records.newestOk(state.item)
    const others = good?.kept ? alternateNames(good) : []
    const card = good?.kept && good.card ? this.cardPath(state.item, good.number, good.card) : null
    const told = {
      ...state,
      standing: this.standing(state.item),
      ...(good?.kept ? { good: good.number } : {}),
      ...(others.length > 0 ? { alternates: others } : {}),
      ...(card === null ? {} : { card })
    }
    // An `ok` state's build is the newest ok one.
    // A kind that draws nothing has no scene to be empty of.
    const draws = this.running?.queues.get(state.item)?.following?.drawsNothing !== true
    return state.status === 'ok' && good && !good.scene && draws ? { ...told, empty: true } : told
  }

  /** The card picture of a kept build, by its path under the project's `.molda/`; null where its folder is gone. */
  private cardPath(itemId: string, number: number, card: string): string | null {
    const running = this.running
    const out = running?.records.out(itemId, number)
    if (!running || !out) return null
    return [...relative(join(running.project.dir, FOLDER), out).split(sep), ...card.split('/')].join('/')
  }

  private queueFor(itemId: string): ItemQueue | undefined {
    return this.running?.queues.get(itemId)
  }

  private queuesOf(projectId: string): Array<[string, ItemQueue]> {
    return this.running?.project.id === projectId ? [...this.running.queues] : []
  }

  /** What is still being written of the records, or null. */
  writing(): Promise<unknown> | null {
    const under = [this.running?.records, ...this.left, ...[...this.away.values()].map((one) => one.records)].map((records) => records?.writing()).filter(Boolean)
    return under.length > 0 ? Promise.all(under) : null
  }

  /** Takes the list of the items that build as it is now. Resolves once the new ones have been looked at. */
  private async follow(): Promise<void> {
    const running = this.running
    if (!running) return
    // A close has begun: its items would be listed as none, which would drop every queue, the long build's too, and the
    // items and frames it is to be answered with. What was followed last stands until the leave.
    if (this.deps.isOpen && !this.deps.isOpen(running.project)) return
    // First: a folder whose item goes is held back before any build could start in it again.
    this.seeWhoWent(running)
    const wanted = this.builders(running.project)
    const ids = new Set(wanted.map(({ item }) => item.id))
    for (const [id, queue] of running.queues) {
      if (ids.has(id)) continue
      queue.drop()
      running.reads.forget(running.project.id, id)
    }
    running.items = this.listed(running.project)
    running.dirs = running.items.map((item) => item.dir)
    // Read while it is open, at each change of the items, a place among them: by the time it is left, it can no longer
    // be. What a build that goes on after the leave is told of where things stand.
    running.frames = new Map(running.items.map((item) => [item.id, this.frameOf(running.project, item.id)]))
    running.watch.set(wanted.map(({ item, kind }) => ({ item: item.id, dir: item.dir, globs: kind.sources!, ...(kind.shared?.length ? { shared: kind.shared } : {}) })), running.dirs)
    const queues = wanted.map(({ item, kind }) => {
      let queue = running.queues.get(item.id)
      if (!queue) running.queues.set(item.id, (queue = this.queueOf(running, item.id)))
      return { item, kind, queue, fresh: queue.follow(item, kind) }
    })
    // The items have changed: each kind that says what its items read is asked again.
    const readers = queues.filter(({ kind }) => kind.reads)
    const asked = Promise.all(readers.map(({ item, kind }) => running.reads.ask(running.project, { item, kind })))
    const looks = new Map<string, Promise<void>>()
    for (const { item, kind, queue, fresh } of queues) {
      if (!kind.reads && fresh) looks.set(item.id, this.look(running, queue, item, kind))
    }
    // All are answered before any is looked at: a circle is told by the answers of all of it.
    for (const { item, kind, queue, fresh } of readers) {
      looks.set(item.id, asked.then(() => this.lookReader(running, queue, item, kind, fresh, looks)))
    }
    await Promise.all(looks.values())
    if (this.running !== running) return
    // What was blocked, or waited, may stand otherwise now.
    this.turns.pass()
    for (const queue of running.queues.values()) queue.retell()
  }

  /**
   * Builds an item that reads others if it needs it, after those it reads have been looked at. One with a fault of its
   * own needs the record of it; one that is blocked waits to be built; and one whose last build read other builds
   * than the newest good ones is built again. One new to the queue is also looked at as any other is.
   */
  private async lookReader(
    running: Running,
    queue: ItemQueue,
    item: ItemInfo,
    kind: KindDef,
    fresh: boolean,
    looks: ReadonlyMap<string, Promise<void>>
  ): Promise<void> {
    try {
      const { reads, records, project } = running
      const faulty = (): string | null => reads.failed(project.id, item.id)
      // Never of one with a fault: a circle would wait for itself.
      const answer = reads.of(project.id, item.id)
      if (faulty() === null && 'items' in answer) await Promise.all(answer.items.map((id) => looks.get(id)))
      if (this.running !== running || queue.following !== kind) return
      const fault = faulty()
      const last = records.newest(item.id)
      // One that waits to be asked is built for its own sources alone, and the first time.
      const waits = reads.waits(project.id, item.id) && last !== undefined && !isHostFault(last)
      if (fault !== null) {
        if (!isRecordOf(last, fault)) queue.faulted(fault)
      } else if (!waits && reads.blocked(project.id, item.id, (id) => this.standing(id)) !== null) queue.open(fresh ? 'open' : 'reads')
      else if (!waits && last && (isHostFault(last) || !sameReads(last.reads ?? {}, readNumbers(this.handed(running, item.id))))) queue.open(fresh ? 'open' : 'reads')
      else if (fresh) await this.look(running, queue, item, kind)
    } catch (e) {
      this.log(`whether ${item.id} needs a build could not be told: ${said(e)}`)
    }
  }

  /** What stands in the way of a build of an item that reads others. */
  private gate(running: Running, itemId: string): Gate {
    const { reads, project, queues } = running
    if (!reads.answered(project.id, itemId)) return { asking: true }
    const fault = reads.failed(project.id, itemId)
    if (fault !== null) return { fault }
    const blocked = reads.blocked(project.id, itemId, (id) => this.standing(id))
    if (blocked !== null) return { blocked }
    const answer = reads.of(project.id, itemId)
    const waits = 'items' in answer ? answer.items.filter((id) => queues.get(id)?.underWay()) : []
    return waits.length > 0 ? { waits } : null
  }

  /** The newest good build, with its folder there, of each item this one reads. */
  private handed({ reads, records, project }: Running, itemId: string): Record<string, CheckBuild> {
    const answer = reads.of(project.id, itemId)
    const found = 'items' in answer ? answer.items : []
    return Object.fromEntries(
      found.flatMap((id) => {
        const good = records.newestOk(id)
        const out = good ? records.out(id, good.number) : null
        return good && out ? [[id, { number: good.number, out }]] : []
      })
    )
  }

  /**
   * A new good build of an item: each that reads it is built again, and a build of one that runs is cancelled. Not one
   * that waits to be asked (`Reads.onChange`): its build that runs ends on what it read, and it says it is behind.
   */
  private readAgain(running: Running, itemId: string): void {
    const { reads, project } = running
    const readers = new Set(reads.readersOf(project.id, itemId))
    for (const [id, queue] of running.queues) {
      if (id === itemId || reads.waits(project.id, id)) continue
      if (readers.has(id) || queue.reading(itemId)) queue.change(this.cause(project.id, 'reads'))
    }
  }

  /** `BuildState.behind` of an item that waits to be asked: what it reads has newer good builds than its own read. */
  private behind({ reads, records, project }: Running, itemId: string): string[] {
    if (!reads.waits(project.id, itemId)) return []
    const built = records.newestOk(itemId)
    if (!built) return []
    const read = built.reads ?? {}
    // What its good build read that has a newer good build, then what it reads now that its good build did not read
    // and that has a good build.
    const newer = Object.entries(read).flatMap(([id, number]) => ((records.newestOk(id)?.number ?? -1) > number ? [id] : []))
    const added = reads.reads(project.id, itemId).filter((id) => !Object.hasOwn(read, id) && records.newestOk(id) !== undefined)
    return [...newer, ...added]
  }

  /**
   * An item's kind has said anew what it reads: another's fault may have come or gone with it, as when a circle is made
   * or broken.
   */
  private recheckFaults(running: Running, but: string): void {
    const { reads, records, project } = running
    for (const [id, queue] of running.queues) {
      if (id === but || !queue.following?.reads || !reads.answered(project.id, id)) continue
      const fault = reads.failed(project.id, id)
      const last = records.newest(id)
      if (fault !== null) {
        if (!isRecordOf(last, fault)) queue.faulted(fault)
      } else if (last && isHostFault(last)) queue.open('reads')
    }
  }

  /** Tells the kinds of the items that have left `molda.json`, or whose toolkit is switched off, since the last look. */
  private seeWhoWent(running: Running): void {
    try {
      const now = new Map(this.deps.items.withKinds(running.project).map((one) => [one.item.id, one]))
      for (const [id, had] of running.had) {
        const is = now.get(id)?.item
        if (is && is.toolkit === had.item.toolkit && is.kind === had.item.kind) continue
        // Neither, as of a toolkit that is unloaded, tells nothing.
        const why = this.deps.items.whyGone(running.project, had.item)
        if (why) this.letGo(running, had, why)
      }
      running.had = now
    } catch (e) {
      // What was held is kept, for the next look.
      this.log(`which items have gone could not be told: ${said(e)}`)
    }
  }

  /** Tells the kind once the item's build has ended. Until it is done, nothing builds in the item's folder. */
  private letGo(running: Running, { item, kind }: WithKind, why: Why): void {
    if (!kind.forget) return
    const ended = running.queues.get(item.id)?.ended()
    this.turns.holdBack(item.dir, async () => {
      await ended
      await this.forget(kind, { ...item }, why)
    })
  }

  /** It does not reject. */
  private async forget(kind: KindDef, item: ItemInfo, why: Why): Promise<void> {
    const name = this.deps.toolkitName(item.toolkit)
    try {
      const done = await within(Promise.resolve(kind.forget!(item, why)), FORGET_TIMEOUT_MS)
      if (!done) this.log(`${name} did not let ${item.id} go in ${FORGET_TIMEOUT_MS / 1000} s.`)
    } catch (e) {
      this.log(`${name} could not let ${item.id} go: ${said(e)}`)
    }
  }

  private queueOf(running: Running, id: string): ItemQueue {
    return new ItemQueue(id, {
      project: running.project,
      records: running.records,
      keep: this.deps.keep ?? keepSources,
      sources: this.deps.sources ?? readSources,
      shared: (kind) => this.sharedOf(running, kind),
      claims: this.claims,
      // Of a project that was left, the list of its items is not read: the kind is still the one registered.
      stillBuilds: (item, kind) => (running.away ? this.stillRegistered(running, item, kind) : this.builders(running.project).some((one) => one.item.id === item && one.kind === kind)),
      outOfStep: () => void this.follow(),
      toolkitName: (toolkit) => this.deps.toolkitName(toolkit),
      toolkitVersion: (toolkit) => this.deps.toolkitVersion?.(toolkit),
      toolkitWhere: (toolkit) => this.deps.toolkitWhere?.(toolkit),
      turns: this.turns,
      progress: this.progress,
      cause: (by) => this.cause(running.project.id, by),
      filesCause: (paths) => this.filesCause(running.project.id, paths),
      changed: (state) => {
        // Of a project that has been left, nothing is said.
        if (this.running === running) this.tell(this.forWindow(state))
      },
      landed: (record) => {
        if (this.running === running) {
          // First: nothing that reads it may start on the build before while the record is told.
          if (record.status === 'ok') this.readAgain(running, record.item)
          this.heard(running.project.id, record)
        }
        this.tidy(running, record)
      },
      ask: async (item, kind) => {
        await running.reads.ask(running.project, { item, kind })
        if (this.running === running) this.recheckFaults(running, item.id)
      },
      gate: (item) => this.gate(running, item.id),
      behind: (item) => this.behind(running, item),
      handed: (item) => this.handed(running, item.id),
      // Looked at again: their folders were kept for it.
      returned: (items) => {
        if (this.running !== running) return
        for (const item of items) if (!running.tidying.has(item)) running.records.prune(item)
      },
      moved: (item) => {
        if (this.running !== running) return
        for (const reader of running.reads.readersOf(running.project.id, item)) running.queues.get(reader)?.retell()
      },
      awayTurn: (item) => this.awayTurn(item)
    })
  }

  /**
   * After a record, in this order: it has been told, the refs held of a good one's item are carried to it, and then the
   * older folders go. While a carry of the item is under way, none of its folders does. A quit waits for none of it.
   */
  private tidy(running: Running, record: BuildRecord): void {
    const { item, number, status } = record
    // Of a project that is away: no carry runs, so nothing is pruned before it is opened again.
    if (this.running !== running && running.away) {
      const owed = this.owed.get(running.project.id) ?? []
      this.owed.set(running.project.id, [...owed.filter((one) => one.item !== item), record])
      return
    }
    const carry = status === 'ok' && this.running === running ? this.deps.carry : undefined
    const before = running.tidying.get(item)
    if (!carry && !before) return running.records.prune(item)
    // Asked once the record has been told to all: the selection has put away what is to be carried.
    const carried = Promise.resolve()
      .then(() => carry?.(running.project, item, number))
      .catch((e: unknown) => this.log(`the refs of ${item} were not carried to #${number}: ${said(e)}`))
    const done: Promise<void> = Promise.all([before, carried]).then(() => {
      if (running.tidying.get(item) !== done) return
      running.tidying.delete(item)
      // A project that has been left is pruned at its next record.
      if (this.running === running) running.records.prune(item)
    })
    running.tidying.set(item, done)
  }

  /** The folders of every item the project lists, whether or not its kind builds: what is inside one is that item's. */
  private itemDirs(project: ProjectInfo): string[] {
    return this.listed(project).map((item) => item.dir)
  }

  /** The items the project lists; none where they cannot be listed. */
  private listed(project: ProjectInfo): ItemInfo[] {
    try {
      return this.deps.items.all(project).map((item) => ({ ...item }))
    } catch (e) {
      this.log(`the items of the project could not be listed: ${said(e)}`)
      return []
    }
  }

  /**
   * Where the shared files of the kind are looked for in the project; undefined for a kind that shares none. Of one that
   * was left, its items' folders are as they were last listed.
   */
  private sharedOf(running: Running, kind: KindDef): SharedRead | undefined {
    const dirs = this.running === running ? this.itemDirs(running.project) : running.dirs
    return sharedRead(running.project.dir, kind, dirs.map((dir) => ({ dir })))
  }

  private builders(project: ProjectInfo): ReturnType<Items['builders']> {
    try {
      return this.deps.items.builders(project)
    } catch (e) {
      this.log(`the items to build could not be listed: ${said(e)}`)
      return []
    }
  }

  /** Builds an item new to the queue if it needs it. */
  private async look(running: Running, queue: ItemQueue, item: ItemInfo, kind: KindDef): Promise<void> {
    try {
      const before = running.records.newest(item.id)?.number
      if (!(await this.needsBuild(running, item, kind))) return
      // Looking takes a while: not when the item has gone, or has been built since.
      if (this.running !== running || queue.following !== kind || running.records.newest(item.id)?.number !== before) return
      queue.open('open')
    } catch (e) {
      this.log(`whether ${item.id} needs a build could not be told: ${said(e)}`)
    }
  }

  private async needsBuild(running: Running, item: ItemInfo, kind: KindDef): Promise<boolean> {
    const { project, records } = running
    const read = await (this.deps.sources ?? readSources)(item.dir, kind.sources!, undefined, this.sharedOf(running, kind))
    // A folder that is not there has nothing to build. A source made in it later starts one.
    if (!read) return false
    const last = records.newest(item.id)
    if (!last || !sameSources(last.sources, read.sources) || !sameSources(last.shared ?? {}, read.shared)) return true
    const good = records.newestOk(item.id)
    if (!good) return false
    // What the newest good build made is gone, or it is of a time when builds had no folder.
    if (!good.kept) return true
    // An ok build with no scene draws nothing, so no file of one can be refused.
    return Boolean(good.scene) && (await (this.deps.sceneProblem ?? sceneProblem)(project, item, good.scene!)) !== null
  }

  /**
   * The long builds that go on in the projects that were left, and, until each project is opened again, those that have
   * ended since; in the order their projects were left.
   */
  awayBuilds(): AwayBuild[] {
    const going = [...this.away.values()].flatMap(({ away }) =>
      [...(away?.builds.values() ?? [])].map((build) => {
        const progress = this.progress.of(build.projectId, build.item)
        return { ...build, ...(progress ? { progress } : {}) }
      })
    )
    const ended = [...this.endedAway.values()].flatMap((builds) => [...builds.values()])
    return structuredClone([...going, ...ended])
  }

  /**
   * What a build that goes on in a project that was left reads of it (`host.items` and `host.builds`, from within its own
   * run): the project, its items as last listed and where they stood as last read while it was open, and its records as
   * they are now. Undefined
   * for a project of which no build goes on.
   */
  awayView(projectId: string): AwayView | undefined {
    const gone = this.away.get(projectId)
    if (!gone?.away || gone.away.builds.size === 0) return undefined
    const { records } = gone
    return {
      project: { ...gone.project },
      items: gone.items.map((item) => ({ ...item })),
      frame: (itemId) => structuredClone(gone.frames?.get(itemId) ?? null),
      latest: (itemId, most = 1) => (ITEM_ID.test(itemId) ? records.latest(itemId, most) : []),
      out: (itemId, number) => (ITEM_ID.test(itemId) ? records.out(itemId, number) : null),
      standing: (itemId) => this.awayStanding(gone, itemId),
      current: (itemId, record) => this.awayCurrent(gone, itemId, record)
    }
  }

  /**
   * How an item of a project that was left stands: its build that goes on, else its last record. Nothing is watched of
   * such a project, so none is said to be stale.
   */
  private awayStanding(gone: Running, itemId: string): ItemStanding {
    const coming = this.goingOn(gone.project.id, itemId) ? gone.queues.get(itemId)?.underWay() : null
    if (coming) {
      const progress = coming.progress ? { progress: coming.progress } : {}
      return { item: itemId, status: 'building', number: coming.number, stale: false, ...progress }
    }
    const last = ITEM_ID.test(itemId) ? gone.records.latest(itemId)[0] : undefined
    if (!last) return { item: itemId, status: 'idle', number: null, stale: false }
    return { item: itemId, status: last.status, number: last.number, stale: false, counts: last.counts }
  }

  /** `current` of a project that was left: its sources as the record had them, and what it read still the newest good. */
  private async awayCurrent(gone: Running, itemId: string, record: BuildRecord): Promise<boolean> {
    const item = gone.items.find((one) => one.id === itemId)
    const kind = item ? this.deps.kindOf?.(item.toolkit, item.kind) : undefined
    if (!item || !kind?.sources) return false
    try {
      const read = await (this.deps.sources ?? readSources)(item.dir, kind.sources, undefined, this.sharedOf(gone, kind))
      if (read === null || !sameSources(record.sources, read.sources) || !sameSources(record.shared ?? {}, read.shared)) return false
    } catch (e) {
      this.log(`whether ${itemId} has changed could not be told: ${said(e)}`)
      return false
    }
    return Object.entries(record.reads ?? {}).every(([read, number]) => ITEM_ID.test(read) && gone.records.newestOk(read)?.number === number)
  }

  /** Where an item stands, as the project is left; null where that cannot be had. */
  private frameOf(project: ProjectInfo, itemId: string): Frame | null {
    try {
      return this.deps.frameOf?.(project, itemId) ?? null
    } catch (e) {
      this.log(`where ${itemId} stands could not be read: ${said(e)}`)
      return null
    }
  }

  /**
   * The long builds that run and would go on if the project of this id were opened in the place of the open one: the
   * open one's, and those that go on in projects that were left, but that project's own, which the open takes back.
   */
  goingOnWith(projectId: string): Array<LostBuild & { projectId: string; toolkit: string }> {
    const open = this.running
    const here =
      open && open.project.id !== projectId
        ? lostBuilds(this.underWay(open.project.id)).flatMap((lost) => {
            const toolkit = open.had.get(lost.item)?.item.toolkit
            return toolkit === undefined ? [] : [{ ...lost, projectId: open.project.id, toolkit }]
          })
        : []
    const away = [...this.away.values()]
      .filter((gone) => gone.project.id !== projectId)
      .flatMap((gone) =>
        this.awayLostOf(gone).flatMap((lost) => {
          const toolkit = gone.had.get(lost.item)?.item.toolkit
          return toolkit === undefined ? [] : [{ ...lost, projectId: gone.project.id, toolkit }]
        })
      )
    return [...here, ...away]
  }

  /** Of a project that was left, its builds that go on, as a quit would lose them. */
  private awayLostOf(gone: Running): LostBuild[] {
    return [...(gone.away?.builds.values() ?? [])].flatMap(({ item, number }) => {
      if (!this.goingOn(gone.project.id, item)) return []
      const progress = this.progress.of(gone.project.id, item)
      return [{ item, number, ...(progress ? { progress } : {}) }]
    })
  }

  /** Whether the build whose run has this mark goes on in a project that was left: what it started is kept for it. */
  goesOnUnder(mark: BuildMark): boolean {
    const gone = this.away.get(mark.project.id)
    return [...(gone?.away?.builds.keys() ?? [])].some((id) => this.goingOn(gone!.project.id, id) && gone!.queues.get(id)?.liveMark === mark)
  }

  /** The folders of the projects that were left while a long build of them goes on. */
  awayDirs(): string[] {
    return [...this.away.values()].filter((one) => [...(one.away?.builds.keys() ?? [])].some((id) => this.goingOn(one.project.id, id))).map((one) => one.project.dir)
  }

  /** The items of a toolkit whose long builds go on in projects that were left. */
  awayOf(toolkit: string): string[] {
    return [...this.away.values()].flatMap((gone) => [...(gone.away?.builds.keys() ?? [])].filter((id) => gone.had.get(id)?.item.toolkit === toolkit && this.goingOn(gone.project.id, id)))
  }

  /** The builds that go on in the projects that were left, as a quit would lose them. */
  awayLost(): LostBuild[] {
    return this.awayBuilds().flatMap(({ item, number, progress, ended }) => (ended ? [] : [{ item, number, ...(progress ? { progress } : {}) }]))
  }

  /** Told of each change of `awayBuilds`: one that goes on or ends, what it says it does, a project opened again. */
  onAway(fn: () => void): () => void {
    this.awayListeners.add(fn)
    return () => void this.awayListeners.delete(fn)
  }

  /** Told of each build that went on as it ends, while its project is not open, but for one the person cancelled. */
  onAwayEnded(fn: (build: AwayBuild) => void): () => void {
    this.awayEndedListeners.add(fn)
    return () => void this.awayEndedListeners.delete(fn)
  }

  /**
   * Told with the folder of a project that was left once its last build that went on has ended, however it ended (a
   * Cancel too), while it is still away: what was kept for those builds, as its containers, may go.
   */
  onAwayOver(fn: (dir: string) => void): () => void {
    this.awayOverListeners.add(fn)
    return () => void this.awayOverListeners.delete(fn)
  }

  /** The project left, when the item's build goes on in it; undefined otherwise. */
  private goingOn(projectId: string, itemId: string): Running | undefined {
    const gone = this.away.get(projectId)
    const build = gone?.away?.builds.get(itemId)
    return build && !build.ended && gone!.queues.get(itemId)?.goesOn ? gone : undefined
  }

  /** Whether the kind registered for the item's toolkit and kind is still `kind`, as it is asked of a project that was left. */
  private stillRegistered(running: Running, itemId: string, kind: KindDef): boolean {
    const toolkit = running.had.get(itemId)?.item.toolkit
    return !this.deps.kindOf || (toolkit !== undefined && this.deps.kindOf(toolkit, kind.kind) === kind)
  }

  /** A build that goes on whose kind is no longer the one registered, as of a toolkit unloaded, is stopped. */
  private checkAway(): void {
    for (const gone of this.away.values()) {
      for (const [id] of gone.away?.builds ?? []) {
        const queue = gone.queues.get(id)
        const kind = queue?.following
        if (!kind || !this.goingOn(gone.project.id, id) || this.stillRegistered(gone, id, kind)) continue
        gone.away!.stoppedWhy.set(id, 'its toolkit was unloaded')
        queue.drop()
      }
    }
  }

  /** The build of an item that holds a turn of its kind and goes on in a project that was left, if one does. */
  private awayTurn({ toolkit, kind }: ItemInfo): { item: string; project: string } | undefined {
    for (const gone of this.away.values()) {
      for (const [id] of gone.away?.builds ?? []) {
        const item = gone.had.get(id)?.item
        if (item?.toolkit === toolkit && item.kind === kind && this.goingOn(gone.project.id, id)) return { item: id, project: gone.project.name }
      }
    }
    return undefined
  }

  /** A build that went on has ended: its kind lets the item go, and what came of it is kept and told. */
  private awayEnded(running: Running, token: object, itemId: string): void {
    const away = running.away
    // Opened again, or left again, since: that is told of by its own.
    if (away?.token !== token) return
    const build = away.builds.get(itemId)
    const queue = running.queues.get(itemId)
    if (!build || build.ended) return
    const had = running.had.get(itemId)
    if (had) this.letGo(running, had, 'closed')
    const why = away.stoppedWhy.get(itemId) ?? queue?.lostWhy
    // Nothing of it goes on: the next open looks at it, as at any other.
    queue?.drop()
    running.reads.forget(running.project.id, itemId)
    away.builds.delete(itemId)
    if (!away.cancelled.has(itemId)) {
      const record = running.records.newest(itemId)
      build.ended =
        record?.number === build.number
          ? { at: record.endedAt, status: record.status, verdict: record.verdict }
          : { at: new Date().toISOString(), status: 'stopped', why: why ?? 'it was stopped' }
      const marks = this.endedAway.get(running.project.id) ?? new Map<string, AwayBuild>()
      this.endedAway.set(running.project.id, marks.set(itemId, build))
      for (const listener of this.awayEndedListeners) {
        try {
          listener(structuredClone(build))
        } catch (e) {
          console.error(e)
        }
      }
    }
    if (away.builds.size === 0) {
      for (const listener of this.awayOverListeners) {
        try {
          listener(running.project.dir)
        } catch (e) {
          console.error(e)
        }
      }
      this.letAwayGo(running, token)
    }
    // What waited for its turn may say otherwise now.
    for (const one of this.running?.queues.values() ?? []) one.retell()
    this.tellAway()
  }

  /**
   * Nothing of a project that was left goes on: once its records are written, nothing is held of it, unless it has been
   * opened or left again since. Opened later, it is read anew.
   */
  private letAwayGo(running: Running, token: object): void {
    void Promise.resolve(running.records.writing()).then(() => {
      if (running.away?.token !== token || running.away.builds.size > 0 || this.away.get(running.project.id) !== running) return
      this.away.delete(running.project.id)
      running.away = undefined
      for (const queue of running.queues.values()) queue.drop()
      this.left.add(running.records)
    })
  }

  private tellAway(): void {
    for (const listener of this.awayListeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  private tell(state: BuildState): void {
    for (const listener of this.listeners) {
      try {
        listener({ ...state })
      } catch (e) {
        // The build is as it is whatever a listener makes of it.
        console.error(e)
      }
    }
  }

  private heard(projectId: string, record: BuildRecord): void {
    for (const listener of this.recordListeners) {
      try {
        listener(projectId, structuredClone(record))
      } catch (e) {
        console.error(e)
      }
    }
  }

  private log(line: string): void {
    this.deps.log?.(line)
  }
}
