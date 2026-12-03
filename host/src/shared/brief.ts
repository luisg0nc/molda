// The brief's entries, as main holds them and the window says them: the two files they are kept in, as text read and
// written with no disk, their limits, who may change what, and the words for it. A key this MOLDA does not know is
// kept, and so is a whole entry it cannot read, so that a write loses neither.

import type { BriefEntry, EntryKind, EntryScope, Verdict } from '@molda/sdk'
import { z } from 'zod'
import { APP, APP_TITLE } from './app'
import { withMadeAt } from './madeAt'

/** The entries, kept with the project, under `.molda/`. */
export const BRIEF_FILE = 'brief.json'
/** What is derived of them, which git is told to pass over. */
export const BRIEF_STATE_FILE = 'brief-state.json'
export const BRIEF_FORMAT = 1
/** The folder of the references' files, under `.molda/`. */
export const REFERENCE_FOLDERS = ['brief', 'files'] as const

export const MOST_ENTRIES = 2000
export const MAX_ENTRY_TEXT = 2000
/** The most of Claude's earlier words kept for an entry. */
export const MAX_WAS = 6
/** No more of `brief.json` than this is read, and none larger is written. */
export const MAX_BRIEF_BYTES = 16 * 1024 * 1024
export const MAX_REFERENCE_BYTES = 64 * 1024 * 1024
/** All the files of one drop. */
export const MAX_DROP_BYTES = 256 * 1024 * 1024
/** The window asks before it adds a file larger than this. */
export const REFERENCE_WARN_BYTES = 10 * 1024 * 1024
export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 6
export const MAX_OPTION = 80

export const KIND_WORDS: Record<EntryKind, string> = {
  words: 'Your words',
  requirement: 'Requirement',
  decision: 'Decision',
  question: 'Question',
  reference: 'Reference'
}
/** The kinds Claude writes. */
export const AGENT_KINDS: readonly EntryKind[] = ['requirement', 'decision', 'question', 'reference']
/** The kinds the person writes. */
export const PERSON_KINDS: readonly EntryKind[] = ['words', 'requirement', 'decision', 'reference']

/** The verdict of an entry with a check that none has been run for. It was checked at no time. */
export const NOT_CHECKED: Readonly<Verdict> = Object.freeze({ state: 'unchecked', words: 'Not checked yet', checkedAt: '' })

/** The prompt an entry of Claude's was written in: the chat's `user` item, as the chat log has it. */
export interface EntryTurn {
  prompt: string
  conversation?: string
}

/** The host's record of an entry: what a toolkit is handed, and what stays the host's. */
export interface Entry extends BriefEntry {
  /** Of one a toolkit brought over with a folder it knew (`folders.ts`): the toolkit's id. */
  adopted?: string
  /** Of Claude's: the prompt it was written in, or last changed in. */
  turn?: EntryTurn
  /** Of one the person took over: who wrote it first. */
  from?: { by: 'agent'; at: string; turn?: EntryTurn }
  /** Of Claude's: its words before each change, oldest first, the last 6. */
  was?: Array<{ text: string; at: string; turn?: EntryTurn }>
  /** `why`: of one that was dropped, what is said of it, such as "Declined in the chat". */
  question?: BriefEntry['question'] & { answeredAt?: string; where?: 'chat' | 'list' | 'agent'; why?: string }
  /** Of a check with refs that are carried to new builds (`main/carry.ts`): the build each is of, by the ref. */
  of?: Record<string, number>
  /** Of one whose check was carried: from which build its refs last came, and to which. */
  carried?: { from: number; to: number }
  /** Of one whose check names a ref that has no like in a later build: it reads as not checked until the check changes. */
  lost?: { ref: string; from: number; to: number }
  /**
   * Of one brought over with a folder whose check names something of one build, by this ref: no build here is the one it
   * was named in, so it reads as not checked until the check is set again.
   */
  unnamed?: string
}

