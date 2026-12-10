// Whether what each toolkit needs on this computer is there, as its check last said, and the actions its checks offer:
// one at a time for a toolkit, with the lines it says, and its checks run again once it ends.

import type { MainHost, ReadinessCheck } from '@molda/sdk'
import { type ActionLine, type ActionState, type CheckState, MOST_ACTION_LINES, type Readiness } from '../../shared/toolkits'
import { said, within } from '../../shared/within'

export { MOST_ACTION_LINES }
export const READINESS_TIMEOUT_MS = 20_000
/** The most characters kept of a line an action says. */
export const ACTION_LINE_LIMIT = 2000

export type Action = Parameters<MainHost['readiness']['onAction']>[1]

/** The lines of what an action, or a job (`jobs.ts`), says: each that is not empty, cut. */
export const saidLines = (text: string): string[] =>
  String(text)
    .split(/[\r\n]+/)
    .filter((line) => line !== '')
    .map((line) => line.slice(0, ACTION_LINE_LIMIT))

interface Acting {
  state: ActionState
  controller: AbortController
}

type Check = () => Promise<ReadinessCheck[]>

interface Entry {
  check: Check
  /** The ids of the checks that may fail. */
  optional: readonly string[]
  readiness: Readiness
  /** The run under way. */
  running?: Promise<Readiness>
  /** What of its answers has been logged as not holding. */
  told: Set<string>
}

/** A toolkit with no check needs nothing. */
const NEEDS_NOTHING = (): Readiness => ({ state: 'ready', checks: [] })

/** A check's button as the contract has it, or null. */
function buttonOf(value: unknown): ReadinessCheck['action'] | null {
  const { id, label } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  return typeof id === 'string' && typeof label === 'string' ? { id, label } : null
}

/** A check's `how` as the contract has it: a label, an intro and steps of words and commands; null for any other. */
function howOf(value: unknown): ReadinessCheck['how'] | null {
  const { label, intro, steps } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (typeof label !== 'string' || typeof intro !== 'string' || !Array.isArray(steps)) return null
  const kept: Array<{ words: string; commands: string }> = []
  for (const step of steps as unknown[]) {
    const { words, commands } = (typeof step === 'object' && step !== null ? step : {}) as Record<string, unknown>
    if (typeof words !== 'string' || typeof commands !== 'string') return null
    kept.push({ words, commands })
  }
  return { label, intro, steps: kept }
}

/** What a check answered, kept to what the contract has, so that it can be sent anywhere; null for anything else. */
function checksOf(answer: unknown): ReadinessCheck[] | null {
  if (!Array.isArray(answer)) return null
  const checks: ReadinessCheck[] = []
  for (const one of answer as unknown[]) {
    const { id, label, ok, found, fix, action, waitsFor, setup, how } = (typeof one === 'object' && one !== null ? one : {}) as Record<string, unknown>
    if (typeof id !== 'string' || typeof label !== 'string' || typeof ok !== 'boolean') return null
    const button = action === undefined ? undefined : buttonOf(action)
    if (button === null) return null
    checks.push({
      id, label, ok,
      ...(typeof found === 'string' ? { found } : {}),
      ...(typeof fix === 'string' ? { fix } : {}),
      ...(button ? { action: button } : {}),
      ...(typeof waitsFor === 'string' ? { waitsFor } : {}),
      ...(setup === true ? { setup } : {}),
      // A `how` that is not whole is left out: it is help, and the check stands without it.
      ...(how === undefined || howOf(how) === null ? {} : { how: howOf(how)! })
    })
  }
  return checks
}

const unanswered = (why: string): Readiness => ({ state: 'no-answer', checks: [{ id: 'check', label: why, ok: false }] })

export interface ReadinessOptions {
  log?(id: string, message: string): void
}

/** The checks with the optional ones marked, and after them one that failed for each optional id none of them has. */
function withOptional(checks: ReadinessCheck[], optional: readonly string[]): CheckState[] {
  const unanswered = optional.filter((id) => !checks.some((one) => one.id === id))
  return [
    ...checks.map((one): CheckState => (optional.includes(one.id) ? { ...one, optional: true } : one)),
    ...unanswered.map((id): CheckState => ({ id, label: `The check gave no answer for ${JSON.stringify(id)}`, ok: false, optional: true }))
  ]
}

