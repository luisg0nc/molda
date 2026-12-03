import { readFile } from 'node:fs/promises'
import { type AgentChoice, type ChatModel, EFFORTS, isEffort, MODEL_ALIASES, MODEL_NAME } from '../../shared/chat'
import { writeFileAtomic } from '../atomic'

// The models a session can be started on, before it has said its own: the list the last chat's CLI offered (its
// `initialize`), kept in MOLDA's own user data (`models.json`, beside the folders opened lately), or Claude Code's
// aliases when none has yet. Never read from Claude Code's settings, and never written there.

/** The most models kept of a list. */
const MOST = 40

/**
 * The models a CLI offered, for the window: those that have a name to be chosen by and could be passed to it
 * (`MODEL_NAME`), each with the efforts it takes when the CLI said (`supportedEffortLevels`; none when it says the
 * model takes no effort), in the order of `EFFORTS`.
 */
export function modelsOf(models: unknown): ChatModel[] {
  const out: ChatModel[] = []
  for (const m of Array.isArray(models) ? models : []) {
    const one = typeof m === 'object' && m !== null ? (m as { value?: unknown; displayName?: unknown; supportsEffort?: unknown; supportedEffortLevels?: unknown; efforts?: unknown }) : null
    if (typeof one?.value !== 'string' || !MODEL_NAME.test(one.value) || out.some((o) => o.value === one.value)) continue
    const levels = Array.isArray(one.supportedEffortLevels) ? one.supportedEffortLevels : Array.isArray(one.efforts) ? one.efforts : one.supportsEffort === false ? [] : null
    const efforts = levels === null ? undefined : EFFORTS.filter((e) => levels.some((l: unknown) => isEffort(l) && l === e))
    const name = typeof one.displayName === 'string' && one.displayName !== '' && !/[\u0000-\u001f\u007f-\u009f]/.test(one.displayName) ? one.displayName.slice(0, 80) : one.value
    out.push({ value: one.value, displayName: name, ...(efforts ? { efforts } : {}) })
    if (out.length >= MOST) break
  }
  return out
}

/** The last list of models a chat's CLI offered: in `file` (written whole, atomically), or, with none, for this run only. */
export class KnownModels {
  private memory: ChatModel[] | null = null

  constructor(private readonly file: string | null) {}

  /** The models to offer before a session: the last list heard, else Claude Code's aliases. */
  async list(): Promise<ChatModel[]> {
    if (this.memory) return this.memory
    if (this.file) {
      try {
        const kept = modelsOf((JSON.parse(await readFile(this.file, 'utf8')) as { models?: unknown }).models)
        if (kept.length > 0) return (this.memory = kept)
      } catch {
        // No file yet, or one that is not ours: the aliases.
      }
    }
    return [...MODEL_ALIASES]
  }

  /** A CLI said which models it offers. Kept when it named any; a write that fails leaves the list of this run. */
  async heard(models: readonly ChatModel[]): Promise<void> {
    if (models.length === 0) return
    const same = this.memory !== null && JSON.stringify(this.memory) === JSON.stringify(models)
    this.memory = [...models]
    if (!this.file || same) return
    await writeFileAtomic(this.file, `${JSON.stringify({ models }, null, 2)}\n`).catch(() => {})
  }
}

const EFFORT_WORDS: Readonly<Record<string, string>> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }

/**
 * What a new chat is started with, out of the model and effort kept from the last choice and the models now offered.
 * A kept model the list no longer has, or an effort its model does not take, is passed over (the person's own default
 * stands in its place) with a note to say so, never an error.
 */
export function startChoice(kept: AgentChoice, models: readonly ChatModel[]): { choice: AgentChoice; note?: string } {
  const notes: string[] = []
  const choice: AgentChoice = {}
  const model = kept.model === undefined ? undefined : models.find((m) => m.value === kept.model)
  if (kept.model !== undefined) {
    if (model) choice.model = kept.model
    else notes.push(`The model you last chose, ${kept.model}, is no longer offered, so this chat starts on your default.`)
  }
  if (kept.effort !== undefined) {
    if (model?.efforts && !model.efforts.includes(kept.effort)) notes.push(`${model.displayName} does not take the effort you last chose, ${EFFORT_WORDS[kept.effort] ?? kept.effort}, so this chat starts on its default.`)
    else choice.effort = kept.effort
  }
  return { choice, ...(notes.length > 0 ? { note: notes.join(' ') } : {}) }
}
