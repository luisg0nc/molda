// The builds of one item: one at a time. A change settles before it builds, and cancels the build under way, which is
// waited for. A cancelled build leaves nothing; every other one is recorded under the number it was given. Each has a
// folder of its own (`outs.ts`), which goes with a build that leaves no record. When `build` returns, the sources are
// read again: of ones that changed meanwhile, the build is cancelled. A toolkit may hold the item's turn instead, with
// no build. When a build that is due, or a hold, starts is for `Turns`, which all the queues share.

import { join } from 'node:path'
import type { BuildAnswer, BuildCause, BuildRecord, CheckBuild, ItemInfo, KindDef } from '@molda/sdk'
import { APP_TITLE } from '../../shared/app'
import type { BuildState } from '../../shared/builds'
import type { ProjectInfo } from '../../shared/project'
import { said } from '../../shared/within'
import { type BuildMark, inBuild, unmarked } from '../toolkits/asker'
import { alternatesRefusal, countsOf, legendRefusal,oneLine, readAnswer, readData, readPlaces } from './answer'
import { causeWith, changedBetween, changedFrom } from './cause'
import type { keepSources } from './history'
import { cardProblem } from './card'
import { holdOut, insideOut, makeOut } from './outs'
import type { BuildProgress } from './progress'
import type { BuildRecords, WentBack } from './records'
import { type readSources, sameSources, type SharedRead, type Sources } from './sources'

/** How long after the last change to a source a build starts. */
export const SETTLE_MS = 300
/** How long a build is given, unless its kind is long and says otherwise (`KindDef.limitMinutes`). */
export const BUILD_TIMEOUT_MS = 600_000

/** How long a build of this kind is given, in ms. */
export const limitOf = ({ long, limitMinutes }: KindDef): number => (long && limitMinutes !== undefined ? limitMinutes * 60_000 : BUILD_TIMEOUT_MS)
/** How long a toolkit's hold of an item's turn is given, from when it starts. */
export const TURN_HOLD_MS = 120_000

export interface QueueDeps {
  project: ProjectInfo
  records: BuildRecords
  /** Reads the sources of a build that is about to run, and keeps them in the history. */
  keep: typeof keepSources
  /** Reads them again when it has run, storing nothing. */
  sources: typeof readSources
  /** Where the shared files of a kind are looked for, as things are now; undefined for a kind that shares none. */
  shared(kind: KindDef): SharedRead | undefined
  /**
   * By its path, the build each folder was made for last, shared by all the queues. A build that was left running, as
   * by a project that was closed, may end after another has been given its number, and deletes nothing of that one.
   */
  claims: Map<string, object>
  /** Whether this kind builds the item still, asked before a record is kept: the list may not have been heard yet. */
  stillBuilds(item: string, kind: KindDef): boolean
  /** It did not: what the queues were told of is another. */
  outOfStep(): void
  toolkitName(id: string): string
  /** The version of the toolkit that is loaded under this id; undefined for none. */
  toolkitVersion(id: string): string | undefined
  /** Where the toolkit's engines run now (`native`, or `container:` and 12 hex of its image's digest); undefined where not said. */
  toolkitWhere(id: string): string | undefined
  turns: Turns
  /** A cause of these, seen now: with the turn that runs, if one does. */
  cause(by: BuildCause['by']): BuildCause
  /** The cause of a change to these sources, by their whole paths, seen now. */
  filesCause(paths: string[]): BuildCause
  /** Where what a build says it is doing goes. */
  progress: BuildProgress
  changed(state: BuildState): void
  /** A build has landed, and this is its record. */
  landed(record: BuildRecord): void
  /** Asks a kind that says so what the item reads. It does not reject. */
  ask(item: ItemInfo, kind: KindDef): Promise<void>
  /** What stands in the way of a build of an item of such a kind, as things are now. */
  gate(item: ItemInfo): Gate
  /** The newest good build of each item this one reads. */
  handed(item: ItemInfo): Record<string, CheckBuild>
  /**
   * `BuildState.behind`: of an item whose kind waits to be asked (`Reads.onChange`), the items it reads whose newest good
   * build is newer than the one its newest good build read. None for any other.
   */
  behind(item: string): string[]
  /** Folders of builds of these items are kept no longer, as when a build that was handed them has returned. */
  returned(items: string[]): void
  /** The item's state, or whether a build of it is on its way, may be another: what reads it may stand otherwise. */
  moved(item: string): void
  /**
   * Of the builds that hold the turns of the item's kind, one that goes on in a project that was left, if any: what a
   * build that waits for a turn says it waits for.
   */
  awayTurn?(item: ItemInfo): { item: string; project: string } | undefined
}

/**
 * What stands in the way of a build of an item that reads others: its kind has not said what it reads yet, a fault of
 * its own that the build records, a cause outside it, or items it reads whose builds are on their way. Null for nothing.
 */
export type Gate = null | { asking: true } | { fault: string } | { blocked: string } | { waits: string[] }

