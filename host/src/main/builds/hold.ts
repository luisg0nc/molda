// What a session hears of the builds: the lines a prompt carries, the hold of a turn that built something and left it
// running or failed, what a turn built, and the wait for what runs. A build of an item that nothing builds any more
// (deleted, or its toolkit switched off) is never waited for.

import type { BuildRecord } from '@molda/sdk'
import { toolName } from '../../shared/app'
import { blockedLine, longBuildLine, outcomeWords, problemLines } from '../../shared/builds'
import type { TurnBuild, TurnBuilds } from '../../shared/chat'
import type { HostBuilds } from '../hostDomain'
import type { Builds, UnderWay } from './index'

/** How long the Stop of a turn waits for the builds the turn started. */
export const HOLD_WAIT_MS = 15_000
/** How long the watcher is given to tell of what was written last, before what runs is looked at. */
export const WATCH_GRACE_MS = 200
/** How often what runs is looked at while it is waited for. */
const POLL_MS = 100
/** The most builds that ended, and the most that run, a prompt names. */
export const MOST_LINES = 5
/** The most characters of the builds' lines of a prompt: the longest there can be fit whole. */
export const BUILDS_LIMIT = 4800
/** The most characters of a long build's progress in a prompt; the `builds` tool says the whole line. */
const PROMPT_PROGRESS_LIMIT = 80
/** The most characters of one problem's line in a prompt; the `builds` tool says more of it. */
const PROBLEM_LIMIT = 200
/** The most cancelled builds a prompt names. */
const MOST_CANCELLED = 3
/** The most items a hold names, so that what it asks for is not cut off. */
const MOST_HELD = 3
/** The most characters of a verdict in a line; the `builds` tool says it whole. */
const VERDICT_LIMIT = 150

const keyOf = ({ item, number }: BuildRecord): string => `${item}#${number}`

type Heard = Pick<Builds, 'onRecord' | 'onCancel' | 'building' | 'underWay' | 'latest' | 'changedSince' | 'blocked'>

/** How many of an item's records are asked for first, to count a turn's; four times as many each time that is not enough. */
const FIRST_LOOK = 8

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A build that runs, as a prompt and the `builds` tool name it: a long one with how to wait for it. */
export const runningLine = (one: UnderWay, mostProgress?: number): string =>
  one.long && one.startedAt !== null
    ? longBuildLine({ ...one, startedAt: one.startedAt }, Date.now(), toolName('build_wait'), mostProgress)
    : `Building: ${one.item} #${one.number}`

const short = (verdict: string): string => (verdict.length > VERDICT_LIMIT ? `${verdict.slice(0, VERDICT_LIMIT - 1)}…` : verdict)

export class SessionBuilds implements HostBuilds {
  /** What ended since the last prompt: the newest few of one project, and how many older ones. */
  private ended: { projectId: string; records: BuildRecord[]; more: number } = { projectId: '', records: [], more: 0 }
  /** The items of one project a build of which has landed, in the order each first did. */
  private built: { projectId: string; items: Set<string> } = { projectId: '', items: new Set() }
  /** By project: when the turn at work began. */
  private readonly turns = new Map<string, number>()
  /** By project: the failed builds the turn at work has been held for, as `<item>#<number>`. */
  private readonly toldFailed = new Map<string, Set<string>>()

  /** By project and item: why the item was blocked when a prompt last said so. Said once, until the item is built. */
  private readonly toldBlocked = new Map<string, string>()

  /** By project and item: the number of a long build a turn was let go on, which still has no record. */
  private readonly letGo = new Map<string, number>()
  /**
   * The failed ones among those, as `<project>/<item>#<number>`: each holds the next Stop that looks, whichever turn
   * started it.
   */
  private readonly owed = new Set<string>()
  /** The builds the person cancelled since the last prompt of one project, the newest few. */
  private cancelled: { projectId: string; lines: string[] } = { projectId: '', lines: [] }

