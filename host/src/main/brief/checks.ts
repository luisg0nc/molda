// Runs the checks of the brief's requirements, and keeps their verdicts. A link's check is the host's own, worked from
// the features the two kinds say of the refs (`linkChecks.ts`); an item's is its toolkit's. The host picks the build
// each is read from: the item's newest good one.
//
// Whatever stands in the way of an answer leaves a check `unchecked`, in words, never failing, with the last verdict
// that said anything beside it. A verdict is said and never holds a turn: this gives a Stop nothing.

import type { BuildRecord, CheckBuild, CheckResult, EntryCheck, Feature, Frame, ItemInfo, Ref, RequirementCheckDef, Verdict } from '@molda/sdk'
import { z } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { type Entry, NOT_CHECKED } from '../../shared/brief'
import type { ItemState } from '../../shared/items'
import { clearance, fitsInside, linesUp } from '../../shared/linkChecks'
import type { LinkState } from '../../shared/links'
import type { ProjectInfo } from '../../shared/project'
import { parseRef } from '../../shared/ref'
import { said, within } from '../../shared/within'
import type { Builds } from '../builds'
import { oneLine } from '../builds/answer'
import type { BriefStore } from './store'

/** After a change, before checks run. */
export const CHECK_SETTLE_MS = 300
/** How long a toolkit's requirement check is given. */
export const CHECK_TIMEOUT_MS = 20_000
/** The most checks of one project that are worked out at once: each may ask a toolkit for work. */
export const CHECKS_AT_ONCE = 4

const STILL_RUNNING = 'Not checked: still running'

export interface CheckerDeps {
  brief: Pick<BriefStore, 'list' | 'setVerdict'>
  links(project: ProjectInfo): Promise<LinkState[]>
  items(project: ProjectInfo): Promise<ItemState[]>
  /** An item as its toolkit is handed it; null for one `molda.json` does not list. */
  info(project: ProjectInfo, item: string): ItemInfo | null
  /** null for a kind with no `features`; throws with why. */
  features(project: ProjectInfo, ref: Ref, build: CheckBuild, signal: AbortSignal): Promise<Feature[] | null>
  toolkitCheck(toolkit: string, check: string): RequirementCheckDef | undefined
  /** Whether the item's kind carries its refs to new builds (`main/carry.ts`). */
  carries?(project: ProjectInfo, item: string): boolean
  /** The newest good build and its folder; null for none, or a folder that is gone. */
  latestGood(project: ProjectInfo, item: string): CheckBuild | null
  switchedOn(projectId: string): ReadonlySet<string>
  toolkitName(id: string): string
}

/** The item's newest good build and its folder, by the builds of the open project (`CheckerDeps.latestGood`). */
export function newestGood(builds: Pick<Builds, 'latest' | 'out'>, item: string): CheckBuild | null {
  const good = builds.latest(item, Number.MAX_SAFE_INTEGER).find((record: BuildRecord) => record.status === 'ok')
  const out = good ? builds.out(item, good.number) : null
  return good && out !== null ? { number: good.number, out } : null
}

/** What a run has been asked for. */
interface Wanted {
  all: boolean
  items: Set<string>
  entries: Set<string>
}

/** What is held of one project, until it is closed. */
interface Held {
  project: ProjectInfo
  /** The runs, one at a time. */
  line: Promise<void>
  /** Aborted at the close. */
  stop: AbortController
  timer?: NodeJS.Timeout
  /** What `soon` was asked for that no run has taken yet. */
  wanted: Wanted | null
}

/** What one run reads once, however many checks ask. */
interface Looked {
  items: ItemState[]
  links: LinkState[]
  builds: Map<string, CheckBuild | null>
  features: Map<Ref, Promise<Feature[] | null>>
}

/** What a check came to, before it is a verdict. */
type Found = CheckResult & { builds?: Record<string, number> }
/** A requirement that is checked. */
type Checked = Entry & { check: EntryCheck }

/** Why a check gives no answer, as what follows "Not checked: ". */
class Unchecked extends Error {}
const not = (why: string): never => {
  throw new Unchecked(why)
}
const unchecked = (why: string): Found => ({ state: 'unchecked', words: `Not checked: ${why}` })

const answerShape = z.object({ state: z.enum(['passing', 'failing', 'unchecked']), words: z.string(), value: z.number().optional() })

const itemOf = (ref: Ref): string => parseRef(ref)?.item ?? ref