interface Run {
  number: number
  startedAt: string
  kind: KindDef
  item: ItemInfo
  /** The version of the item's toolkit as the build began, which its record's line says. */
  version: string | undefined
  /** Where its engines ran, as the build began, which its record's line says. */
  where: string | undefined
  controller: AbortController
  /** The sources as they were before the kind was called, once they are read. */
  read?: Sources
  /** The build's folder, once it is made. */
  out?: string
  /** Of the first build after a Go back or the person's change in a toolkit's panel, what that one wrote. */
  wentBack?: WentBack
  /** Of a build the host records as failed without calling the kind: why. It takes no turn of its kind. */
  fault?: string
  /** What led to it: of the changes it gathered, the newest's. */
  cause: BuildCause
  /** Its run's mark, once the kind is called: what the host refused it of its project, if anything. */
  mark?: BuildMark
  /** What the build is handed of the items its item reads. */
  reads: Record<string, CheckBuild>
  /** The folders it keeps from being pruned until it returns: of what it was handed, and of what was kept while it was due. */
  held: Held[]
}

/** A folder of a build of `item` that is kept from being pruned. */
interface Held {
  item: string
  letGo: () => void
}

/**
 * What came of the kind: its answer, what it threw, or nothing, for a build that never reached it. `fault` is of one
 * that was never to reach it.
 */
/** What `cardProblem` said of an answer's card. */
type CardLook = Awaited<ReturnType<typeof cardProblem>>
type Outcome = { answer: unknown } | { error: unknown } | { none: true } | { fault: string }

/**
 * Whether the kind's failure is the host's refusal: what it threw, or an error that caused it, says the refusal's words,
 * or its answer failed with them in its verdict or a problem. A refusal the toolkit caught and a failure of its own after
 * it are not. Never of one out of time.
 */
function failedWith(outcome: Outcome | null, words: string): boolean {
  if (outcome === null) return false
  const says = (text: unknown): boolean => typeof text === 'string' && text.includes(words)
  if ('error' in outcome) {
    let error: unknown = outcome.error
    for (let depth = 0; depth < 8 && error !== undefined && error !== null; depth++) {
      if (says(error instanceof Error ? error.message : error)) return true
      error = error instanceof Error ? error.cause : undefined
    }
    return false
  }
  if (!('answer' in outcome)) return false
  const answer = outcome.answer as { ok?: unknown; verdict?: unknown; problems?: unknown } | null
  if (answer?.ok === true) return false
  const problems = Array.isArray(answer?.problems) ? (answer.problems as Array<{ message?: unknown } | null>) : []
  return says(answer?.verdict) || problems.some((one) => says(one?.message))
}

/** A build that runs, or one that is on its way: its changes settle, or it waits for a cancelled one to end. */
export interface UnderWay {
  item: string
  number: number
  /** Null until it starts. */
  startedAt: string | null
  /** Of one that has not started: the items it waits for, whose builds are on their way. */
  waitsFor?: string[]
  /** Its kind's builds are long (`KindDef.long`). */
  long?: true
  /** Of one that runs: the newest it said it is doing. */
  progress?: BuildState['progress']
}

/**
 * The cause the run's record is given. A fault the host records is of what the item reads. A build that read what a Go
 * back, or the person's change in a toolkit's panel, wrote is the person's, whatever was heard of those files after.
 */
function causeOfRun({ cause, fault }: Run, person: boolean): BuildCause {
  const by = fault !== undefined ? 'reads' : person ? 'person' : cause.by
  return by === cause.by ? cause : causeWith(by, cause.turn?.prompt)
}

/** What waits for a turn: a build that is due, or a hold. */
interface Waiting {
  mayStart(): boolean
  /** Takes the turn. For `Turns`, when `mayStart`. */
  start(): void
}

/**
 * Which of the builds that are due, and of the holds asked for, starts next. Of a kind with `atOnce`, no more than that
 * many run, and the rest wait in the order they came due. They are counted by toolkit and kind, over all the projects of a run of the app: a build
 * that was cancelled has its turn until it ends, though its project is closed or its kind registered anew. A folder
 * may be held back too, so that nothing builds in it until what holds it is done.
 */
export class Turns {
  /** What waits for a turn, what came first in front. */
  private readonly line: Waiting[] = []
  /** How many turns of each kind are taken. */
  private readonly running = new Map<string, number>()
  /** What each folder that is held back waits for. */
  private readonly holds = new Map<string, Promise<void>>()

  join(one: Waiting): void {
    if (!this.line.includes(one)) this.line.push(one)
    this.pass()
  }

  leave(one: Waiting): void {
    const at = this.line.indexOf(one)
    if (at >= 0) this.line.splice(at, 1)
  }

  /** Whether a build of this kind may start in the folder now. */
  free(kind: string, atOnce: number | undefined, dir: string): boolean {
    return !this.holds.has(dir) && (atOnce === undefined || (this.running.get(kind) ?? 0) < atOnce)
  }

  /** Whether every turn of this kind is taken. */
  full(kind: string, atOnce: number): boolean {
    return (this.running.get(kind) ?? 0) >= atOnce
  }

  began(kind: string): void {
    this.running.set(kind, (this.running.get(kind) ?? 0) + 1)
  }