/** What a toolkit is handed of an entry: `Entry` without `adopted`, `turn`, `from`, `was`, `of`, `carried`, `lost`, `unnamed` and the question's `answeredAt`, `where`, `why`. A copy. */
export function briefEntryOf(entry: Entry): BriefEntry {
  const { id, kind, scope, text, by, madeAt, changedAt, check, verdict, question, reference } = entry
  const handed: BriefEntry = { id, kind, scope, text, by, madeAt }
  if (changedAt !== undefined) handed.changedAt = changedAt
  if (check) handed.check = check
  if (verdict) handed.verdict = verdict
  if (question) {
    const { options, multi, state, answer } = question
    handed.question = { options, multi, state, ...(answer === undefined ? {} : { answer }) }
  }
  if (reference) {
    const { file, name, type, bytes } = reference
    handed.reference = { file, name, type, bytes }
  }
  return structuredClone(handed)
}

/** `brief.json`: the entries, kept with the project. Verdicts are not in it. */
export interface BriefFile {
  format: 1
  /** The next id's number. */
  next: number
  /** Counts every change to an entry; an entry's own `seq` is that of its last change. */
  seq: number
  entries: Array<Omit<Entry, 'verdict'> & { seq: number }>
  /** Entries that are not shown, each with why, written back as they were, in their places. */
  kept: Array<{ at: number; value: unknown; why: KeptWhy }>
  extra: Record<string, unknown>
}

/**
 * Why an entry of `brief.json` is kept and not shown: it is of a newer MOLDA (a kind, a scope or a check this one does
 * not know), an entry before it has its id (a merge of two clones can leave that), or a field of it cannot be read.
 */
export type KeptWhy = { reason: 'newer'; what: string } | { reason: 'twice' } | { reason: 'unreadable'; what: string }

/** The kept entries, counted apart by why. */
export interface KeptApart {
  newer: number
  unreadable: number
  /** The id of each entry that is kept because one before it has that id. */
  twice: string[]
}

export const NONE_KEPT: Readonly<KeptApart> = Object.freeze({ newer: 0, unreadable: 0, twice: [] })

export const keptApart = (kept: BriefFile['kept']): KeptApart => ({
  newer: kept.filter(({ why }) => why.reason === 'newer').length,
  unreadable: kept.filter(({ why }) => why.reason === 'unreadable').length,
  twice: kept.flatMap(({ value, why }) => (why.reason === 'twice' ? [String((value as { id: unknown }).id)] : []))
})

/** Of an id that `brief.json` has more than once, with `others` of them not shown. */
const twiceWords = (id: string, others: number): string =>
  others === 1
    ? `${id} appears twice in ${BRIEF_FILE}; the second is kept as it is and not shown.`
    : `${id} appears ${others + 1} times in ${BRIEF_FILE}; only the first is shown, and the others are kept as they are.`

const eachTwice = (ids: string[]): string[] => [...new Set(ids)].map((id) => twiceWords(id, ids.filter((one) => one === id).length))

/** What the window and the agent's `brief` tool say of the kept entries: a sentence for each case there is. */
export function keptWords({ newer, unreadable, twice }: KeptApart): string[] {
  const words = eachTwice(twice)
  if (newer) words.push(`${newer} ${newer === 1 ? 'entry' : 'entries'} of a newer ${APP_TITLE} ${newer === 1 ? 'is' : 'are'} kept, not shown.`)
  if (unreadable) {
    words.push(`${unreadable} ${unreadable === 1 ? 'entry' : 'entries'} that ${APP_TITLE} cannot read ${unreadable === 1 ? 'is kept as it is' : 'are kept as they are'}, not shown.`)
  }
  return words
}

/** A line for each kept entry, naming it and its fault, for the notice; entries of one id share a line. */
function keptProblems(kept: BriefFile['kept']): string[] {
  const named = ({ at, value }: BriefFile['kept'][number]): string => {
    const { id } = value as { id?: unknown }
    return idNumber(id) ? (id as string) : `entries[${at}]`
  }
  const one = kept.flatMap((entry) => {
    const { why } = entry
    if (why.reason === 'twice') return []
    const fault = why.reason === 'newer' ? `is of a newer ${APP_TITLE} (${why.what})` : `cannot be read (${why.what})`
    return [`${named(entry)} ${fault}; it is kept as it is and not shown.`]
  })
  return [...eachTwice(keptApart(kept).twice), ...one]
}