/** The ids of the items a check is about: those it reads, and the ends of the link it is on. */
function about({ scope, check }: Checked, links: LinkState[]): string[] {
  if (check.test === 'toolkit') return scope.on === 'item' ? [scope.item] : []
  const link = scope.on === 'link' ? links.find((one) => one.id === scope.link) : undefined
  return [itemOf(check.a), itemOf(check.b), ...(link ? [link.a, link.b] : [])]
}

const sameBuilds = (a: Record<string, number> = {}, b: Record<string, number> = {}): boolean => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/** The verdict that follows `held` for what was found; `held` itself when it says no other thing. */
function verdictAfter(held: Verdict, { state, words, value, builds }: Found): Verdict {
  if (held.state === state && held.words === words && sameBuilds(held.builds, builds)) return held
  const { last: before, ...was } = held
  // An unchecked verdict keeps the last one that said something.
  const last = state !== 'unchecked' ? undefined : was.state === 'unchecked' ? before : was
  return {
    state,
    words,
    ...(value === undefined ? {} : { value }),
    checkedAt: new Date().toISOString(),
    ...(builds ? { builds } : {}),
    ...(last ? { last } : {})
  }
}

const checkedEntries = (entries: Entry[]): Checked[] => entries.filter((entry): entry is Checked => entry.check !== undefined)

/** Does `work` on each, at most `most` at once, in their order. */
async function eachOf<T>(all: T[], most: number, work: (one: T) => Promise<void>): Promise<void> {
  const left = [...all]
  const worker = async (): Promise<void> => {
    for (let one = left.shift(); one !== undefined; one = left.shift()) await work(one)
  }
  await Promise.all(Array.from({ length: Math.min(most, all.length) }, worker))
}

export class Checker {
  /** By project id. */
  private readonly held = new Map<string, Held>()
  /** The projects that were closed and not opened since: nothing is run, or held, for one of them. */
  private readonly closed = new Set<string>()

  constructor(private readonly deps: CheckerDeps) {}

  /** A project that is opened: one that was closed is checked again from here on. */
  open(projectId: string): void {
    this.closed.delete(projectId)
  }

  /**
   * After `CHECK_SETTLE_MS`, one run at a time for a project; what changed meanwhile runs after. About an item: the
   * checks that read it, and those of its links. About an entry: that one. About neither: all.
   */
  soon(project: ProjectInfo, what: { item?: string; entry?: string } = {}): void {
    if (this.closed.has(project.id)) return
    const held = this.of(project)
    const wanted = (held.wanted ??= { all: false, items: new Set(), entries: new Set() })
    if (what.item !== undefined) wanted.items.add(what.item)
    if (what.entry !== undefined) wanted.entries.add(what.entry)
    if (what.item === undefined && what.entry === undefined) wanted.all = true
    // From the first change of them, so that changes that keep coming do not keep the checks from running.
    held.timer ??= setTimeout(() => {
      held.timer = undefined
      void this.queued(held, async () => {
        // Taken as the run starts: what is asked for while one is under way is gathered for the next.
        const taken = held.wanted
        held.wanted = null
        if (!taken) return
        await this.pass(held, (entry, links) => taken.all || taken.entries.has(entry.id) || about(entry, links).some((item) => taken.items.has(item)), new Map())
      })
    }, CHECK_SETTLE_MS)
  }

  /**
   * Now, and answers when done or at `ms`, with the verdict of each check that was run; one that has not ended by then
   * is answered as still running, and its verdict is kept when it ends.
   */
  async run(project: ProjectInfo, { entry, ms }: { entry?: string; ms?: number } = {}): Promise<Array<{ id: string; verdict: Verdict }>> {
    if (this.closed.has(project.id)) return []
    const held = this.of(project)
    const asked = checkedEntries(this.deps.brief.list(project.id)).flatMap((one) => (entry === undefined || one.id === entry ? [one.id] : []))
    const verdicts = new Map<string, Verdict>()
    const done = this.queued(held, () => this.pass(held, (one) => entry === undefined || one.id === entry, verdicts))
    const ended = ms === undefined ? await done.then(() => true) : (await within(done, ms)) !== null
    const running = (): Verdict => ({ state: 'unchecked', words: STILL_RUNNING, checkedAt: new Date().toISOString() })
    return asked.flatMap((id) => {
      const verdict = verdicts.get(id) ?? (ended ? undefined : running())
      return verdict ? [{ id, verdict }] : []
    })
  }