  ended(kind: string): void {
    this.running.set(kind, this.running.get(kind)! - 1)
    this.pass()
  }

  /**
   * Runs `fn`, after whatever held the folder before: no build starts in it until then. `fn` does not reject. `fn` runs
   * as the one who asked; what starts when the folder is let go is nobody's (`unmarked`), the asker's call being no
   * longer what it does.
   */
  holdBack(dir: string, fn: () => Promise<void>): void {
    const done: Promise<void> = (this.holds.get(dir) ?? Promise.resolve()).then(fn).then(() =>
      unmarked(() => {
        if (this.holds.get(dir) !== done) return
        this.holds.delete(dir)
        this.pass()
      })
    )
    this.holds.set(dir, done)
  }

  /** Gives the turns there are to those that may start now. */
  pass(): void {
    // Looked through anew after each start, which may change the line.
    for (;;) {
      const at = this.line.findIndex((one) => one.mayStart())
      if (at < 0) return
      this.line.splice(at, 1)[0].start()
    }
  }
}

/** The code of the one problem of a failure the host records for what an item reads. */
export const READS_CODE = 'reads'

/** The numbers of the builds a build was handed, as its record says them. */
export const readNumbers = (reads: Record<string, CheckBuild>): Record<string, number> =>
  Object.fromEntries(Object.entries(reads).map(([id, { number }]) => [id, number]))

/** What the builds of a kind are counted under. */
const turnKey = ({ toolkit, kind }: ItemInfo): string => `${toolkit}/${kind}`

/** How an item stands by its records alone. */
export function recorded(records: BuildRecords, item: string): BuildState {
  const last = records.newest(item)
  if (!last) return { item, status: 'idle', number: null, stale: false }
  const { status, number, startedAt, endedAt, verdict, counts } = last
  const seconds = Math.max(0, Date.parse(endedAt) - Date.parse(startedAt)) / 1000
  return { item, status, number, startedAt, seconds, verdict, counts, stale: status !== 'ok' && drawn(records, item) }
}

/** A hold that waits for its turn. */
interface WaitingHold extends Waiting {
  /** It will not have one: its promise rejects. */
  refuse(): void
}

/** Whether a good build of the item left something to draw, which is still there. */
const drawn = (records: BuildRecords, item: string): boolean => {
  const good = records.newestOk(item)
  return Boolean(good?.kept && good.scene)
}

export class ItemQueue {
  /** What builds the item; null when nothing does, and then none is started. */
  private kind: KindDef | null = null
  private item!: ItemInfo
  private settling: ReturnType<typeof setTimeout> | undefined
  /** Set while the kind is asked what the item reads, after its changes have settled and before a build is due. */
  private asking: object | undefined
  /** A build is to start as soon as none runs. */
  private due = false
  /** The cause of the newest change since the last build started, which the next one has. */
  private why: BuildCause | undefined
  private run: Run | null = null
  /** What the last run was handed, whether or not it left a record. */
  private ran: Record<string, CheckBuild> = {}
  /** The folders kept while a build is on its way (`holdPast`). */
  private past: Held[] = []
  /** The hold that has the item's turn. */
  private holding: AbortController | null = null
  private readonly holds = new Set<WaitingHold>()
  /** Settles when the last build or hold started has ended. */
  private last: Promise<void> = Promise.resolve()
  /** The build newer changes cancelled, until the one that follows it starts. */
  private cancelled: { number: number; startedAt: string } | null = null
  /** The person cancelled a build: nothing builds the item until a change, a new build of what it reads or a request. */
  private stopped = false
  private printed: string | undefined
  private told: string
  /**
   * Its project was left while its long build ran, which goes on (`goAway`): nothing else starts, and a change cancels
   * that build and starts nothing.
   */
  private away = false
  /** Of a build that goes on: why it was cancelled without the person's Cancel, once it was. */
  private lost: string | undefined

  constructor(
    private readonly id: string,
    private readonly deps: QueueDeps
  ) {
    this.told = JSON.stringify([recorded(deps.records, id), null])
  }

  /** Whether the build that runs, and has not been cancelled, was handed a build of that item. */
  reading(item: string): boolean {
    return this.live() !== null && Object.hasOwn(this.run!.reads, item)
  }

  /**
   * The item has a fault of its own, which a build is to record. One that runs and was to build is cancelled for it;
   * a build that is on its way finds the fault when it takes its turn.
   */
  faulted(fault: string): void {
    // Recording a fault builds nothing, so a Cancel does not stand in its way.
    this.stopped = false
    const live = this.live()
    if (live && live.fault !== fault) this.change(this.deps.cause('reads'))
    else this.open('reads')
  }

  get following(): KindDef | null {
    return this.kind
  }

  /** The folder of the item, as it is built. */
  get dir(): string {
    return this.item.dir
  }

  /**
   * The item as it is built from now on. True when it is new to the queue, as one that is back or whose kind was
   * registered anew is: what runs of it is aborted, and whether it needs a build is to be looked at.
   */
  follow(item: ItemInfo, kind: KindDef): boolean {
    this.item = item
    if (this.kind === kind) return false
    this.drop()
    this.kind = kind
    return true
  }

