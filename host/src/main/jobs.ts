// The long jobs of items: work a toolkit runs for as long as it takes, one at a time for an item. A job is no build: no
// change to a source starts one, no build waits for it and it holds no turn. It is shown with Cancel, and its signal
// also aborts when its toolkit is released or switched off in the project, its item leaves the project, the project is
// closed or the app ends. One that does not heed its signal is given up on. How each ended is told to the next prompt, once. All of it is held in memory,
// by project, for the run of the app.

import type { BuildProblem, JobEnd, MainHost } from '@molda/sdk'
import { APP_TITLE, toolName } from '../shared/app'
import { problemLines } from '../shared/builds'
import type { JobState } from '../shared/jobs'
import { said } from '../shared/within'
import { cutProblem, MOST_PROBLEMS, oneLine, problemShape, readPlaces } from './builds/answer'
import { MOST_ACTION_LINES, saidLines } from './toolkits/readiness'

export const MOST_JOB_LINES = MOST_ACTION_LINES
/** How long a job whose signal has aborted is given to end. */
export const JOB_GIVE_UP_MS = 10_000
/** The most characters of the jobs' lines of a prompt. */
export const JOBS_LIMIT = 1500
/** The most ended jobs a prompt names. */
const MOST_TOLD = 5
const LABEL_LIMIT = 80
/** The most characters of a verdict and of a problem in a prompt; the `jobs` tool says them whole. */
const TOLD_VERDICT_LIMIT = 300
const TOLD_PROBLEM_LIMIT = 200

export type JobWork = Parameters<MainHost['jobs']['run']>[2]
type JobSpec = Parameters<MainHost['jobs']['run']>[1]

export interface EndedJob {
  item: string
  label: string
  startedAt: string
  endedAt: string
  verdict: string
  problems: BuildProblem[]
}

/** A problem of a job: a build's, but that a part of it which cannot be read is left out and the rest kept. */
const problem = problemShape.extend({
  code: problemShape.shape.code.catch(undefined),
  ref: problemShape.shape.ref.catch(undefined),
  at: problemShape.shape.at.catch(undefined)
})

/** Of what a job answered, the problems that can be read, cut as a build's are. */
const problemsOf = (value: unknown): BuildProblem[] =>
  (Array.isArray(value) ? value : []).slice(0, MOST_PROBLEMS).flatMap((one) => {
    const read = problem.safeParse(one)
    return read.success ? [cutProblem(read.data)] : []
  })

const cut = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)

interface Job {
  owner: string
  projectId: string
  item: string
  label: string
  startedAt: string
  lines: string[]
  controller: AbortController
  /** Settles once it has ended or been given up on. */
  ended: Promise<void>
}

/** What came of a job's work: what it answered, what it threw, or that it was given up on. */
type Outcome = { answer: unknown } | { error: unknown } | { gaveUp: true }

export interface JobsOptions {
  log?(owner: string, message: string): void
}

export class Jobs {
  /** The jobs that run, by `<project id> <item>`, in the order they started. */
  private readonly active = new Map<string, Job>()
  /** By project: the last ended job of each item, the one that ended last at the end. */
  private readonly ends = new Map<string, Map<string, EndedJob>>()
  /** By project: what ended and no prompt has been told, oldest first, and how many older ones. */
  private readonly untold = new Map<string, { jobs: EndedJob[]; more: number }>()
  private readonly listeners = new Set<(projectId: string) => void>()
  private closed = false

  constructor(private readonly opts: JobsOptions = {}) {}

  /**
   * Starts `fn` as the job of the item, which must have none: rejects, in words, for one that is not started. One that
   * is has the item before this returns, and is answered with `done`: what `fn` answered, or a rejection with what it
   * threw, or when it was given up on. Who asks sees to it that the project is open and has the item.
   */
  async run(owner: string, projectId: string, spec: JobSpec, fn: JobWork): Promise<{ done: Promise<JobEnd> }> {
    const { item } = spec
    const label = typeof spec.label === 'string' ? oneLine(spec.label).slice(0, LABEL_LIMIT) : ''
    if (label === '') throw new Error('a job has a label')
    if (this.closed) throw new Error(`${APP_TITLE} is quitting: no job starts.`)
    const key = `${projectId} ${item}`
    const running = this.active.get(key)
    if (running) throw new Error(`${item} is already running ${running.label}.`)

    let over!: () => void
    const job: Job = {
      owner,
      projectId,
      item,
      label,
      startedAt: new Date().toISOString(),
      lines: [],
      controller: new AbortController(),
      ended: new Promise((resolve) => (over = resolve))
    }
    this.active.set(key, job)
    // Told of only once its signal is listened to: whoever hears of it may cancel it at once.
    const work = this.outcomeOf(key, job, fn)
    this.changed(projectId)
    const done = this.end(key, job, work, over)
    // How it ended is told to the next prompt whether the toolkit looks or not: one that does not is no failure.
    done.catch(() => {})
    return { done }
  }

