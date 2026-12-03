// Claude's asks as questions of the brief. Each question of an `AskUserQuestion` is an entry, which the chat's card
// answers or a list does, whichever reaches main first. Which entries are of which ask that still waits is held in
// memory only: an ask ends with its session, and its question stays in the brief for whoever answers it later.

import type { EntryScope } from '@molda/sdk'
import { MAX_ENTRY_TEXT } from '../../shared/brief'
import type { AnswerResult } from '../../shared/bridge'
import type { ProjectInfo } from '../../shared/project'
import { said } from '../../shared/within'
import type { Notices } from '../notices'
import { idOf, projectOf } from '../project'
import type { Sessions } from '../sessions/manager'
import type { AgentAsk } from '../sessions/transport'
import type { answerElsewhere, BriefStore } from './store'

const ASK_TOOL = 'AskUserQuestion'
const DECLINED = 'Declined in the chat'

type Scopes = { items: ReadonlySet<string>; links: ReadonlySet<string> }

export type { AnswerResult }

export interface QuestionsDeps {
  brief: BriefStore
  sessions: Pick<Sessions, 'answer' | 'turnNow'>
  /** The open project of this id. */
  projectOf(projectId: string): ProjectInfo | undefined
  /** The folder of the project that is open. */
  openDir(): string | null
  scopes(project: ProjectInfo): Scopes
  /** What `answerElsewhere` tells the person through. */
  notices: Pick<Notices, 'notify'>
  answerElsewhere: typeof answerElsewhere
}

/**
 * What a question is on: the item or link whose id and a colon begin its text; else the one its header is the id of (a
 * header is a chip of a few characters, so this is the lesser way); else the project.
 */
export function scopeOfQuestion(question: string, header: unknown, { items, links }: Scopes): EntryScope {
  for (const id of [/^([a-z0-9-]+):/.exec(question)?.[1], header]) {
    if (typeof id !== 'string') continue
    if (items.has(id)) return { on: 'item', item: id }
    if (links.has(id)) return { on: 'link', link: id }
  }
  return { on: 'project' }
}

/** An ask that waits. */
interface Live {
  sessionId: string
  requestId: string
  projectId: string
  /** The texts of all its questions, which its answers are named by. */
  texts: string[]
  /** Those that are entries of the brief. */
  entries: Array<{ id: string; text: string }>
  /** The answers given in a list, by question text. */
  held: Map<string, string>
  /** The agent was sent them: it is answered once. */
  sent: boolean
}

const keyOf = (sessionId: string, requestId: string): string => JSON.stringify([sessionId, requestId])
const fields = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})
const log = (e: unknown): void => console.error(e)

export class Questions {
  private readonly live = new Map<string, Live>()

  constructor(private readonly deps: QuestionsDeps) {}

  /** The agent asks: an `AskUserQuestion` makes an entry of each of its questions. One the brief cannot hold is logged and left out. */
  asked(sessionId: string, projectId: string, ask: AgentAsk): void {
    const list = fields(ask.input).questions
    if (ask.toolName !== ASK_TOOL || !Array.isArray(list)) return
    const live: Live = { sessionId, requestId: ask.requestId, projectId, texts: [], entries: [], held: new Map(), sent: false }
    this.live.set(keyOf(sessionId, ask.requestId), live)
    const project = this.deps.projectOf(projectId)
    const turn = this.deps.sessions.turnNow(projectId)
    for (const one of list) {
      const { question, header, options, multiSelect } = fields(one)
      if (typeof question !== 'string') continue
      live.texts.push(question)
      if (!project) continue
      try {
        const { entry, written } = this.deps.brief.put(
          projectId,
          {
            kind: 'question',
            scope: scopeOfQuestion(question, header, this.deps.scopes(project)),
            text: question,
            options: (Array.isArray(options) ? options : []).map((option) => fields(option).label as string),
            multi: multiSelect === true
          },
          { by: 'agent', ...(turn ? { turn } : {}) }
        )
        live.entries.push({ id: entry.id, text: question })
        written.catch(log)
      } catch (e) {
        console.error(`A question of Claude's is not in the brief: ${said(e)}`)
      }
    }
  }