  /** Nothing builds the item now: what runs is aborted and nothing is started. */
  drop(): void {
    this.kind = null
    this.away = false
    clearTimeout(this.settling)
    this.settling = undefined
    this.asking = undefined
    this.due = false
    this.why = undefined
    this.stopped = false
    this.deps.turns.leave(this)
    this.cancelled = null
    this.abort()
    this.release(this.past.splice(0))
    this.holding?.abort(new Error(`${this.id} is not built any more.`))
    for (const hold of this.holds) {
      this.deps.turns.leave(hold)
      hold.refuse()
    }
    this.holds.clear()
    this.tell()
  }

  /**
   * Runs `fn` when the item has its turn, with no number and no record. It waits as a build does, behind what came
   * before it, and a build that comes due meanwhile waits for it. It is given `TURN_HOLD_MS` from when it starts: then
   * its signal aborts, it rejects, and the turn is another's. Rejects, and `fn` never runs, when nothing builds the item
   * by the time of its turn. One that runs by then has its signal aborted, and its turn until it ends.
   */
  hold<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.away) return Promise.reject(new Error(`${this.id} is not built here any more, so its turn was not held.`))
    return new Promise<T>((resolve, reject) => {
      const waiting: WaitingHold = {
        mayStart: () => this.free(),
        start: () => {
          this.holds.delete(waiting)
          this.take(fn).then(resolve, reject)
        },
        refuse: () => reject(new Error(`${this.id} is not built any more, so its turn was not held.`))
      }
      this.holds.add(waiting)
      this.deps.turns.join(waiting)
    })
  }

  /**
   * The project is being left. A long build that runs goes on, and true is answered: nothing else of the item starts,
   * and what waited is let go. Anything else is dropped, and false is answered.
   */
  goAway(): boolean {
    const run = this.live()
    if (!run?.kind.long) {
      this.drop()
      return false
    }
    this.away = true
    this.lost = undefined
    clearTimeout(this.settling)
    this.settling = undefined
    this.asking = undefined
    this.due = false
    this.why = undefined
    this.deps.turns.leave(this)
    this.cancelled = null
    this.release(this.past.splice(0))
    for (const hold of this.holds) {
      this.deps.turns.leave(hold)
      hold.refuse()
    }
    this.holds.clear()
    return true
  }

  /** Its project is open again: what goes on is the open project's build. */
  comeBack(): void {
    this.away = false
  }

  /** The mark of the run that is live, once its kind is called. */
  get liveMark(): BuildMark | undefined {
    return this.live()?.mark
  }

  /** Whether its build goes on in a project that was left. */
  get goesOn(): boolean {
    return this.away && this.live() !== null
  }

  /** Why a build that went on was cancelled without the person's Cancel; undefined for none. */
  get lostWhy(): string | undefined {
    return this.lost
  }

  /** The sources have changed, for `cause`: what runs is stale, and a build starts once they have settled. */
  change(cause: BuildCause): void {
    if (!this.kind) return
    if (this.away) {
      // Of a project that was left, nothing starts: the build that goes on is cancelled, and the next open looks again.
      if (this.live()) this.lost = 'a source changed while it built'
      this.abort()
      return
    }
    this.stopped = false
    this.why = cause
    // At once: what has just landed is not pruned before this.
    this.holdPast()
    if (this.run && !this.run.controller.signal.aborted) {
      this.cancelled = { number: this.run.number, startedAt: this.run.startedAt }
      this.abort()
    }
    // Its place in the line is lost: it comes due again when these changes have settled.
    this.due = false
    this.asking = undefined
    this.deps.turns.leave(this)
    clearTimeout(this.settling)
    this.settling = setTimeout(() => {
      this.settling = undefined
      this.readsThenDue()
    }, SETTLE_MS)
    this.tell()
  }

  /** Builds at once, unless a build is on its way, or runs and has not been aborted, or the person cancelled one. */
  open(by: 'open' | 'reads'): void {
    if (this.away || this.stopped || this.due || this.settling !== undefined || this.asking || (this.run && !this.run.controller.signal.aborted)) return
    this.why = this.deps.cause(by)
    this.holdPast()
    this.due = true
    this.go()
  }

  /**
   * The person's Cancel of the long build that runs: it leaves nothing, as one a change cancels, and no build follows
   * it. Answers its number. Throws, in words, when no build runs or the one that does is not long.
   */
  cancel(): number {
    const run = this.live()
    if (!run) throw new Error(`No build of ${this.id} is running.`)
    if (!run.kind.long) throw new Error(`Only a long build can be cancelled, and this build of ${this.id} is not one.`)
    this.stopped = true
    this.why = undefined
    this.cancelled = null
    this.abort()
    this.release(this.past.splice(0))
    this.tell()
    return run.number
  }

  /**
   * Stops the build that runs or is on its way, of any kind, as `cancel` does a long one's: it leaves nothing, and no
   * build follows it until a change, a new build of what it reads or a request. For a change of where the toolkit's
   * engines run, which the build that runs would not survive.
   */
  stop(): void {
    clearTimeout(this.settling)
    this.settling = undefined
    this.asking = undefined
    this.due = false
    this.why = undefined
    this.stopped = true
    this.deps.turns.leave(this)
    this.cancelled = null
    this.abort()
    this.release(this.past.splice(0))
    this.tell()
  }

  /** How the item stands. A change of what it answers is told (`tell`), one of the loaded toolkit's version too. */
  state(): BuildState {
    const older = this.builtWith()
    const behind = this.kind?.reads ? this.deps.behind(this.id) : []
    return { ...this.standsAt(), ...(older === undefined ? {} : { builtWith: older }), ...(behind.length > 0 ? { behind } : {}) }
  }

  /** `BuildState.builtWith`: nothing of an item nothing builds, of a line with no version, or with no toolkit loaded. */
  private builtWith(): string | undefined {
    if (!this.kind) return undefined
    const good = this.deps.records.newestOk(this.id)
    const made = good && this.deps.records.versionOf(this.id, good.number)
    const loaded = this.deps.toolkitVersion(this.item.toolkit)
    return made !== undefined && loaded !== undefined && made !== loaded ? made : undefined
  }

  private standsAt(): BuildState {
    const { id: item } = this
    const stale = drawn(this.deps.records, item)
    const gate = this.due ? this.gate() : null
    // Not on its way: what the records say, and why it is not built.
    if (gate && 'blocked' in gate) return { ...recorded(this.deps.records, item), blocked: gate.blocked }
    const waits = gate && 'waits' in gate ? { waitsFor: gate.waits } : gate === null ? this.waitsAway() : {}
    if (this.cancelled) return { item, status: 'cancelled', ...this.cancelled, stale, ...waits }
    const live = this.live()
    if (live) return { item, status: 'building', number: live.number, startedAt: live.startedAt, stale, ...this.doing(live) }
    return { ...recorded(this.deps.records, item), ...waits }
  }

  /** `{ waitsAway }` of a build that is due and waits for a turn of its kind that an away build holds; nothing else. */
  private waitsAway(): Pick<BuildState, 'waitsAway'> {
    if (!this.due || !this.kind || this.kind.atOnce === undefined || !this.deps.turns.full(turnKey(this.item), this.kind.atOnce)) return {}
    const holder = this.deps.awayTurn?.(this.item)
    return holder ? { waitsAway: holder } : {}
  }

  /** The build that runs or is on its way; null for none, for an item nothing builds, and for one that is blocked. */
  underWay(): UnderWay | null {
    const { id: item } = this
    if (!this.kind) return null
    if (this.settling !== undefined || this.asking || this.due) {
      const gate = this.due ? this.gate() : null
      if (gate && 'blocked' in gate) return null
      const waits = gate && 'waits' in gate ? { waitsFor: gate.waits } : {}
      return { item, number: this.deps.records.next(item), startedAt: null, ...waits, ...(this.kind.long ? { long: true as const } : {}) }
    }
    const live = this.live()
    return live ? { item, number: live.number, startedAt: live.startedAt, ...this.doing(live) } : null
  }

  /** What is said of a build that runs, besides that it does. */
  private doing(run: Run): Pick<UnderWay, 'long' | 'progress'> {
    const progress = this.deps.progress.of(this.deps.project.id, this.id)
    return { ...(run.kind.long ? { long: true as const } : {}), ...(progress ? { progress } : {}) }
  }

  /** Aborts the run, if any. What it said it was doing is forgotten with it. */
  private abort(): void {
    if (!this.run || this.run.controller.signal.aborted) return
    this.run.controller.abort()
    this.deps.progress.clear(this.deps.project.id, this.id)
  }

  /** Tells of the state, when it or what is on its way is another than at the last look. */
  retell(): void {
    this.tell()
  }

  /** The tail of what the latest recorded build of this run printed. */
  output(): string | undefined {
    return this.printed
  }

  /** Resolves when the build or hold that runs now has ended, and at once when none does. */
  ended(): Promise<void> {
    return this.last
  }

  /** Whether the build that is due can start now. */
  mayStart(): boolean {
    if (!this.due) return false
    const gate = this.gate()
    if (gate === null) return this.free()
    // A failure the host records calls nothing of the kind's, so the kind's turns are not asked of.
    return 'fault' in gate && this.free(true)
  }

  /** Takes the turn. For `Turns`, when `mayStart`. */
  start(): void {
    const gate = this.gate()
    const fault = gate && 'fault' in gate ? gate.fault : undefined
    const reads = fault === undefined && this.kind!.reads ? this.deps.handed(this.item) : {}
    this.due = false
    this.cancelled = null
    this.ran = reads
    const cause = this.why ?? this.deps.cause('open')
    this.why = undefined
    const run: Run = {
      cause,
      number: this.deps.records.next(this.id),
      startedAt: new Date().toISOString(),
      kind: this.kind!,
      item: this.item,
      version: this.deps.toolkitVersion(this.item.toolkit),
      where: this.deps.toolkitWhere(this.item.toolkit),
      controller: new AbortController(),
      wentBack: this.deps.records.takeWentBack(this.id),
      ...(fault === undefined ? {} : { fault }),
      reads,
      // Held from now, before any of those items can be built again. What was kept while it was due is kept on: the
      // kind may go on from what an earlier build of the item was handed.
      held: [...Object.entries(reads).map(([item, { out }]) => ({ item, letGo: holdOut(out) })), ...this.past.splice(0)]
    }
    this.run = run
    if (fault === undefined) this.deps.turns.began(turnKey(run.item))
    const done = this.occupy()
    this.tell()
    void this.see(run).finally(done)
  }

  /** Asks the kind what the item reads, if it says, and then a build is due. */
  private readsThenDue(): void {
    const comeDue = (): void => {
      this.due = true
      this.go()
    }
    if (!this.kind?.reads) return comeDue()
    const asking = (this.asking = {})
    void this.deps.ask(this.item, this.kind).then(() => {
      // Not when the item has changed since, or is built no more.
      if (this.asking !== asking) return
      this.asking = undefined
      comeDue()
    })
  }

  private go(): void {
    if (this.due && this.kind) this.deps.turns.join(this)
    // One that waits or is blocked says so.
    this.tell()
  }

  private gate(): Gate {
    return this.kind?.reads ? this.deps.gate(this.item) : null
  }

  /** The run that has not been cancelled, of the kind that builds the item: another says nothing of it. */
  private live(): Run | null {
    return this.run && this.run.kind === this.kind && !this.run.controller.signal.aborted ? this.run : null
  }

  /** Whether the item has no turn taken, and may take one. With `uncounted`, one that is none of the kind's. */
  private free(uncounted = false): boolean {
    return !this.run && !this.holding && this.kind !== null && this.deps.turns.free(turnKey(this.item), uncounted ? undefined : this.kind.atOnce, this.item.dir)
  }

  /** Has `ended` wait from now on; what this answers is called when what it waits for has ended. */
  private occupy(): () => void {
    let done!: () => void
    this.last = new Promise((resolve) => (done = resolve))
    return done
  }

  /** The turn of a hold, from its start to the end of `fn` or of its time. */
  private async take<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    // The item may be another's by the time this ends: the turn is given back where it was taken.
    const key = turnKey(this.item)
    this.holding = controller
    this.deps.turns.began(key)
    const done = this.occupy()
    let deadline: ReturnType<typeof setTimeout> | undefined
    const outOfTime = new Promise<never>((_, reject) => {
      deadline = setTimeout(() => {
        const late = new Error(`${this.id}'s hold took more than ${TURN_HOLD_MS / 60_000} minutes.`)
        controller.abort(late)
        reject(late)
      }, TURN_HOLD_MS)
    })
    try {
      // Not called here: `Turns` is passing the turns on.
      return await Promise.race([Promise.resolve().then(() => fn(controller.signal)), outOfTime])
    } finally {
      clearTimeout(deadline)
      this.holding = null
      done()
      this.deps.turns.ended(key)
    }
  }

  /** Sees a build to its end, or to the end of its time. */
  private async see(run: Run): Promise<void> {
    let deadline: ReturnType<typeof setTimeout> | undefined
    const outOfTime = new Promise<null>((resolve) => (deadline = setTimeout(() => resolve(null), limitOf(run.kind))))
    // What it was handed is kept until it returns, which one out of time may not have done.
    const work = this.work(run).finally(() => this.release(run.held.splice(0)))
    const outcome = await Promise.race([work, outOfTime])
    clearTimeout(deadline)
    const ran = outcome !== null && !('none' in outcome)
    // A change nothing has told of yet: it is heard now, and cancels the run as one that was told of does.
    const moved = ran && !run.controller.signal.aborted ? await this.moved(run) : null
    if (moved) this.change(this.deps.filesCause(moved))
    // A failure that is the host's refusal of something of the build's project, which it refuses only while that is not
    // open, is the close's doing, not the build's: it is cancelled, as the close cancels any other, though it was opened
    // since. A failure of the build's own after a refusal it caught is recorded as any other.
    const words = run.mark?.refused
    const refused = !run.controller.signal.aborted && words !== undefined && failedWith(outcome, words)
    if (refused) this.lost = `it asked of the project what is given only while it is open (${run.mark!.refused})`
    const card = ran && !run.controller.signal.aborted && !refused ? await this.cardOf(run, outcome) : undefined
    // Looked at before the signal of one out of time is aborted: that one is not cancelled.
    const cancelled = run.controller.signal.aborted || refused
    if (outcome === null) run.controller.abort()
    // A cancelled one's was forgotten as it was aborted, and what is held now may be a newer queue's.
    if (!cancelled || refused) this.deps.progress.clear(this.deps.project.id, this.id)
    this.run = null
    let recorded = false
    try {
      if (!cancelled && !(outcome && 'none' in outcome)) recorded = this.keep(run, outcome, card)
    } catch (e) {
      console.error(e)
    }
    if (run.out && this.deps.claims.get(run.out) === run) {
      this.deps.claims.delete(run.out)
      if (!recorded) this.deps.records.discard(run.item.toolkit, this.id, run.number)
    }
    this.tell()
    // Gives the turn up: to a build of this item that is due, or to another that waited longer.
    if (run.fault === undefined) this.deps.turns.ended(turnKey(run.item))
    else this.deps.turns.pass()
    // Of a project opened again since: nothing else would build it, as the open found this one running.
    if (refused && !this.away && this.kind) this.open('open')
  }

  /**
   * Keeps the folders of what the item's newest build, its newest good one and its last run were handed of the items it
   * reads, for as long as a build of it is on its way: that one may wait through any number of builds of those items.
   */
  private holdPast(): void {
    if (!this.kind?.reads) return
    const { records } = this.deps
    const handed = [records.newest(this.id)?.reads, records.newestOk(this.id)?.reads, readNumbers(this.ran)]
    const before = this.past
    this.past = handed.flatMap((reads) =>
      Object.entries(reads ?? {}).flatMap(([item, number]) => {
        const out = records.out(item, number)
        return out === null ? [] : [{ item, letGo: holdOut(out) }]
      })
    )
    // Taken again first, so that none is let go between.
    for (const one of before) one.letGo()
  }

  private release(held: Held[]): void {
    if (held.length === 0) return
    for (const one of held) one.letGo()
    this.deps.returned([...new Set(held.map(({ item }) => item))])
  }

  /**
   * The sources that are other than those the run began with, by their whole paths; null when none is, and where that
   * cannot be told. It does not reject.
   */
  private async moved({ item, kind, read }: Run): Promise<string[] | null> {
    if (!read) return null
    try {
      const now = await this.deps.sources(item.dir, kind.sources!, undefined, this.deps.shared(kind))
      if (now !== null && sameSources(read.sources, now.sources) && sameSources(read.shared, now.shared)) return null
      // The item's own are inside its folder, the shared ones inside the project's.
      const own = (changedFrom(read.sources, now?.sources ?? {}).changed ?? []).map((path) => join(item.dir, path))
      const shared = (changedFrom(read.shared, now?.shared ?? {}).changed ?? []).map((path) => join(this.deps.project.dir, path))
      return [...own, ...shared]
    } catch {
      return null
    }
  }

  /** It does not reject. */
  private async work(run: Run): Promise<Outcome> {
    const { item, kind, number, controller } = run
    try {
      const read = await this.deps.keep(this.deps.project, item, kind.sources!, this.deps.shared(kind))
      // A folder that is not there has nothing to build.
      if (!read || controller.signal.aborted) return { none: true }
      run.read = read
      if (run.fault !== undefined) return { fault: run.fault }
      const out = makeOut(this.deps.project.dir, item.toolkit, this.id, number)
      run.out = out
      this.deps.claims.set(out, run)
      const ctx = {
        project: { ...this.deps.project },
        number,
        signal: controller.signal,
        out,
        // Copies: what the record says, and what the sources are held to after, is not the kind's to change.
        sources: { ...read.sources },
        skipped: read.skipped.map((one) => ({ ...one })),
        shared: { ...read.shared },
        reads: Object.freeze(Object.fromEntries(Object.entries(run.reads).map(([id, build]) => [id, { ...build }]))),
        // Heard of the run that is live alone: one that has ended or was cancelled may call it still, under a number
        // the next one has too.
        progress: (line: string, fraction?: number) => {
          if (this.live() === run) this.deps.progress.note(this.deps.project.id, this.id, number, line, fraction)
        }
      }
      // Marked: what it asks of the host is asked of its own project, which may be closed by the time it does.
      return {
        answer: await inBuild(this.deps.project, (mark) => {
          run.mark = mark
          return kind.build!({ ...item }, ctx)
        })
      }
    } catch (error) {
      return { error }
    }
  }

  /**
   * What is recorded of a kind's answer: itself, held to the contract, with the counts of all its problems, or why it
   * cannot be taken, which has no counts of its own.
   */
  private answerOf(run: Run, value: unknown, card?: CardLook): { answer: BuildAnswer; counts?: BuildRecord['counts'] } {
    const name = this.deps.toolkitName(run.item.toolkit)
    const read = readAnswer(value)
    if (!read) return { answer: { ok: false, verdict: `${name} gave no answer ${APP_TITLE} could read.` } }
    const { output } = read.answer
    const refused = (verdict: string): { answer: BuildAnswer } => ({ answer: { ok: false, verdict, ...(output === undefined ? {} : { output }) } })
    // A kind that draws nothing has no scene to keep: a good build that answers one, or alternates of one, is not taken.
    const { scene: sceneAnswered, alternates: alternatesAnswered } = read.answer
    if (run.kind.drawsNothing && read.answer.ok && (sceneAnswered || (alternatesAnswered?.length ?? 0) > 0)) {
      return refused(`${name} draws nothing for ${run.kind.kind}, and its build answered a scene.`)
    }
    const legend = legendRefusal(read.answer) ?? alternatesRefusal(read.answer, name)
    if (legend !== null) return refused(legend)
    const { data: answered, ...answer } = read.answer
    const data = readData(answered)
    if ('problem' in data) return refused(`${name} ${data.problem}`)
    const places = readPlaces(answer.problems ?? [])
    if ('problem' in places) return refused(`${name} ${places.problem}`)
    const files = answer.scene ? [answer.scene.glb, answer.scene.refs] : []
    const inside = (path: string): boolean => run.out !== undefined && insideOut(run.out, path)
    if (!files.every(inside)) return refused(`${name} named a scene file outside the build's folder.`)
    const outside = answer.alternates?.find((one) => !inside(one.content.glb))
    if (outside) return refused(`${name} named a file of the alternate "${outside.name}" outside the build's folder.`)
    const { card: _named, ...rest } = answer
    if (answer.ok && card !== undefined && 'problem' in card) return refused(card.problem)
    return { answer: { ...rest, ...places, ...data, ...(answer.ok && card !== undefined && 'card' in card ? { card: card.card } : {}) }, counts: read.counts }
  }

  /** What the card picture a good answer names comes to, now that the build has ended; undefined where it names none. It does not reject. */
  private async cardOf(run: Run, outcome: Outcome | null): Promise<CardLook | undefined> {
    const answer = outcome !== null && 'answer' in outcome ? (outcome.answer as { ok?: unknown; card?: unknown } | null) : null
    if (answer === null || typeof answer !== 'object' || answer.ok !== true || typeof answer.card !== 'string') return undefined
    return cardProblem(run.out ?? '', answer.card, this.deps.toolkitName(run.item.toolkit))
  }

  /**
   * Records a build that ran to its end; `outcome` is null for one that did not end in time. False when no record is
   * made of it.
   */
  private keep(run: Run, outcome: Exclude<Outcome, { none: true }> | null, card?: CardLook): boolean {
    if (!this.deps.stillBuilds(this.id, run.kind)) {
      this.deps.outOfStep()
      return false
    }
    const failure = (verdict: string): BuildAnswer => ({ ok: false, verdict })
    let taken: { answer: BuildAnswer; counts?: BuildRecord['counts'] }
    if (outcome === null) taken = { answer: failure(`The build did not finish in ${limitOf(run.kind) / 60_000} minutes.`) }
    else if ('fault' in outcome) {
      const verdict = oneLine(outcome.fault)
      taken = { answer: { ...failure(verdict), problems: [{ message: verdict, severity: 'error', code: READS_CODE }] } }
    } else if ('error' in outcome) taken = { answer: failure(oneLine(said(outcome.error))) }
    else taken = this.answerOf(run, outcome.answer, card)
    const { answer, counts = countsOf(answer.problems ?? []) } = taken
    const { sources = {}, shared = {}, skipped = [] } = run.read ?? {}
    this.printed = answer.output
    // Against the item's record before this one, whatever its status. Of sources that were never read, nothing is said.
    const before = this.deps.records.newest(this.id)
    const changed = before && run.read ? changedBetween(before, run.read) : {}
    // Only of sources that are the ones written back: what else was written since is not what that build had. Go back
    // writes no shared file, so a shared file that is not as that build had it leaves the build with no `backTo` too.
    // The same of a change the person made in a toolkit's panel, which has no `to`.
    const { wentBack, read } = run
    const theirs = wentBack !== undefined && read !== undefined && sameSources(wentBack.sources, read.sources) && sameSources(wentBack.shared, read.shared)
    const backTo = theirs ? wentBack.to : undefined
    const record: BuildRecord = {
      item: this.id,
      number: run.number,
      status: answer.ok ? 'ok' : 'failed',
      startedAt: run.startedAt,
      endedAt: new Date().toISOString(),
      verdict: answer.verdict,
      problems: answer.problems ?? [],
      sources,
      ...(Object.keys(shared).length === 0 ? {} : { shared }),
      kept: run.out !== undefined,
      counts,
      ...(skipped.length > 0 ? { skipped } : {}),
      ...(answer.scene === undefined ? {} : { scene: answer.scene }),
      ...(answer.alternates === undefined ? {} : { alternates: answer.alternates }),
      ...(answer.data === undefined ? {} : { data: answer.data }),
      ...(typeof answer.card === 'string' ? { card: answer.card } : {}),
      ...(backTo === undefined ? {} : { backTo }),
      cause: causeOfRun(run, theirs),
      ...changed,
      ...(Object.keys(run.reads).length === 0 ? {} : { reads: readNumbers(run.reads) })
    }
    this.deps.records.add(record, run.out === undefined ? undefined : run.item.toolkit, run.version, run.where)
    this.deps.landed(record)
    return true
  }

  /** Tells of the state when it is another than the last one told. */
  private tell(): void {
    const state = this.state()
    // What is on its way too: how the item stands, as a toolkit is told it, may change while the state does not.
    const words = JSON.stringify([state, this.underWay()])
    if (words === this.told) return
    this.told = words
    this.deps.changed(state)
    // After the words are held: items that read each other ask this of one another until nothing changes.
    this.deps.moved(this.id)
  }
}