  /** Sees a job to its end, and keeps how it ended. */
  private async end(key: string, job: Job, work: Promise<Outcome>, over: () => void): Promise<JobEnd> {
    const { owner, projectId, item, label } = job
    const outcome = await work
    this.active.delete(key)
    const { signal } = job.controller

    let verdict: string
    let problems: BuildProblem[] = []
    let thrown: { error: unknown } | null = null
    let answer: JobEnd | undefined
    if ('gaveUp' in outcome) {
      const seconds = JOB_GIVE_UP_MS / 1000
      verdict = `Cancelled. It did not stop in ${seconds} s.`
      thrown = { error: new Error(`${label} for ${item} did not stop in ${seconds} s.`) }
      this.log(owner, `its job ${JSON.stringify(label)} for ${item} did not stop in ${seconds} s: it is given up on`)
    } else if ('error' in outcome) {
      thrown = outcome
      verdict = signal.aborted ? 'Cancelled.' : oneLine(`It failed: ${said(outcome.error)}`)
      if (!signal.aborted) this.log(owner, `its job ${JSON.stringify(label)} for ${item} threw: ${oneLine(said(outcome.error))}`)
    } else {
      answer = outcome.answer as JobEnd
      if (typeof answer?.verdict === 'string') {
        const places = readPlaces(problemsOf(answer.problems))
        if ('problem' in places) {
          // As a build with such a place fails: nothing it answered is kept.
          verdict = `It ${places.problem}.`
          thrown = { error: new Error(`${label} for ${item} ${places.problem}.`) }
          this.log(owner, `its job ${JSON.stringify(label)} for ${item} ${places.problem}`)
        } else {
          verdict = oneLine(answer.verdict)
          problems = places.problems
        }
      } else {
        verdict = 'It gave no verdict.'
        thrown = { error: new Error(`${label} for ${item} gave no verdict.`) }
      }
    }
    this.keep(projectId, { item, label, startedAt: job.startedAt, endedAt: new Date().toISOString(), verdict, problems })
    over()
    this.changed(projectId)
    if (thrown) throw thrown.error
    return answer!
  }

  /** It does not reject. A job whose signal aborts has `JOB_GIVE_UP_MS` to end from then. */
  private async outcomeOf(key: string, job: Job, fn: JobWork): Promise<Outcome> {
    const { signal } = job.controller
    let timer: ReturnType<typeof setTimeout> | undefined
    const givenUp = new Promise<Outcome>((resolve) => {
      signal.addEventListener('abort', () => (timer = setTimeout(() => resolve({ gaveUp: true }), JOB_GIVE_UP_MS)), { once: true })
    })
    const say = (text: string): void => {
      // Of one that has ended, nothing more is heard.
      if (this.active.get(key) !== job) return
      const lines = saidLines(text)
      if (lines.length === 0) return
      job.lines.push(...lines)
      job.lines.splice(0, job.lines.length - MOST_JOB_LINES)
      this.changed(job.projectId)
    }
    const work = (async () => fn(say, signal))().then(
      (answer): Outcome => ({ answer }),
      (error: unknown): Outcome => ({ error })
    )
    const outcome = await Promise.race([work, givenUp])
    clearTimeout(timer)
    return outcome
  }

  /** The job that runs on the item; null for none. A copy. */
  state(projectId: string, item: string): { label: string; startedAt: string; lines: string[] } | null {
    const job = this.active.get(`${projectId} ${item}`)
    return job ? { label: job.label, startedAt: job.startedAt, lines: [...job.lines] } : null
  }