  /** Resolves once the runs under way or queued of a project are over; what `soon` has not started yet is not one. */
  settled(projectId: string): Promise<void> {
    return this.held.get(projectId)?.line ?? Promise.resolve()
  }

  /** Aborts what runs of a project that is closed, and runs nothing more of it, asked before or after, until `open`. */
  close(projectId: string): void {
    this.closed.add(projectId)
    const held = this.held.get(projectId)
    if (!held) return
    this.held.delete(projectId)
    clearTimeout(held.timer)
    held.stop.abort()
  }

  private of(project: ProjectInfo): Held {
    let held = this.held.get(project.id)
    if (!held) this.held.set(project.id, (held = { project: { ...project }, line: Promise.resolve(), stop: new AbortController(), wanted: null }))
    return held
  }

  /** Runs after what was queued before it. It does not reject. */
  private queued(held: Held, work: () => Promise<void>): Promise<void> {
    return (held.line = held.line.then(work).catch((e: unknown) => console.error(`the checks of ${held.project.name} did not run: ${said(e)}`)))
  }

  /** One run, over the checks `pick` takes. `verdicts` is filled with what each comes to, as it does. */
  private async pass(held: Held, pick: (entry: Checked, links: LinkState[]) => boolean, verdicts: Map<string, Verdict>): Promise<void> {
    const { project, stop } = held
    if (stop.signal.aborted) return
    const all = checkedEntries(this.deps.brief.list(project.id))
    if (!all.length) return
    const links = await this.deps.links(project)
    const looked: Looked = { items: await this.deps.items(project), links, builds: new Map(), features: new Map() }
    const picked = all.filter((entry) => pick(entry, links))
    await eachOf(picked, CHECKS_AT_ONCE, async (entry) => {
      if (stop.signal.aborted) return
      const found = await this.answer(held, looked, entry).catch((e: unknown) => unchecked(said(e)))
      if (stop.signal.aborted) return
      await this.keep(project, entry, found, verdicts)
    })
  }

  /** Keeps what a check came to, unless its entry has gone or has another check by now: that is another run's. */
  private async keep(project: ProjectInfo, entry: Checked, found: Found, verdicts: Map<string, Verdict>): Promise<void> {
    const now = this.deps.brief.list(project.id).find((one) => one.id === entry.id)
    if (!now || JSON.stringify(now.check) !== JSON.stringify(entry.check)) return
    const before = now.verdict ?? NOT_CHECKED
    const verdict = verdictAfter(before, found)
    verdicts.set(entry.id, verdict)
    if (verdict === before) return
    try {
      await this.deps.brief.setVerdict(project.id, entry.id, verdict)
    } catch (e) {
      console.error(`the verdict of ${entry.id} was not kept: ${said(e)}`)
    }
  }

  private async answer(held: Held, looked: Looked, entry: Checked): Promise<Found> {
    const { check, lost, unnamed } = entry
    // Whatever else stands in the way: what the check names is not there to be read until it is changed.
    if (lost) return unchecked(`${lost.ref} of #${lost.from} has no like in #${lost.to}`)
    if (unnamed !== undefined) return unchecked(`${unnamed} was named before this folder came into ${APP_TITLE}: name it again`)
    if (check.test === 'toolkit') return this.ofToolkit(held, looked, entry, check)
    const { project, stop } = held
    const { scope } = entry
    const refs = [check.a, check.b]
    // Each is looked at for both sides before the next, so that no kind is asked for a check that cannot be made.
    const states = refs.map((ref) => this.itemThere(looked, itemOf(ref)))
    if (scope.on === 'link' && !looked.links.some((link) => link.id === scope.link)) not(`the link ${scope.link} is not in this project`)
    for (const state of states) this.usable(project, state, state.toolkit)
    const builds = states.map((state) => this.goodBuild(project, looked, state.id))
    states.forEach((state, side) => this.carriedTo(project, entry, state.id, builds[side].number))
    const frames = states.map(({ id, frame, drawsNothing }): Frame => frame ?? not(drawsNothing ? `${id} draws nothing, so it has no place in the Assembly` : `${id} is not placed in the Assembly yet`))
    const placed = async (side: number) => {
      const ref = refs[side]
      let asked = looked.features.get(ref)
      if (!asked) looked.features.set(ref, (asked = this.deps.features(project, ref, { ...builds[side] }, stop.signal)))
      const features = (await asked) ?? not(`${this.deps.toolkitName(states[side].toolkit)} says no features of ${states[side].id}`)
      return { ref, features, frame: frames[side] }
    }
    const work = check.test === 'lines-up' ? linesUp : check.test === 'fits-inside' ? fitsInside : clearance
    // One after the other: a kind that is slow or fails is the only one waited for.
    const result = work(await placed(0), await placed(1), check.mm)
    return { ...result, builds: Object.fromEntries(states.map((state, side) => [state.id, builds[side].number])) }
  }

