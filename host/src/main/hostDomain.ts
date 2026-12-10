// What the host answers a session with: the lines it adds to a prompt of its own (its builds', its ended jobs' and its
// brief's among them), the hold it puts on a turn for a build, what a turn built, and the lines its toolkits add to a
// prompt. A part is a toolkit's code: one that throws or is slow is passed over and logged, and what any says is cut to
// a limit.

import type { SessionPart } from '@molda/sdk'
import type { TurnBuilds } from '../shared/chat'
import type { ProjectInfo } from '../shared/project'
import { capText } from './mcp/reply'
import { HOST } from './mcp/registry'
import type { PromptContext, SessionDomain } from './sessions/domain'
import { said, within } from '../shared/within'

/** The most characters of the host's own lines, which come first. */
export const HOST_LIMIT = 2000
/** The most characters of one toolkit's lines, and of the whole with the host's and the headings. */
export const PART_LIMIT = 2000
export const CONTEXT_LIMIT = 6000
/** The most characters of the reason a turn is held with. */
export const STOP_LIMIT = 1200
/** A turn is held back this many times at most. */
export const MOST_HOLDS = 2
/** The hook of a prompt has 5 s, and that of a Stop 25 s (`sessions/claude.ts`). */
export const CONTEXT_TIMEOUT_MS = 4_000
/** For the whole of a Stop's answer, which is the host's hold. */
export const STOP_TIMEOUT_MS = 20_000

/** The line of a prompt that says the view the person looks at; '' before the window has said. */
export const lookingLine = (view: string | null): string => (view === null ? '' : `Looking at: ${view}`)

/** What the host has to say of its builds, and the hold it puts on a turn for them (`builds/hold.ts`). */
export interface HostBuilds {
  /** A turn begins. */
  turnBegins(projectId: string): void
  /** The lines of a prompt, which are then said; '' for none. */
  lines(projectId: string): string
  /** Why the turn is not to end yet, once what can be waited for has been; null to let it. */
  hold(projectId: string): Promise<string | null>
  /** What was built since then (ms), by item; undefined for nothing. */
  turnBuilds(projectId: string, since: number): TurnBuilds | undefined
}

export interface HostDomainOptions {
  log?(id: string, message: string): void
  /** The ids of the toolkits switched on for the project's session; without it, or for undefined, every one is. */
  switchedOn?(projectId: string): ReadonlySet<string> | undefined
  /** What the host says of its own with each prompt; '' for nothing. */
  own?(project: ProjectInfo): string | Promise<string>
  builds?: HostBuilds
  /** The lines of a prompt about the times the person went back since the last one, which are then said; '' for none. */
  wentBack?(projectId: string): string
  /**
   * The lines of a prompt about the sources the person changed in toolkits' panels since the last one, which are then
   * said; '' for none (`sourceEdit.ts`).
   */
  edited?(projectId: string): string
  /** The lines of a prompt about the jobs that ended since the last one, which are then said; '' for none. */
  jobs?(projectId: string): string
  /**
   * Takes the marks that go with a prompt, with the line that says them, which has a limit of its own. It is asked
   * when all else the prompt is told is ready, and answers at once: what it takes, the prompt carries.
   */
  marks?(project: ProjectInfo): { text: string; ids: string[] }
  /**
   * The brief's line, which comes after the marks'; '' for nothing. It is asked as `marks` is, and what it says as
   * news, the prompt carries. It is a line of a prompt and no more: nothing of the brief holds a turn.
   */
  brief?(project: ProjectInfo): string
}

export class HostDomain implements SessionDomain {
  /** By toolkit id, in the order they were given: the order the toolkits were loaded in. */
  private readonly parts = new Map<string, { name: string; part: SessionPart }>()
  /** By project: the turn last held, by the prompt that began it, and how many times. */
  private readonly held = new Map<string, { turn: string; times: number }>()

  constructor(private readonly opts: HostDomainOptions = {}) {}

  set(id: string, name: string, part: SessionPart): void {
    this.parts.set(id, { name, part })
  }

  remove(id: string): void {
    this.parts.delete(id)
  }

  /** The parts of the toolkits switched on in the project: no other is asked. */
  private partsFor(project: ProjectInfo): Array<[string, { name: string; part: SessionPart }]> {
    const on = this.opts.switchedOn?.(project.id)
    return [...this.parts].filter(([id]) => on?.has(id) ?? true)
  }