  /** How an ask ended, and for one that was allowed the answers the agent got. */
  ended(sessionId: string, requestId: string, how: 'allowed' | 'denied' | 'cancelled', answers?: Record<string, string>): void {
    const key = keyOf(sessionId, requestId)
    const live = this.live.get(key)
    if (!live) return
    this.live.delete(key)
    // Cancelled: each stays as it is, and what a list answered is still to be told.
    if (how === 'cancelled') return
    const { brief } = this.deps
    const { projectId } = live
    const carried: string[] = []
    for (const { id, text } of live.entries) {
      const entry = brief.list(projectId).find((one) => one.id === id)
      if (!entry?.question) continue
      const { state, answer: given } = entry.question
      if (how === 'denied') {
        if (state === 'open') brief.drop(projectId, id, { by: 'person' }, DECLINED).catch(log)
        continue
      }
      const answer = answers?.[text]
      if (state === 'answered') {
        // One the agent got another answer to is told in the next prompt.
        if (answer === given) carried.push(id)
      } else if (state === 'open' && answer?.trim()) {
        const got = brief.answer(projectId, id, answer.slice(0, MAX_ENTRY_TEXT), 'chat', true)
        if ('refusal' in got) console.error(got.refusal)
        else got.written.catch(log)
      }
    }
    if (carried.length) brief.markTold(projectId, carried)
  }

  /** The answers a list has given to a request that still waits, by question text: what its card shows chosen, and what the agent is sent. */
  chosen(sessionId: string, requestId: string): Record<string, string> {
    return Object.fromEntries(this.live.get(keyOf(sessionId, requestId))?.held ?? [])
  }

  /** From any list: by the project's folder, open or not. */
  async answer(dir: string, entryId: string, answer: string): Promise<AnswerResult> {
    // The open one is answered before anything is awaited, so that what reaches main first wins.
    if (this.deps.openDir() === dir) return this.answerOpen(idOf(dir), entryId, answer)
    try {
      const project = await projectOf(dir)
      // It may have been opened meanwhile, or be the open one by another path.
      if (this.deps.openDir() === project.dir) return await this.answerOpen(project.id, entryId, answer)
      const got = await this.deps.answerElsewhere(project, entryId, answer, this.deps.notices)
      return 'refusal' in got ? { ok: false, refusal: got.refusal } : { ok: true, entry: got.entry }
    } catch (e) {
      return { ok: false, refusal: said(e) }
    }
  }

  private async answerOpen(projectId: string, entryId: string, answer: string): Promise<AnswerResult> {
    // Not told until the agent has it: an ask that is given up leaves it for the next prompt.
    const got = this.deps.brief.answer(projectId, entryId, answer, 'list', false)
    if ('refusal' in got) return { ok: false, refusal: got.refusal }
    const waiting = [...this.live.values()].flatMap((live) => {
      const entry = live.projectId === projectId ? live.entries.find((one) => one.id === entryId) : undefined
      return entry ? [{ live, text: entry.text }] : []
    })[0]
    if (waiting) {
      waiting.live.held.set(waiting.text, answer)
      this.send(waiting.live)
    }
    try {
      await got.written
    } catch (e) {
      waiting?.live.held.delete(waiting.text)
      return { ok: false, refusal: said(e) }
    }
    return { ok: true, entry: got.entry }
  }

  /** Answers the agent, once, when every question of its ask has an answer. */
  private send(live: Live): void {
    if (live.sent || !live.texts.every((text) => live.held.has(text))) return
    live.sent = true
    this.deps.sessions.answer(live.sessionId, live.requestId, { allow: true, updatedInput: { answers: Object.fromEntries(live.held) } })
  }
}