/** `brief-state.json`: what is derived, by entry id, ignored in git. */
export interface BriefState {
  format: 1
  verdicts: Record<string, Verdict>
  /**
   * By entry id, a mark of each of the person's entries as it was when a prompt last told it. Not one `seq` for all: a
   * merge of two clones brings changes whose `seq` is behind what was reached here.
   */
  told: Record<string, string>
  /** The answered questions whose answer no prompt has carried yet. */
  untold: string[]
}

const ID = /^E[1-9]\d{0,8}$/

/** The number of an entry's id, or 0 for what is no id. */
export const idNumber = (id: unknown): number => (typeof id === 'string' && ID.test(id) ? Number(id.slice(1)) : 0)

/** Whether this names a file in the references' folder, and nothing outside it: such a file is deleted with its entry. */
export const isReferenceFile = (file: string): boolean => {
  const folder = `${REFERENCE_FOLDERS.join('/')}/`
  const name = file.slice(folder.length)
  return file.startsWith(folder) && name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name)
}

// Loose all through: what an entry has beside these is kept as it is.
const turn = z.looseObject({ prompt: z.string(), conversation: z.string().optional() })
const count = z.number().int().nonnegative()
const scopeSchema = z.discriminatedUnion('on', [
  z.looseObject({ on: z.literal('project') }),
  z.looseObject({ on: z.literal('item'), item: z.string() }),
  z.looseObject({ on: z.literal('link'), link: z.string() })
])
const checkSchema = z.discriminatedUnion('test', [
  z.looseObject({ test: z.enum(['lines-up', 'fits-inside', 'clearance']), a: z.string(), b: z.string(), mm: z.number() }),
  z.looseObject({ test: z.literal('toolkit'), toolkit: z.string(), check: z.string(), params: z.record(z.string(), z.unknown()) })
])
const entrySchema = z
  .looseObject({
    id: z.string().regex(ID),
    kind: z.enum(['words', 'requirement', 'decision', 'question', 'reference']),
    scope: scopeSchema,
    text: z.string(),
    by: z.enum(['person', 'agent']),
    madeAt: z.string(),
    changedAt: z.string().optional(),
    seq: count,
    adopted: z.string().optional(),
    unnamed: z.string().optional(),
    turn: turn.optional(),
    from: z.looseObject({ by: z.literal('agent'), at: z.string(), turn: turn.optional() }).optional(),
    was: z.array(z.looseObject({ text: z.string(), at: z.string(), turn: turn.optional() })).optional(),
    check: checkSchema.optional(),
    question: z
      .looseObject({
        options: z.array(z.string()),
        multi: z.boolean(),
        state: z.enum(['open', 'answered', 'dropped']),
        answer: z.string().optional(),
        answeredAt: z.string().optional(),
        where: z.enum(['chat', 'list', 'agent']).optional(),
        why: z.string().optional()
      })
      .optional(),
    reference: z
      .looseObject({ file: z.string().refine(isReferenceFile), name: z.string(), type: z.enum(['image', 'pdf', 'step']), bytes: count })
      .optional()
  })
  .refine((entry) => (entry.kind === 'question') === (entry.question !== undefined), { error: 'a question, and nothing else, has a question', path: ['question'] })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const FILE_KEYS = ['format', 'next', 'seq', 'entries']

/** What of an entry only a newer MOLDA would know, in words; null for none, which makes a bad one of a bad entry. */
function newerIn({ kind, scope, check }: Record<string, unknown>): string | null {
  const unknown = (value: unknown, known: readonly string[]): value is string => typeof value === 'string' && !known.includes(value)
  if (unknown(kind, Object.keys(KIND_WORDS))) return `its kind is ${JSON.stringify(kind.slice(0, 40))}`
  const on = isObject(scope) ? scope.on : undefined
  if (unknown(on, ['project', 'item', 'link'])) return `its scope is ${JSON.stringify(on.slice(0, 40))}`
  const test = isObject(check) ? check.test : undefined
  if (unknown(test, ['lines-up', 'fits-inside', 'clearance', 'toolkit'])) return `its check is ${JSON.stringify(test.slice(0, 40))}`
  return null
}