  async promptContext(project: ProjectInfo, prompt: string, folded = false): Promise<PromptContext> {
    // A prompt that is not folded into the turn at work begins one: what the last was held no longer counts.
    if (!folded) {
      this.held.delete(project.id)
      this.fromBuilds(undefined, (builds) => builds.turnBegins(project.id))
    }
    const own = async (): Promise<string> => {
      if (!this.opts.own) return ''
      const lines = await this.ask(HOST, 'promptContext', async () => this.opts.own!({ ...project }), CONTEXT_TIMEOUT_MS)
      return capText(lines?.trim() ?? '', HOST_LIMIT)
    }
    const sections = await Promise.all([
      own(),
      ...this.partsFor(project).map(async ([id, { name, part }]) => {
        if (!part.promptContext) return ''
        const lines = await this.ask(id, 'promptContext', async () => part.promptContext!({ ...project }, prompt), CONTEXT_TIMEOUT_MS)
        return lines?.trim() ? `${name}:\n${capText(lines.trim(), PART_LIMIT)}` : ''
      })
    ])
    // All are taken only now: what is taken, the prompt carries.
    // That the person went back comes before the builds' lines, which may tell of the build it names.
    const back = this.takeWentBack(project.id)
    // So does a change the person made in a panel, which the agent may have read as it was before.
    const edited = this.takeEdited(project.id)
    const builds = this.fromBuilds('', (heard) => heard.lines(project.id))
    const jobs = this.takeJobs(project.id)
    const marks = this.takeMarks(project)
    // After the host's own lines, so that a cut of the whole never takes them.
    sections.splice(1, 0, back, edited, builds, jobs, marks.text, this.takeBrief(project))
    return { text: capText(sections.filter(Boolean).join('\n'), CONTEXT_LIMIT), sentMarkIds: marks.ids }
  }

  turnBuilds(project: ProjectInfo, since: number): TurnBuilds | undefined {
    return this.fromBuilds(undefined, (builds) => builds.turnBuilds(project.id, since))
  }

  /** What the builds answer; `none` with none to ask, or when asking fails. */
  private fromBuilds<T>(none: T, ask: (builds: HostBuilds) => T): T {
    try {
      return this.opts.builds ? ask(this.opts.builds) : none
    } catch (e) {
      this.log(HOST, `builds failed: ${said(e)}`)
      return none
    }
  }

  private takeWentBack(projectId: string): string {
    try {
      return this.opts.wentBack?.(projectId) ?? ''
    } catch (e) {
      this.log(HOST, `going back failed: ${said(e)}`)
      return ''
    }
  }

  private takeEdited(projectId: string): string {
    try {
      return capText(this.opts.edited?.(projectId) ?? '', HOST_LIMIT)
    } catch (e) {
      this.log(HOST, `the changes made in panels failed: ${said(e)}`)
      return ''
    }
  }

  private takeJobs(projectId: string): string {
    try {
      return this.opts.jobs?.(projectId) ?? ''
    } catch (e) {
      this.log(HOST, `jobs failed: ${said(e)}`)
      return ''
    }
  }

  private takeMarks(project: ProjectInfo): { text: string; ids: string[] } {
    try {
      return this.opts.marks?.({ ...project }) ?? { text: '', ids: [] }
    } catch (e) {
      this.log(HOST, `marks failed: ${said(e)}`)
      return { text: '', ids: [] }
    }
  }

  private takeBrief(project: ProjectInfo): string {
    try {
      return this.opts.brief?.({ ...project }) ?? ''
    } catch (e) {
      this.log(HOST, `brief failed: ${said(e)}`)
      return ''
    }
  }

  async stopAnswer(project: ProjectInfo, prompts: readonly string[]): Promise<{ decision: 'block'; reason: string } | null> {
    // A prompt folded into the turn adds to its prompts: the turn is the one its first began.
    const turn = prompts[0] ?? ''
    const times = (): number => {
      const last = this.held.get(project.id)
      return last?.turn === turn ? last.times : 0
    }
    const { builds } = this.opts
    if (!builds || times() >= MOST_HOLDS) return null
    const reason = await this.ask(HOST, 'stopHold', () => builds.hold(project.id), STOP_TIMEOUT_MS)
    if (!reason?.trim()) return null
    this.held.set(project.id, { turn, times: times() + 1 })
    return { decision: 'block', reason: capText(reason.trim(), STOP_LIMIT) }
  }

  /** What a part answered, as text; null, and a line in the log, for one that did not. */
  private async ask(id: string, what: string, work: () => Promise<unknown>, ms: number): Promise<string | null> {
    try {
      const done = await within(work(), ms)
      if (!done) this.log(id, `${what} did not answer in ${ms / 1000} s`)
      else if (typeof done.value === 'string') return done.value
      // A hold with nothing to say answers null.
      else if (done.value !== null && done.value !== undefined) this.log(id, `${what} gave something that is no text`)
    } catch (e) {
      this.log(id, `${what} failed: ${said(e)}`)
    }
    return null
  }

  private log(id: string, message: string): void {
    try {
      this.opts.log?.(id, message)
    } catch (e) {
      console.error(e)
    }
  }
}