  private async ofToolkit(held: Held, looked: Looked, entry: Checked, check: Extract<EntryCheck, { test: 'toolkit' }>): Promise<Found> {
    const { scope } = entry
    const { project, stop } = held
    if (scope.on !== 'item') return unchecked("a toolkit's check is of an item's requirement")
    const state = this.itemThere(looked, scope.item)
    this.usable(project, state, check.toolkit)
    const name = this.deps.toolkitName(check.toolkit)
    const none = (): never => not(`${name} has no check ${JSON.stringify(check.check)} for ${state.id}`)
    const def = (state.toolkit === check.toolkit ? this.deps.toolkitCheck(check.toolkit, check.check) : undefined) ?? none()
    if (def.kind !== state.kind) none()
    // It takes no other param than its input names, as a tool takes no other argument.
    const params = await z.strictObject(def.input).safeParseAsync(structuredClone(check.params))
    if (!params.success) {
      const [{ path, message }] = params.error.issues
      not(`its params no longer fit: ${path.length ? `${path.join('.')}: ` : ''}${message}`)
    }
    const build = this.goodBuild(project, looked, state.id)
    this.carriedTo(project, entry, state.id, build.number)
    const item = this.deps.info(project, state.id) ?? not(`${state.id} is not in this project`)

    const timed = new AbortController()
    const abort = (): void => timed.abort()
    stop.signal.addEventListener('abort', abort, { once: true })
    let done: { value: unknown } | null
    try {
      const gone = new Promise<never>((_done, fail) => timed.signal.addEventListener('abort', () => fail(new Error('the check was cancelled')), { once: true }))
      const run = (async () => def.run(item, params.data!, { project: { ...project }, build: { ...build }, signal: timed.signal }))()
      done = await within(Promise.race([run, gone]), CHECK_TIMEOUT_MS)
    } catch (e) {
      return not(`${name} could not check it: ${said(e)}`)
    } finally {
      stop.signal.removeEventListener('abort', abort)
    }
    if (!done) {
      timed.abort()
      not(`${name} did not answer in ${CHECK_TIMEOUT_MS / 1000} s`)
    }
    const read = answerShape.safeParse(done!.value)
    const words = read.success ? oneLine(read.data.words) : ''
    if (!read.success || !words) return unchecked(`${name} gave no answer ${APP_TITLE} could read`)
    const { state: came, value } = read.data
    return { state: came, words, ...(value === undefined ? {} : { value }), builds: { [state.id]: build.number } }
  }

  /** The item, if it is in the project: listed, and with a folder that is there. */
  private itemThere(looked: Looked, id: string): ItemState {
    const state = looked.items.find((one) => one.id === id)
    return state && state.state !== 'folder-missing' ? state : not(`${id} is not in this project`)
  }

  /** Whether the toolkit can be asked about the item. */
  private usable(project: ProjectInfo, state: ItemState, toolkit: string): void {
    const own = state.toolkit === toolkit ? state.state : 'ready'
    const name = this.deps.toolkitName(toolkit)
    if (own === 'toolkit-missing') not(`${name} is not loaded`)
    if (own === 'toolkit-failed') not(`${name} did not load`)
    if (own === 'toolkit-off' || !this.deps.switchedOn(project.id).has(toolkit)) not(`${name} is switched off in this project`)
  }

  /**
   * A ref of an earlier build is not read in a later one before it is carried there: it may name another thing in it. A
   * kind with no `carry` has its refs read as they are.
   */
  private carriedTo(project: ProjectInfo, { of }: Checked, item: string, build: number): void {
    const behind = Object.entries(of ?? {}).find(([ref, from]) => itemOf(ref) === item && from < build)
    if (behind && this.deps.carries?.(project, item)) not(`${behind[0]} of #${behind[1]} is not carried to #${build} yet`)
  }

  /** The build a run reads of an item, picked once. */
  private goodBuild(project: ProjectInfo, looked: Looked, item: string): CheckBuild {
    let build = looked.builds.get(item)
    if (build === undefined) looked.builds.set(item, (build = this.deps.latestGood(project, item)))
    return build ?? not(`${item} has no good build yet`)
  }
}