  constructor(private readonly builds: Heard) {
    builds.onCancel((projectId, item, number) => {
      this.letGo.delete(`${projectId}/${item}`)
      if (this.cancelled.projectId !== projectId) this.cancelled = { projectId, lines: [] }
      const line = `Build ${item} #${number} was cancelled by the person: it left no record, and is not built again until something it is built from changes.`
      this.cancelled.lines = [...this.cancelled.lines, line].slice(-MOST_CANCELLED)
    })
    builds.onRecord((projectId, record) => {
      this.toldBlocked.delete(`${projectId}/${record.item}`)
      if (this.letGo.get(`${projectId}/${record.item}`) === record.number) {
        this.letGo.delete(`${projectId}/${record.item}`)
        if (record.status === 'failed') this.owed.add(`${projectId}/${keyOf(record)}`)
      }
      if (this.built.projectId !== projectId) this.built = { projectId, items: new Set() }
      this.built.items.add(record.item)
      if (this.ended.projectId !== projectId) this.ended = { projectId, records: [], more: 0 }
      this.ended.records.push(record)
      if (this.ended.records.length <= MOST_LINES) return
      this.ended.records.shift()
      this.ended.more++
    })
  }

  turnBegins(projectId: string): void {
    this.turns.set(projectId, Date.now())
    this.toldFailed.delete(projectId)
  }

  /** What was built since then, an entry for each item, from its records; undefined for nothing. One still running has none. */
  turnBuilds(projectId: string, since: number): TurnBuilds | undefined {
    if (this.built.projectId !== projectId) return undefined
    const builds = [...this.built.items].flatMap((item) => this.builtSince(item, since) ?? [])
    return builds.length > 0 ? builds : undefined
  }

  private builtSince(item: string, since: number): TurnBuild | null {
    const before = (record: BuildRecord): boolean => Date.parse(record.startedAt) < since
    // Newest first. Enough of them reach back to the last one before the turn that drew something, or are all there are.
    let records: BuildRecord[]
    let shown: BuildRecord | undefined
    for (let most = 1; ; most = most === 1 ? FIRST_LOOK : most * 4) {
      records = this.builds.latest(item, most)
      // The first look is only whether the turn built the item at all, which is not so of most.
      if (!records[0] || before(records[0])) return null
      shown = records.find((record) => before(record) && record.status === 'ok')
      if (shown || records.length < most) break
    }
    const ran = records.filter((record) => !before(record))
    const drew = ran.find((record) => record.status === 'ok')
    return { item, count: ran.length, ...(shown ? { from: shown.number } : {}), ...(drew ? { to: drew.number } : {}) }
  }

  lines(projectId: string): string {
    const lines: string[] = []
    if (this.ended.projectId === projectId) {
      const { records, more } = this.ended
      lines.push(
        ...records.flatMap((record, i) => [
          `Build ${record.item} #${record.number} ${outcomeWords(record)}: ${short(record.verdict)}`,
          // The problems of the latest build to end, under it.
          ...(i === records.length - 1 ? problemLines(record.problems, PROBLEM_LIMIT) : [])
        ])
      )
      if (more > 0) lines.push(`and ${more} more: call ${toolName('builds')}`)
      this.ended = { projectId, records: [], more: 0 }
    }
    if (this.cancelled.projectId === projectId) {
      lines.push(...this.cancelled.lines)
      this.cancelled = { projectId, lines: [] }
    }
    const running = this.builds.underWay(projectId).filter((one) => one.startedAt !== null)
    lines.push(...running.slice(0, MOST_LINES).map((one) => runningLine(one, PROMPT_PROGRESS_LIMIT)))
    if (running.length > MOST_LINES) lines.push(`and ${running.length - MOST_LINES} more building: call ${toolName('builds')}`)
    return [...lines, ...this.blockedLines(projectId)].join('\n')
  }

  /** A line for each item that is blocked for a reason no prompt has said; the `builds` tool says them all. */
  private blockedLines(projectId: string): string[] {
    const news = this.builds.blocked(projectId).filter(({ item, words }) => this.toldBlocked.get(`${projectId}/${item}`) !== words)
    for (const { item, words } of news) this.toldBlocked.set(`${projectId}/${item}`, words)
    const lines = news.slice(0, MOST_LINES).map(blockedLine)
    return news.length > MOST_LINES ? [...lines, `and ${news.length - MOST_LINES} more not built: call ${toolName('builds')}`] : lines
  }