/** Why an entry the schema refuses is kept. */
function whyRefused(raw: Record<string, unknown>, { path, message }: { path: PropertyKey[]; message: string }): KeptWhy {
  const newer = newerIn(raw)
  return newer === null ? { reason: 'unreadable', what: `${path.join('.') || 'it'}: ${message}` } : { reason: 'newer', what: newer }
}

/**
 * Reads the text of a `brief.json`. It never throws. `ok: false` is a file this MOLDA cannot read at all, and `problem`
 * says why, as the end of a sentence. An entry it cannot read is in `kept`, and `problems` has a line for it. `next`
 * and `seq` come out above whatever the entries show, those kept too.
 */
export function readBriefFile(text: string):
  | { ok: true; file: BriefFile; problems: string[] }
  | { ok: false; problem: string; newer?: number } {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, problem: `it is not JSON: ${(e as Error).message.replace(/\s+/g, ' ')}` }
  }
  if (!isObject(value)) return { ok: false, problem: 'it is not a JSON object' }
  const { format, next, seq, entries } = value
  // Before the rest: a later format may have changed any of it.
  if (format !== BRIEF_FORMAT) {
    const problem = format === undefined ? 'it has no format' : `its format is ${JSON.stringify(format)}, and this ${APP_TITLE} reads format ${BRIEF_FORMAT}`
    return typeof format === 'number' && Number.isInteger(format) && format > BRIEF_FORMAT ? { ok: false, problem, newer: format } : { ok: false, problem }
  }
  if (!Number.isInteger(next) || (next as number) < 1) return { ok: false, problem: 'next must be a whole number of 1 or more' }
  if (!count.safeParse(seq).success) return { ok: false, problem: 'seq must be a whole number of 0 or more' }
  if (!Array.isArray(entries) || !entries.every(isObject)) return { ok: false, problem: 'entries must be a list of entries' }

  const file: BriefFile = {
    format: BRIEF_FORMAT,
    next: next as number,
    seq: seq as number,
    entries: [],
    kept: [],
    extra: Object.fromEntries(Object.entries(value).filter(([key]) => !FILE_KEYS.includes(key)))
  }
  const taken = new Set<unknown>()
  entries.forEach((raw: Record<string, unknown>, at) => {
    file.next = Math.max(file.next, idNumber(raw.id) + 1)
    const named = withMadeAt(raw) as Record<string, unknown>
    const read = entrySchema.safeParse(named)
    // One that is kept goes back as it was.
    if (!read.success || taken.has(raw.id)) {
      file.kept.push({ at, value: raw, why: read.success ? { reason: 'twice' } : whyRefused(raw, read.error.issues[0]) })
      return
    }
    taken.add(raw.id)
    // What was read, not what the schema makes of it, which has its keys in another order. A verdict is never the file's.
    const { verdict: _verdict, ...entry } = named
    const held = entry as unknown as BriefFile['entries'][number]
    file.seq = Math.max(file.seq, held.seq)
    file.entries.push(held)
  })
  return { ok: true, file, problems: keptProblems(file.kept) }
}

/** The text of a `brief.json`: JSON of two spaces with a newline at the end. */
export function writeBriefFile({ format, next, seq, entries, kept, extra }: BriefFile): string {
  const all: unknown[] = [...entries]
  for (const { at, value } of [...kept].sort((a, b) => a.at - b.at)) all.splice(Math.min(at, all.length), 0, value)
  const rest = Object.fromEntries(Object.entries(extra).filter(([key]) => !FILE_KEYS.includes(key)))
  return `${JSON.stringify({ format, next, seq, entries: all, ...rest }, null, 2)}\n`
}

const verdictFields = {
  state: z.enum(['passing', 'failing', 'unchecked']),
  words: z.string(),
  value: z.number().optional(),
  checkedAt: z.string(),
  builds: z.record(z.string(), z.number()).optional()
}
const stateSchema = z.object({
  format: z.literal(BRIEF_FORMAT),
  verdicts: z.record(z.string(), z.looseObject({ ...verdictFields, last: z.looseObject(verdictFields).optional() })),
  told: z.record(z.string(), z.string()),
  untold: z.array(z.string())
})