/** What an answer may say that does not hold. Each is logged once for a toolkit. */
type Wrong = (what: 'waitsFor' | 'setup', why: string) => void

/**
 * The checks with `waitsFor` and `setup` left only where they hold, so that whoever reads them need ask nothing more:
 * `waitsFor` on a check that failed whose target is a check of the answer that failed too, with no way back to itself,
 * and `setup` on a check that failed and has a button.
 */
function held(checks: CheckState[], wrong: Wrong): CheckState[] {
  const next = (one: CheckState): CheckState | undefined => {
    if (one.ok || one.waitsFor === undefined) return undefined
    const target = checks.find((other) => other.id === one.waitsFor)
    return target && !target.ok ? target : undefined
  }
  const circles = (one: CheckState): boolean => {
    const seen = new Set<CheckState>()
    for (let at = next(one); at && !seen.has(at); at = next(at)) {
      if (at === one) return true
      seen.add(at)
    }
    return false
  }
  return checks.map((one): CheckState => {
    const { waitsFor, setup, ...kept } = one
    const named = `its check ${JSON.stringify(one.id)}`
    let waits = false
    if (!one.ok && waitsFor !== undefined) {
      if (!checks.some((other) => other.id === waitsFor)) {
        wrong('waitsFor', `${named} waits for ${JSON.stringify(waitsFor)}, which is no check of its answer: it is taken to wait for none`)
      } else if (circles(one)) wrong('waitsFor', `${named} waits in a circle: it is taken to wait for none`)
      else waits = next(one) !== undefined
    }
    const step = !one.ok && setup === true && one.action !== undefined
    if (!one.ok && setup && !step) wrong('setup', `${named} says setup and has no action: it is taken for an ordinary failure`)
    return { ...kept, ...(waits ? { waitsFor } : {}), ...(step ? { setup } : {}) }
  })
}

/** `failed` is told, once, why a run found no checks. */
async function ask(check: Check, optional: readonly string[], failed: (why: string) => void, wrong: Wrong): Promise<Readiness> {
  const noAnswer = (why: string, logged = why): Readiness => {
    failed(logged)
    return unanswered(why)
  }
  try {
    const done = await within((async () => check())(), READINESS_TIMEOUT_MS)
    if (!done) return noAnswer(`did not answer in ${READINESS_TIMEOUT_MS / 1000} s`)
    const checks = checksOf(done.value)
    if (!checks) return noAnswer('gave no list of checks')
    const found = held(withOptional(checks, [...new Set(optional)]), wrong)
    return { state: found.every((c) => c.ok || c.optional) ? 'ready' : 'needs', checks: found }
  } catch (e) {
    return noAnswer(said(e), `threw: ${said(e)}`)
  }
}

export class ReadinessBook {
  /** By toolkit id. */
  private readonly entries = new Map<string, Entry>()
  private readonly listeners = new Set<() => void>()
  /** What runs each action, by toolkit id and then the action's. */
  private readonly actions = new Map<string, Map<string, Action>>()
  /** Each toolkit's last action: the one under way, or what was said by the one that ended. */
  private readonly last = new Map<string, Acting>()
  private readonly lineListeners = new Set<(line: ActionLine) => void>()

  constructor(private readonly opts: ReadinessOptions = {}) {}

  /** One line, whatever was said. */
  private log(id: string, words: string): void {
    try {
      this.opts.log?.(id, words.replace(/\s*[\r\n]+\s*/g, ' '))
    } catch (e) {
      console.error(e)
    }
  }

  /** Told as each run starts and as it ends. What is set or removed is the loader's to tell. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  set(id: string, check: Check, optional: readonly string[] = []): void {
    this.entries.set(id, { check, optional: [...optional], readiness: { state: 'unknown', checks: [] }, told: new Set() })
  }

  remove(id: string): void {
    this.entries.delete(id)
    this.actions.delete(id)
    this.cancel(id)
    this.last.delete(id)
  }

  setAction(id: string, actionId: string, run: Action): void {
    let mine = this.actions.get(id)
    if (!mine) this.actions.set(id, (mine = new Map()))
    mine.set(actionId, run)
  }

  hasAction(id: string, actionId: string): boolean {
    return this.actions.get(id)?.has(actionId) ?? false
  }

  /** The toolkit's action under way, or its last one with what it said. A copy. */
  acting(id: string): ActionState | undefined {
    return structuredClone(this.last.get(id)?.state)
  }