  /** The jobs of the project that run, oldest first. */
  running(projectId: string): JobState[] {
    return this.of(projectId).map(({ item, label, startedAt, lines, controller }) => ({
      item,
      label,
      startedAt,
      line: lines.at(-1) ?? null,
      cancelling: controller.signal.aborted
    }))
  }

  /** The last ended job of each item of the project, the one that ended last first. */
  last(projectId: string): EndedJob[] {
    return structuredClone([...(this.ends.get(projectId)?.values() ?? [])].reverse())
  }

  /**
   * The lines of a prompt about what ended since the last one, which are then told; '' for none. Of more than fit, the
   * newest are said and the others counted.
   */
  takeLines(projectId: string): string {
    const untold = this.untold.get(projectId)
    if (!untold) return ''
    this.untold.delete(projectId)
    const said: string[] = []
    let more = untold.more
    // Room is kept for the line that counts the others.
    let room = JOBS_LIMIT - 60
    for (const [i, { label, item, verdict, problems }] of [...untold.jobs].reverse().entries()) {
      const block = [`${label} for ${item} ended: ${cut(verdict, TOLD_VERDICT_LIMIT)}`, ...problemLines(problems, TOLD_PROBLEM_LIMIT)].join('\n')
      if (block.length + 1 > room) {
        more += untold.jobs.length - i
        break
      }
      room -= block.length + 1
      said.unshift(block)
    }
    if (more > 0) said.push(`and ${more} more ${more === 1 ? 'job' : 'jobs'} ended: call ${toolName('jobs')}`)
    return said.join('\n')
  }

  /** Aborts the signal of the job that runs on the item, if one does. */
  cancel(projectId: string, item: string): void {
    this.abort((job) => job.projectId === projectId && job.item === item)
  }

  /** Of the jobs a toolkit runs, as it is released. */
  cancelOwner(owner: string): void {
    this.abort((job) => job.owner === owner)
  }

  cancelProject(projectId: string): void {
    this.abort((job) => job.projectId === projectId)
  }

  /** Of the toolkits switched off in the project: `on` says whether one is on still. */
  keepOwners(projectId: string, on: (owner: string) => boolean): void {
    this.abort((job) => job.projectId === projectId && !on(job.owner))
  }

  /** Of the project's items that are its no more: `has` says whether it has one still. */
  keepItems(projectId: string, has: (item: string) => boolean): void {
    this.abort((job) => job.projectId === projectId && !has(job.item))
  }

  /** The app ends, by a quit or a failure: every signal aborts at once, and no job starts from now on. */
  close(): void {
    this.closed = true
    this.abort(() => true)
  }

  /** Resolves once the jobs whose signals have aborted have ended or been given up on; null when there is none. */
  ending(): Promise<unknown> | null {
    const under = [...this.active.values()].filter((job) => job.controller.signal.aborted).map((job) => job.ended)
    return under.length > 0 ? Promise.all(under) : null
  }

  /** Told of the project whose jobs have changed: one started, said something, was cancelled or ended. */
  onChange(fn: (projectId: string) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private of(projectId: string): Job[] {
    return [...this.active.values()].filter((job) => job.projectId === projectId)
  }

  private abort(which: (job: Job) => boolean): void {
    for (const job of [...this.active.values()]) {
      if (job.controller.signal.aborted || !which(job)) continue
      job.controller.abort()
      this.changed(job.projectId)
    }
  }

  private keep(projectId: string, ended: EndedJob): void {
    let ends = this.ends.get(projectId)
    if (!ends) this.ends.set(projectId, (ends = new Map()))
    ends.delete(ended.item)
    ends.set(ended.item, ended)
    const untold = this.untold.get(projectId) ?? { jobs: [], more: 0 }
    this.untold.set(projectId, untold)
    untold.jobs.push(ended)
    if (untold.jobs.length <= MOST_TOLD) return
    untold.jobs.shift()
    untold.more++
  }

  private changed(projectId: string): void {
    for (const listener of this.listeners) {
      try {
        listener(projectId)
      } catch (e) {
        // The job is as it is whatever a listener makes of it.
        console.error(e)
      }
    }
  }

  private log(owner: string, message: string): void {
    try {
      this.opts.log?.(owner, message)
    } catch (e) {
      console.error(e)
    }
  }
}