/** A state that cannot be read is no state: null. */
export function readBriefState(text: string): BriefState | null {
  try {
    const read = stateSchema.safeParse(JSON.parse(text))
    return read.success ? read.data : null
  } catch {
    return null
  }
}

export function writeBriefState(state: BriefState): string {
  return `${JSON.stringify(state, null, 2)}\n`
}

export type Who = { by: 'person' } | { by: 'agent'; turn?: EntryTurn }

/** Why `who` may not do this to `entry`, in words for them; null when it may. */
export function mayChange(entry: Entry, who: Who, what: 'edit' | 'remove' | 'adopt' | 'answer' | 'drop' | 'move'): string | null {
  const { id, by, question } = entry
  if (who.by === 'agent') {
    // An answer is the one thing said of the person's that changes none of their words.
    if (by === 'person' && what !== 'answer') {
      return entry.from
        ? `${id} was yours and the person made it theirs.`
        : `${id} is the person's: Claude never changes the person's entries. Add one of your own, or ask them.`
    }
    if (what === 'adopt') return 'Only the person makes an entry theirs.'
    // Other words above an answer would have the person answer what they were never asked.
    if (what === 'edit' && question?.state === 'answered') return `${id} has the person's answer, so its words stay as they were asked. Ask a new question.`
  } else {
    if (what === 'edit' && by === 'agent') return question ? `${id} is Claude's question: answer it, move it or remove it.` : `${id} is Claude's: make it yours first.`
    if (what === 'adopt' && by === 'person') return `${id} is yours already.`
    // A question is what Claude asks: taken over it would be the person asking themselves.
    if (what === 'adopt' && question) return `${id} is a question, which stays Claude's: answer it, move it or remove it.`
  }
  if (what === 'move') return question ? null : `Only a question is moved to something else: ${id} is not one.`
  if (what !== 'answer' && what !== 'drop') return null
  if (!question) return `${id} is not a question: only a question is answered or dropped.`
  if (question.state === 'answered') {
    // One Claude recorded was said in the chat too.
    const where = question.where === undefined ? '' : question.where === 'list' ? ' in the list' : ' in the chat'
    return `Already answered${where}: ${JSON.stringify(question.answer ?? '')}.`
  }
  if (question.state === 'dropped') return what === 'answer' ? `${id} was dropped, so it takes no answer.` : `${id} was dropped already.`
  return null
}

/** "box", "buttons sits in box", "the whole project"; "box (gone)" for a scope that is not in the project. */
export function scopeWords(scope: EntryScope, links: ReadonlyArray<{ id: string; a: string; b: string; says: string }>, items: ReadonlySet<string>): string {
  if (scope.on === 'project') return 'the whole project'
  if (scope.on === 'item') return items.has(scope.item) ? scope.item : `${scope.item} (gone)`
  const link = links.find((one) => one.id === scope.link)
  return link ? `${link.a} ${link.says} ${link.b}` : `${scope.link} (gone)`
}

/** A file's size as the window says it: whole KB under 1 MB, else MB to a tenth. */
export const sizeWords = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** What the window says before the yes of a drop with a file over 10 MiB; null for none. */
export function referenceWarning(files: ReadonlyArray<{ name: string; size: number }>): string | null {
  const [largest, ...others] = files.filter((file) => file.size > REFERENCE_WARN_BYTES).sort((a, b) => b.size - a.size)
  if (!largest) return null
  const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024)} MB`
  const limit = megabytes(REFERENCE_WARN_BYTES)
  const more = others.length ? `, and ${others.length} other ${others.length === 1 ? 'file is' : 'files are'} over ${limit}` : ''
  return `${largest.name} is ${megabytes(largest.size)}${more}. A reference is kept with the project, in ${APP.folder}/${REFERENCE_FOLDERS.join('/')}/, and goes wherever the project goes.`
}