  /** Told of each line an action says, as it says it. */
  onLine(cb: (line: ActionLine) => void): () => void {
    this.lineListeners.add(cb)
    return () => void this.lineListeners.delete(cb)
  }

  /** Starts an action, and nothing while one of the toolkit's runs. It throws for one that nothing was registered for. */
  act(id: string, actionId: string): void {
    if (this.last.get(id)?.state.running) return
    const run = this.actions.get(id)?.get(actionId)
    if (!run) throw new Error(`There is no action ${JSON.stringify(actionId)} to run.`)
    // Under the check that offers it: one that waits shows no button, so it comes after any that does not.
    const offering = this.entries.get(id)?.readiness.checks.filter((one) => one.action?.id === actionId) ?? []
    const check = (offering.find((one) => one.waitsFor === undefined) ?? offering[0])?.id ?? ''
    const mine: Acting = { state: { id: actionId, check, running: true, said: 0, lines: [] }, controller: new AbortController() }
    this.last.set(id, mine)
    this.changed()
    void this.see(id, mine, run)
  }

  /** Aborts the signal of the toolkit's action under way. It runs on until it ends of itself. */
  cancel(id: string): void {
    this.last.get(id)?.controller.abort()
  }

  cancelAll(): void {
    for (const id of this.last.keys()) this.cancel(id)
  }

  /** Sees an action to its end. It does not reject. */
  private async see(id: string, mine: Acting, run: Action): Promise<void> {
    const say = (text: string): void => {
      // Of one that has ended, or whose toolkit is gone, nothing more is heard.
      if (!mine.state.running || this.last.get(id) !== mine) return
      for (const one of saidLines(text)) this.heard(id, mine.state, one)
    }
    try {
      await run(say, mine.controller.signal)
    } catch (e) {
      if (mine.controller.signal.aborted) say('Cancelled.')
      else {
        say(`It failed: ${said(e)}`)
        this.log(id, `its action ${JSON.stringify(mine.state.id)} threw: ${said(e)}`)
      }
    }
    mine.state.running = false
    if (this.last.get(id) !== mine) return
    this.changed()
    // A run under way may have looked before the action was done.
    await this.runAgain(id)
  }

  /** A run that begins now: after the one under way, whose answer may be of how things stood before. It does not reject. */
  async runAgain(id: string): Promise<Readiness> {
    const under = this.entries.get(id)?.running
    if (under) await under
    return this.run(id)
  }

  private heard(id: string, state: ActionState, line: string): void {
    state.lines.push(line)
    if (state.lines.length > MOST_ACTION_LINES) state.lines.shift()
    const told: ActionLine = { id, actionId: state.id, line, n: ++state.said }
    for (const listener of this.lineListeners) {
      try {
        listener(told)
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** As it stands: `checking` while a run is under way, with what the run before it found. */
  get(id: string): Readiness {
    const entry = this.entries.get(id)
    return entry ? structuredClone(entry.readiness) : NEEDS_NOTHING()
  }

  /** Runs the check, or waits for the run under way. It does not reject. */
  run(id: string): Promise<Readiness> {
    const entry = this.entries.get(id)
    if (!entry) return Promise.resolve(NEEDS_NOTHING())
    if (entry.running) return entry.running
    entry.readiness = { ...entry.readiness, state: 'checking' }
    // An entry that has been removed meanwhile is written to still, and read by nobody.
    const wrong: Wrong = (what, why) => {
      if (entry.told.has(what)) return
      entry.told.add(what)
      this.log(id, why)
    }
    entry.running = ask(entry.check, entry.optional, (why) => this.log(id, `its readiness check ${why}`), wrong).then((found) => {
      entry.readiness = { ...found, at: new Date().toISOString() }
      delete entry.running
      this.changed()
      return structuredClone(entry.readiness)
    })
    const { running } = entry
    this.changed()
    return running
  }

  async runAll(): Promise<void> {
    await Promise.all([...this.entries.keys()].map((id) => this.run(id)))
  }
}