  /**
   * Waits for the builds the turn started, and says which still run when its time is up. Long ones are waited for as
   * long, and then let go: with only those running, the turn may end. With none running that holds it, says which
   * items the turn built last failed, with no source of theirs changed since, and which long builds it or an earlier
   * turn was let go on have failed. A failed build holds a turn once: the agent that stops again was told of it and
   * has answered.
   */
  async hold(id: string): Promise<string | null> {
    const since = this.turns.get(id)
    if (since === undefined || this.builds.building(id).length === 0) return null
    const until = Date.now() + HOLD_WAIT_MS
    await sleep(WATCH_GRACE_MS)
    for (;;) {
      const running = this.startedSince(id, since)
      const late = Date.now() >= until
      const holding = running.filter((one) => !one.long)
      if (late && holding.length > 0) return this.stillRunning(holding)
      if (!late && running.length > 0) {
        await sleep(Math.min(POLL_MS, until - Date.now()))
        continue
      }
      const failed = await this.failedSince(id, since)
      // One may have started while the sources were read.
      const left = this.startedSince(id, since)
      if (left.length > 0 && !(Date.now() >= until && left.every((one) => one.long))) continue
      for (const { item, number } of left) this.letGo.set(`${id}/${item}`, number)
      return this.holdFor(id, failed)
    }
  }

  /** What runs of the builds started since then; one not started yet will be. */
  private startedSince(projectId: string, since: number): UnderWay[] {
    return this.builds.underWay(projectId).filter(({ startedAt }) => startedAt === null || Date.parse(startedAt) >= since)
  }

  private stillRunning(running: UnderWay[]): string {
    const lines = running.slice(0, MOST_HELD).map(({ item, number }) => `A build of ${item} (#${number}) is running: call ${toolName('build_wait')}.`)
    if (running.length > MOST_HELD) lines.push(`And ${running.length - MOST_HELD} more are running.`)
    return lines.join('\n')
  }

  /** The words of a hold for these failed builds, which are told of from now on; null for none. */
  private holdFor(projectId: string, failed: BuildRecord[]): string | null {
    const told = this.toldFailed.get(projectId) ?? new Set<string>()
    this.toldFailed.set(projectId, told)
    for (const record of failed) {
      told.add(keyOf(record))
      this.owed.delete(`${projectId}/${keyOf(record)}`)
    }
    const lines = failed
      .slice(0, MOST_HELD)
      .map(({ item, number, verdict }) => `${item} #${number} failed: ${short(verdict).replace(/\.+$/, '')}. Fix it, or say why it stays failed.`)
    if (failed.length > MOST_HELD) lines.push(`And ${failed.length - MOST_HELD} more failed: call ${toolName('builds')}.`)
    return lines.join('\n') || null
  }

  /** The failed builds the turn has not been held for. */
  private async failedSince(projectId: string, since: number): Promise<BuildRecord[]> {
    const failed: BuildRecord[] = []
    for (const item of this.builds.building(projectId)) {
      const [last] = this.builds.latest(item)
      // A long one the agent was let go on counts, though an earlier turn started it.
      if (last?.status !== 'failed' || (Date.parse(last.startedAt) < since && !this.owed.has(`${projectId}/${keyOf(last)}`))) continue
      if (this.toldFailed.get(projectId)?.has(keyOf(last))) continue
      // A source changed since: its build says how the item stands now.
      if (await this.builds.changedSince(projectId, last)) continue
      failed.push(last)
    }
    return failed
  }
}

/**
 * Waits for the builds that run or are on their way, of one item or of all, for `ms` at most. Answers those that
 * ended while it waited, oldest first, and those that run still.
 */
export async function waitForBuilds(
  builds: Pick<Builds, 'onRecord' | 'underWay'>,
  projectId: string,
  { item, ms }: { item?: string; ms: number }
): Promise<{ ended: BuildRecord[]; running: UnderWay[] }> {
  const asked = (id: string): boolean => item === undefined || id === item
  const running = (): UnderWay[] => builds.underWay(projectId).filter((one) => asked(one.item))
  const ended: BuildRecord[] = []
  const stop = builds.onRecord((id, record) => {
    if (id === projectId && asked(record.item)) ended.push(record)
  })
  try {
    const until = Date.now() + ms
    await sleep(Math.min(WATCH_GRACE_MS, ms))
    while (running().length > 0 && Date.now() < until) await sleep(Math.min(POLL_MS, until - Date.now()))
    return { ended, running: running() }
  } finally {
    stop()
  }
}
