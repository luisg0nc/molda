// The brief of the open project: the host's, the one writer of `<project>/.molda/brief.json` (the entries) and
// `<project>/.molda/brief-state.json` (what is derived of them). Both are held from when the project opens, as the
// marks are. Who wrote an entry, when and in which prompt, and its id, are set here and never taken from the window or
// from a tool; who may change what is held here too.
//
// A change is held as soon as it is made. What is held is the file as it was last read or written, with the changes
// still on their way over it: each is written on top of those that were, so one that fails is taken back alone and is
// in no later write. A file changed outside since it was read is never written over.

import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { lstat, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { EntryCheck, EntryKind, EntryScope, Verdict } from '@molda/sdk'
import { sameFile } from '../../shared/fileNames'
import { APP_TITLE } from '../../shared/app'
import {
  AGENT_KINDS,
  BRIEF_FILE,
  BRIEF_FORMAT,
  BRIEF_STATE_FILE,
  type BriefFile,
  type BriefState,
  type Entry,
  isReferenceFile,
  type KeptApart,
  keptApart,
  KIND_WORDS,
  MAX_BRIEF_BYTES,
  MAX_ENTRY_TEXT,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_WAS,
  mayChange,
  MIN_OPTIONS,
  MOST_ENTRIES,
  NOT_CHECKED,
  PERSON_KINDS,
  readBriefFile,
  readBriefState,
  REFERENCE_FOLDERS,
  type Who,
  writeBriefFile,
  writeBriefState
} from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import { parseRef } from '../../shared/ref'
import { said } from '../../shared/within'
import { ensureIgnored } from '../ignored'
import type { Notices } from '../notices'
import { FOLDER, ownFolder, whyNotOwn, writeOwn } from '../own'
import { listPrompts } from '../sessions/prompts'
import { deleteReference } from './files'

export type NewEntry = { kind: EntryKind; scope: EntryScope; text: string; check?: EntryCheck; options?: string[]; multi?: boolean; reference?: Entry['reference'] }

export interface BriefDeps {
  /** The open project of this id. */
  project(id: string): ProjectInfo | undefined
  /** The ids of the items and of the links the project has now. */
  scopes(project: ProjectInfo): { items: ReadonlySet<string>; links: ReadonlySet<string> }
  notices: Pick<Notices, 'notify'>
  /**
   * The build each ref of a check set now is of, by the ref, for those that name something of one (`Carry.namedBy`).
   * `drawn` is the build each was picked in, by the ref, where whoever adds the entry holds that.
   */
  namedBy?(project: ProjectInfo, scope: EntryScope, check: EntryCheck, drawn?: Record<string, unknown>): Record<string, number>
  /** The refs of a check that name something of one build (`Carry.ofOneBuild`). */
  ofOneBuild?(project: ProjectInfo, scope: EntryScope, check: EntryCheck): string[]
}

/** What carrying an entry's check to a new build writes: the check as it then is, and the host's own fields. */
export interface CarriedCheck {
  check: EntryCheck
  of: Record<string, number>
  carried?: NonNullable<Entry['carried']>
  lost?: NonNullable<Entry['lost']>
}

type Stored = BriefFile['entries'][number]
/** A change to the file as it stands; null when what it changes is not in it. */
type Change = (file: BriefFile) => BriefFile | null
/** The size and time of `brief.json` as it was last read or written; null for no file. */
type Stamp = { size: number; mtimeMs: number } | null

interface Read {
  file: BriefFile
  stamp: Stamp
  /** Why `brief.json` is not written. */
  refusal?: string
}

/** What is held of one project. */
interface Held extends Read {
  project: ProjectInfo
  /** `file`, with the changes of `pending` over it. */
  view: BriefFile
  pending: Change[]
  /** Counts the times the file was found changed outside: a change made before the last of them is refused. */
  read: number
  /** The last id's number and `seq` given in this run: neither is given again, though its change was taken back. */
  given: { id: number; seq: number }
  state: BriefState
  /** `brief-state.json` as it stands on the disk, when that is known. */
  stateText?: string
  ignored: boolean
}

const CHANGED_OUTSIDE = `${BRIEF_FILE} was changed outside ${APP_TITLE}, so ${APP_TITLE} did not write over it. It now shows the file as it is: make the change again.`
const NOT_OPEN = 'That project is not open.'
/** The most of the kept entries one notice names. */
const MOST_PROBLEMS_TOLD = 5

const oneLine = (words: string): string => words.replace(/\s*\n\s*/g, ' ')
const emptyFile = (next = 1): BriefFile => ({ format: BRIEF_FORMAT, next, seq: 0, entries: [], kept: [], extra: {} })
const now = (): string => new Date().toISOString()

const pathOf = ({ dir }: ProjectInfo, name: string): string => join(dir, FOLDER, name)

/** The work on each project's two files, one piece at a time, whichever store it is of: a project reads what was written. */
const lines = new Map<string, Promise<unknown>>()
function inLine<T>(line: Map<string, Promise<unknown>>, key: string, work: () => Promise<T>): Promise<T> {
  const done = (line.get(key) ?? Promise.resolve()).catch(() => {}).then(work)
  line.set(key, done)
  const over = (): void => void (line.get(key) === done && line.delete(key))
  done.then(over, over)
  return done
}

const stampOf = async (path: string): Promise<Stamp> => {
  try {
    const { size, mtimeMs } = await lstat(path)
    return { size, mtimeMs }
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw e
  }
}

/** The text of a plain file of at most `MAX_BRIEF_BYTES`, in UTF-8, never through a link. */
async function readText(path: string): Promise<string> {
  const what = await lstat(path)
  if (!what.isFile()) throw new Error('it is not a plain file')
  if (what.size > MAX_BRIEF_BYTES) throw new Error(`it is over ${MAX_BRIEF_BYTES / 1024 / 1024} MB`)
  const bytes = await readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW })
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('it is not UTF-8')
  }
}

/** The number above every `"E<n>"` the text of a plain file shows, whatever its size and whatever else is in it. */
async function nextAfter(path: string): Promise<number> {
  let most = 0
  try {
    if (!(await lstat(path)).isFile()) return 1
    let tail = ''
    // One byte, one character, so that no piece is cut inside one. An id is under 16 of them.
    for await (const piece of createReadStream(path, { encoding: 'latin1' })) {
      const text = tail + (piece as string)
      for (const [, number] of text.matchAll(/"E([1-9]\d{0,8})"/g)) most = Math.max(most, Number(number))
      tail = text.slice(-16)
    }
  } catch {
    // What could be read of it is what is known.
  }
  return most + 1
}

/** A scope with nothing but what a scope has, or why it is none. */
function readScope(value: unknown): EntryScope {
  const { on, item, link } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (on === 'project') return { on }
  if (on === 'item' && typeof item === 'string') return { on, item }
  if (on === 'link' && typeof link === 'string') return { on, link }
  throw new Error('An entry is on the project, on an item or on a link.')
}

/** Whether a value or a key anywhere in this JSON is these words and no more. */
const names = (value: unknown, words: string): boolean => JSON.stringify(value).includes(JSON.stringify(words))

/** The first string anywhere in `value`, a key too, that is the reference file `file` somewhere; null for none. */
function fileIn(value: unknown, file: string): string | null {
  if (typeof value === 'string') return isReferenceFile(value) && sameFile(value, file) ? value : null
  if (typeof value !== 'object' || value === null) return null
  for (const one of Object.entries(value).flat()) {
    const found = fileIn(one, file)
    if (found !== null) return found
  }
  return null
}

/** The reference file an entry names that is `file` somewhere, those that are kept and not read too; null for none. */
const referenceIn = (view: Held['view'], file: string): string | null => fileIn([view.entries.map((entry) => entry.reference?.file), view.kept.map(({ value }) => value)], file)

const sameScope =(a: EntryScope, b: EntryScope): boolean => JSON.stringify(readScope(a)) === JSON.stringify(readScope(b))

/**
 * What an entry says and when it came to say it, as short as will do: two that share an id, as a merge of two clones can
 * make, have two, and so has an entry before and after a change.
 */
const markOf = ({ kind, scope, text, madeAt, changedAt, question }: Stored): string =>
  createHash('sha256')
    // The scope read again, so that the order of its keys in the file says nothing.
    .update(JSON.stringify([kind, readScope(scope), text, madeAt, changedAt ?? '', question?.state ?? '']))
    .digest('hex')
    .slice(0, 16)

/** The person's entries as they stand, all told: nothing of them is new to a prompt. */
const allTold = ({ entries }: BriefFile): BriefState['told'] =>
  Object.fromEntries(entries.filter((entry) => entry.by === 'person').map((entry) => [entry.id, markOf(entry)]))

const BAD_CHECK ="A link's check names two refs, one of each of two items, and mm of 0 or more. A toolkit's check names the toolkit, the check and its params."

/** A check of an entry on `scope`, with nothing but what a check has, or why it is none. */
function readCheck(value: unknown, scope: EntryScope): EntryCheck {
  const { test, a, b, mm, toolkit, check, params } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (test === 'toolkit') {
    if (scope.on !== 'item') throw new Error("A toolkit's check goes on an item's requirement.")
    if (typeof toolkit !== 'string' || !toolkit || typeof check !== 'string' || !check) throw new Error(BAD_CHECK)
    let copy: unknown
    try {
      copy = JSON.parse(JSON.stringify(params))
    } catch {
      throw new Error(BAD_CHECK)
    }
    if (typeof copy !== 'object' || copy === null || Array.isArray(copy)) throw new Error(BAD_CHECK)
    return { test, toolkit, check, params: copy as Record<string, unknown> }
  }
  if (test !== 'lines-up' && test !== 'fits-inside' && test !== 'clearance') throw new Error(BAD_CHECK)
  if (scope.on !== 'link') throw new Error("A check between two refs goes on a link's requirement.")
  const [first, second] = [a, b].map((ref) => (typeof ref === 'string' ? parseRef(ref) : null))
  if (!first || !second || first.item === second.item || typeof mm !== 'number' || !Number.isFinite(mm) || mm < 0) throw new Error(BAD_CHECK)
  return { test, a: a as string, b: b as string, mm }
}

function textProblem(text: unknown, what: string, none: string): string | null {
  if (typeof text !== 'string' || !text.trim()) return none
  if (text.length > MAX_ENTRY_TEXT) return `${what} is at most ${MAX_ENTRY_TEXT} characters, and this one has ${text.length}.`
  return null
}

function readQuestion({ options, multi }: NewEntry): NonNullable<Entry['question']> {
  const good =
    Array.isArray(options) &&
    options.length >= MIN_OPTIONS &&
    options.length <= MAX_OPTIONS &&
    options.every((one) => typeof one === 'string' && one.trim() !== '' && one.length <= MAX_OPTION)
  if (!good) throw new Error(`A question needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options, each 1 to ${MAX_OPTION} characters.`)
  return { options: [...options], multi: multi === true, state: 'open' }
}

function readReference(value: unknown, who: Who): NonNullable<Entry['reference']> {
  if (who.by !== 'person') throw new Error("A reference with a file is the person's: they drop it into the window.")
  const { file, name, type, bytes } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const typed = type === 'image' || type === 'pdf' || type === 'step'
  if (typeof file !== 'string' || !isReferenceFile(file) || typeof name !== 'string' || !typed || !Number.isInteger(bytes) || (bytes as number) < 0) {
    throw new Error(`A reference's file is one in ${FOLDER}/${REFERENCE_FOLDERS.join('/')}/.`)
  }
  return { file, name, type, bytes: bytes as number }
}

/** The file with one entry changed, as of `seq`; null when it is not in it. */
const changing =
  (id: string, seq: number, change: (entry: Stored) => Stored): Change =>
  (file) =>
    file.entries.some((entry) => entry.id === id)
      ? { ...file, seq: Math.max(file.seq, seq), entries: file.entries.map((entry) => (entry.id === id ? { ...change(entry), seq } : entry)) }
      : null

export class BriefStore {
  /** By project id. */
  private readonly held = new Map<string, Held>()
  private readonly listeners = new Set<(projectId: string, entries: Entry[]) => void>()
  private readonly writes = new Set<Promise<unknown>>()

  constructor(private readonly deps: BriefDeps) {}

  /** Reads the brief of a project that is opened. It does not reject: a `brief.json` that cannot be read is moved aside. */
  async open(project: ProjectInfo): Promise<void> {
    const held = await inLine(lines, project.dir, async () => {
      const read = await this.readFileOf(project)
      const made: Held = {
        ...read,
        project,
        view: read.file,
        pending: [],
        read: 0,
        given: { id: read.file.next - 1, seq: read.file.seq },
        state: { format: BRIEF_FORMAT, verdicts: {}, told: allTold(read.file), untold: [] },
        ignored: false
      }
      if (made.refusal === undefined) await this.readState(made)
      return made
    })
    this.held.set(project.id, held)
  }

  /** The project open now, or none: what is held of any other is let go. What is being written is still written. */
  keepOnly(projectId: string | null): void {
    for (const id of [...this.held.keys()]) if (id !== projectId) this.held.delete(id)
  }

  /** The entries of a project, oldest first, each with its verdict; none for one that is not open. */
  list(projectId: string, { scope, kind, open }: { scope?: EntryScope; kind?: EntryKind; open?: boolean } = {}): Entry[] {
    const held = this.held.get(projectId)
    if (!held) return []
    return held.view.entries
      .filter(
        (entry) =>
          (scope === undefined || sameScope(entry.scope, scope)) &&
          (kind === undefined || entry.kind === kind) &&
          (open === undefined || (entry.question?.state === 'open') === open)
      )
      .map((entry) => this.out(held, entry))
  }

  /**
   * How many of the file's entries this MOLDA keeps and does not show, with them counted apart by why when there are
   * any, and why the file is not written, if it is not.
   */
  state(projectId: string): { kept: number; refusal: string | null; apart?: KeptApart } {
    const held = this.held.get(projectId)
    const kept = held?.view.kept ?? []
    return { kept: kept.length, refusal: held?.refusal ?? null, ...(kept.length ? { apart: keptApart(kept) } : {}) }
  }

  /**
   * How many of the kept entries name this, such as a link's id: any value or key of one that is these words and no
   * more, since where a newer MOLDA says it is not known.
   */
  keptNaming(projectId: string, name: string): number {
    return this.held.get(projectId)?.view.kept.filter(({ value }) => names(value, name)).length ?? 0
  }

  /** The reference file an entry of the project names that is `file` somewhere, as it writes it; null for none. */
  referenceNamed(projectId: string, file: string): string | null {
    const held = this.held.get(projectId)
    return held ? referenceIn(held.view, file) : null
  }

  /** `drawn`: of a check's refs that were picked before now, the build of each, by the ref. */
  async add(projectId: string, wanted: NewEntry, who: Who, drawn?: Record<string, unknown>): Promise<Entry> {
    const { entry, written } = this.put(projectId, wanted, who, undefined, drawn)
    await written
    return entry
  }

  /**
   * An entry a toolkit brought over with a folder it knew (`folders.ts`): by whom it says, stamped with the toolkit's
   * id. What was brought may be words of Claude's too, which Claude writes none of itself.
   */
  async addBrought(projectId: string, wanted: Pick<NewEntry, 'scope' | 'text' | 'check'> & { kind: 'words' | 'requirement' | 'decision' }, by: Entry['by'], toolkit: string): Promise<Entry> {
    const { entry, written } = this.put(projectId, wanted, { by }, toolkit)
    await written
    return entry
  }

  /** `add` for one who needs the id before the entry is on file: what is wrong with it is thrown at once. */
  put(projectId: string, wanted: NewEntry, who: Who, adopted?: string, drawn?: Record<string, unknown>): { entry: Entry; written: Promise<void> } {
    const held = this.writable(projectId)
    const { kind, text } = wanted
    if (!Object.hasOwn(KIND_WORDS, kind)) throw new Error(`${JSON.stringify(kind)} is not a kind of entry.`)
    const by = who.by === 'agent' ? 'agent' : 'person'
    if (adopted === undefined && !(by === 'agent' ? AGENT_KINDS : PERSON_KINDS).includes(kind)) {
      throw new Error(by === 'agent' ? `Claude does not write "${KIND_WORDS[kind]}": those are the person's.` : "A question is Claude's to ask: the person writes none.")
    }
    const wrong = textProblem(text, "An entry's text", 'An entry has a text.')
    if (wrong !== null) throw new Error(wrong)
    const scope = this.scopeThere(held, wanted.scope)
    if (kind !== 'question' && (wanted.options !== undefined || wanted.multi !== undefined)) throw new Error('Only a question has options.')
    if (kind !== 'requirement' && wanted.check !== undefined) throw new Error('Only a requirement has a check.')
    if (kind !== 'reference' && wanted.reference !== undefined) throw new Error('Only a reference has a file.')
    const question = kind === 'question' ? readQuestion(wanted) : undefined
    const check = wanted.check === undefined ? undefined : readCheck(wanted.check, scope)
    const reference = wanted.reference === undefined ? undefined : readReference(wanted.reference, who)
    if (held.view.entries.length + held.view.kept.length >= MOST_ENTRIES) {
      throw new Error(`A project's brief holds at most ${MOST_ENTRIES} entries, and this one has that many. Remove one to make room.`)
    }
    const number = (held.given.id = Math.max(held.given.id + 1, held.view.next))
    const seq = this.nextSeq(held)
    const entry: Stored = {
      id: `E${number}`,
      kind,
      scope,
      text,
      by,
      madeAt: now(),
      ...(adopted === undefined ? {} : { adopted }),
      ...(who.by === 'agent' && who.turn ? { turn: { ...who.turn } } : {}),
      ...(check ? { check, ...(adopted === undefined ? this.stampOfCheck(held, scope, check, drawn) : this.stampOfBrought(held, scope, check)) } : {}),
      ...(question ? { question } : {}),
      ...(reference ? { reference } : {}),
      seq
    }
    // An id that this run gave and took back may be above `next` of the file, which is then moved past it.
    const written = this.commit(held, (file) => ({ ...file, next: Math.max(file.next, number + 1), seq: Math.max(file.seq, seq), entries: [...file.entries, entry] }))
    return { entry: this.out(held, entry), written }
  }

  /** Other words, another check, or none (`check: null`). Claude's earlier words are kept. */
  async edit(projectId: string, id: string, change: { text?: string; check?: EntryCheck | null }, who: Who): Promise<Entry> {
    const held = this.writable(projectId)
    const was = this.allowed(held, id, who, 'edit')
    const { text } = change
    if (text !== undefined) {
      const wrong = textProblem(text, "An entry's text", 'An entry has a text.')
      if (wrong !== null) throw new Error(wrong)
    }
    let check = was.check
    if (change.check === null) check = undefined
    else if (change.check !== undefined) {
      if (was.kind !== 'requirement') throw new Error('Only a requirement has a check.')
      check = readCheck(change.check, was.scope)
    }
    const newText = text !== undefined && text !== was.text
    // A check whose refs nothing here named is named by being set, though it says what it said.
    const named = was.unnamed !== undefined && !!change.check
    const newCheck = named || JSON.stringify(check) !== JSON.stringify(was.check)
    if (!newText && !newCheck) return this.out(held, was)
    const at = now()
    // Of another check, the refs are named now: what was known of the old one's goes with it.
    const stamp = newCheck && check ? this.stampOfCheck(held, was.scope, check) : {}
    return this.change(
      held,
      id,
      (entry) => {
        const { check: _check, turn, ...rest } = entry
        if (newCheck) {
          delete rest.of
          delete rest.carried
          delete rest.lost
          delete rest.unnamed
        }
        const next: Stored = { ...rest, ...stamp, text: newText ? text : entry.text, changedAt: at, ...(newCheck ? (check ? { check } : {}) : entry.check ? { check: entry.check } : {}) }
        if (who.by !== 'agent') return turn ? { ...next, turn } : next
        if (who.turn) next.turn = { ...who.turn }
        if (newText) next.was = [...(entry.was ?? []), { text: entry.text, at: entry.changedAt ?? entry.madeAt, ...(turn ? { turn } : {}) }].slice(-MAX_WAS)
        return next
      },
      newCheck ? [id] : []
    )
  }

  /**
   * The host's, after a new build: an entry's check with its refs carried, or with the one that has no like said
   * (`main/carry.ts`). It changes no author, text or time. Nothing for an entry that is gone or has another check than
   * `was` by now.
   */
  async carry(projectId: string, id: string, was: EntryCheck, { check, of, carried, lost }: CarriedCheck): Promise<void> {
    const held = this.writable(projectId)
    const entry = held.view.entries.find((one) => one.id === id)
    if (!entry?.check || JSON.stringify(entry.check) !== JSON.stringify(was)) return
    await this.change(held, id, (stored) => ({
      ...stored,
      check: structuredClone(check),
      of: { ...of },
      ...(carried ? { carried: { ...carried } } : {}),
      ...(lost ? { lost: { ...lost } } : {})
    }))
  }

  async remove(projectId: string, id: string, who: Who): Promise<void> {
    const held = this.writable(projectId)
    await this.without(held, [this.allowed(held, id, who, 'remove')])
  }

  /** "Make it yours": an entry of Claude's becomes the person's, and keeps who wrote it first. */
  async adopt(projectId: string, id: string): Promise<Entry> {
    const held = this.writable(projectId)
    this.allowed(held, id, { by: 'person' }, 'adopt')
    const at = now()
    return this.change(held, id, ({ turn, ...entry }) => ({
      ...entry,
      by: 'person',
      changedAt: at,
      from: { by: 'agent', at: entry.madeAt, ...(turn ? { turn } : {}) }
    }))
  }

  /**
   * Flips the question in memory before it returns a promise, so that of two answers the first wins. With `told` false,
   * the next prompt carries the answer.
   */
  answer(projectId: string, id: string, answer: string, where: 'chat' | 'list' | 'agent', told: boolean): { entry: Entry; written: Promise<void> } | { refusal: string } {
    let held: Held
    try {
      held = this.writable(projectId)
      // Whoever answers, the rule is the same: anyone answers a question that is open.
      this.allowed(held, id, { by: 'person' }, 'answer')
    } catch (e) {
      return { refusal: said(e) }
    }
    const wrong = textProblem(answer, 'An answer', 'An answer says something.')
    if (wrong !== null) return { refusal: wrong }
    const at = now()
    const seq = this.nextSeq(held)
    if (!told) held.state.untold = [...held.state.untold.filter((one) => one !== id), id]
    const written = this.commit(
      held,
      changing(id, seq, (entry) => ({ ...entry, changedAt: at, question: { ...entry.question!, state: 'answered', answer, answeredAt: at, where } })),
      () => (held.state.untold = held.state.untold.filter((one) => one !== id))
    )
    return { entry: this.out(held, held.view.entries.find((entry) => entry.id === id)!), written }
  }

  /** Answers given with `told` false that the agent has had since, by another way than a prompt. */
  markTold(projectId: string, ids: readonly string[]): void {
    const held = this.held.get(projectId)
    if (!held || !held.state.untold.some((id) => ids.includes(id))) return
    held.state.untold = held.state.untold.filter((id) => !ids.includes(id))
    this.saveBehind(held)
  }

  /** A question that waits for no answer any more, with `why` when there is something to say of it. */
  async drop(projectId: string, id: string, who: Who, why?: string): Promise<Entry> {
    const held = this.writable(projectId)
    this.allowed(held, id, who, 'drop')
    const at = now()
    return this.change(held, id, (entry) => ({ ...entry, changedAt: at, question: { ...entry.question!, state: 'dropped', ...(why === undefined ? {} : { why }) } }))
  }

  /** A question to another scope (`mayChange` 'move'); the text is not changed. */
  async move(projectId: string, id: string, scope: EntryScope, who: Who): Promise<Entry> {
    const held = this.writable(projectId)
    const was = this.allowed(held, id, who, 'move')
    const wanted = this.scopeThere(held, scope)
    if (sameScope(was.scope, wanted)) return this.out(held, was)
    const at = now()
    return this.change(held, id, (entry) => ({ ...entry, scope: wanted, changedAt: at }))
  }

  /** The host's, into `brief-state.json`; `brief.json` is not written. Nothing for an entry that has no check, or is gone. */
  async setVerdict(projectId: string, id: string, verdict: Verdict): Promise<void> {
    const held = this.of(projectId)
    if (held.refusal !== undefined || !held.view.entries.some((entry) => entry.id === id && entry.check)) return
    held.state.verdicts = { ...held.state.verdicts, [id]: structuredClone(verdict) }
    this.told(held)
    await this.tracked(inLine(lines, held.project.dir, () => this.saveState(held)))
  }

  /** Removes the entries of a scope, for a link that was removed: all of them, or those `only` one author has now. */
  async removeScope(projectId: string, scope: EntryScope, only?: Entry['by']): Promise<number> {
    const held = this.writable(projectId)
    const there = held.view.entries.filter((entry) => sameScope(entry.scope, scope) && (only === undefined || entry.by === only))
    if (there.length) await this.without(held, there)
    return there.length
  }

  /**
   * What the next prompt tells: the person's entries changed since, and the answers not told. Marks them told. It
   * answers at once, so that two prompts never tell one thing, and writes behind.
   */
  takeNews(projectId: string): { changed: Entry[]; answered: Entry[] } {
    const held = this.held.get(projectId)
    if (!held || held.refusal !== undefined) return { changed: [], answered: [] }
    const { entries } = held.view
    const answered = held.state.untold.flatMap((id) => entries.filter((entry) => entry.id === id))
    const changed = entries
      .filter(
        (entry) =>
          entry.by === 'person' &&
          held.state.told[entry.id] !== markOf(entry) &&
          // One whose last change is its answer is told as an answer, or the answer was told where it was given.
          !(entry.question?.state === 'answered' && entry.question.answeredAt === entry.changedAt)
      )
      .sort((a, b) => a.seq - b.seq)
    if (changed.length || answered.length) {
      held.state.told = { ...held.state.told, ...Object.fromEntries(changed.map((entry) => [entry.id, markOf(entry)])) }
      held.state.untold = []
      this.saveBehind(held)
    }
    return { changed: changed.map((entry) => this.out(held, entry)), answered: answered.map((entry) => this.out(held, entry)) }
  }

  /**
   * Marks an entry told, for one whose text is sent as a prompt itself, so that the line beside it does not name it as
   * new. Answers what takes that back, for a prompt that was not taken. Nothing for an entry that is not there.
   */
  asPrompt(projectId: string, id: string): () => void {
    const held = this.held.get(projectId)
    const entry = held?.view.entries.find((one) => one.id === id)
    if (!held || held.refusal !== undefined || !entry) return () => {}
    const { [id]: before, ...others } = held.state.told
    held.state.told = { ...others, [id]: markOf(entry) }
    this.saveBehind(held)
    return () => {
      const { [id]: _marked, ...rest } = held.state.told
      held.state.told = before === undefined ? rest : { ...rest, [id]: before }
      this.saveBehind(held)
    }
  }

  /** Told of each change, with all the project's entries as they stand. */
  onChange(fn: (projectId: string, entries: Entry[]) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** What is still being written, which never rejects; null at rest. */
  writing(): Promise<void> | null {
    return this.writes.size ? Promise.allSettled([...this.writes]).then(() => {}) : null
  }

  private of(projectId: string): Held {
    const held = this.held.get(projectId)
    if (!held || !this.deps.project(projectId)) throw new Error(NOT_OPEN)
    return held
  }

  /** The open project, when its `brief.json` may be changed. */
  private writable(projectId: string): Held {
    const held = this.of(projectId)
    if (held.refusal !== undefined) throw new Error(held.refusal)
    return held
  }

  private allowed(held: Held, id: string, who: Who, what: Parameters<typeof mayChange>[2]): Stored {
    const entry = held.view.entries.find((one) => one.id === id)
    if (!entry) throw new Error(`There is no entry ${JSON.stringify(String(id).slice(0, 20))}.`)
    const why = mayChange(entry, who, what)
    if (why !== null) throw new Error(why)
    return entry
  }

  /** A scope that is in the project now. */
  private scopeThere(held: Held, value: unknown): EntryScope {
    const scope = readScope(value)
    if (scope.on === 'project') return scope
    const { items, links } = this.deps.scopes(held.project)
    const [id, there] = scope.on === 'item' ? [scope.item, items] : [scope.link, links]
    if (!there.has(id)) throw new Error(`There is no ${scope.on} ${JSON.stringify(id.slice(0, 60))} in this project.`)
    return scope
  }

  /** The host's `of` for a check set now; nothing when no ref of it names something of a build. */
  private stampOfCheck(held: Held, scope: EntryScope, check: EntryCheck, drawn?: Record<string, unknown>): Pick<Entry, 'of'> {
    const of = this.deps.namedBy?.(held.project, scope, check, drawn) ?? {}
    return Object.keys(of).length ? { of } : {}
  }

  /**
   * That of an entry brought over with a folder: what it names was named in no build here, so no build is kept beside
   * it. A ref that is of one build is noted instead, and the check is not run (`Checker`); one that lasts needs nothing.
   */
  private stampOfBrought(held: Held, scope: EntryScope, check: EntryCheck): Pick<Entry, 'unnamed'> {
    const [unnamed] = this.deps.ofOneBuild?.(held.project, scope, check) ?? []
    return unnamed === undefined ? {} : { unnamed }
  }

  private nextSeq(held: Held): number {
    return (held.given.seq = Math.max(held.given.seq, held.view.seq) + 1)
  }

  /** An entry as it is handed out: a copy, without its `seq`, with its verdict. */
  private out(held: Held, stored: Stored): Entry {
    const { seq: _seq, ...entry } = stored
    return structuredClone(entry.check ? { ...entry, verdict: held.state.verdicts[entry.id] ?? NOT_CHECKED } : entry)
  }

  /** Changes one entry, and answers it as it then stands. `stale` are the ids whose verdicts the change makes untrue. */
  private async change(held: Held, id: string, next: (entry: Stored) => Stored, stale: string[] = []): Promise<Entry> {
    const change = changing(id, this.nextSeq(held), next)
    const back = this.dropVerdicts(held, stale)
    const written = this.commit(held, change, back)
    // As it is held now: a change made while this one is written is not its answer.
    const entry = this.out(held, held.view.entries.find((one) => one.id === id)!)
    await written
    return entry
  }

  /**
   * Takes verdicts out, and answers what puts them back, unless a new one is there by then. None is put back once the
   * file has been found changed outside: its entry may have another check by now.
   */
  private dropVerdicts(held: Held, ids: string[]): () => void {
    const dropped = ids.flatMap((id) => (held.state.verdicts[id] ? [[id, held.state.verdicts[id]] as const] : []))
    for (const [id] of dropped) delete held.state.verdicts[id]
    const { read } = held
    return () => {
      if (held.read !== read) return
      for (const [id, verdict] of dropped) held.state.verdicts[id] ??= verdict
    }
  }

  private async without(held: Held, gone: Stored[]): Promise<void> {
    const ids = new Set(gone.map((entry) => entry.id))
    const seq = this.nextSeq(held)
    const back = this.dropVerdicts(held, [...ids])
    const untold = held.state.untold.filter((id) => ids.has(id))
    held.state.untold = held.state.untold.filter((id) => !ids.has(id))
    await this.commit(
      held,
      (file) => ({ ...file, seq: Math.max(file.seq, seq), entries: file.entries.filter((entry) => !ids.has(entry.id)) }),
      () => {
        back()
        held.state.untold = [...held.state.untold, ...untold]
      }
    )
    await this.deleteUnnamed(held, gone.flatMap((entry) => entry.reference?.file ?? []))
  }

  /** The files of references that no entry names any more, those that are kept and not read too. */
  private async deleteUnnamed(held: Held, files: string[]): Promise<void> {
    for (const file of new Set(files)) {
      await inLine(lines, held.project.dir, async () => {
        const named = referenceIn(held.view, file) !== null
        // The entry is gone whether its file goes or not.
        if (!named) await deleteReference(held.project, file).catch((e: unknown) => console.error(e))
      })
    }
  }

  /** Holds a change at once and writes it. One whose write fails is taken back (`back`: what else it had changed). */
  private commit(held: Held, change: Change, back?: () => void): Promise<void> {
    held.pending.push(change)
    held.view = change(held.view) ?? held.view
    this.told(held)
    const since = held.read
    const done = inLine(lines, held.project.dir, async () => {
      await this.write(held, change, since)
      // The entries are on the disk whether what is derived of them gets there or not.
      await this.saveState(held).catch((e: unknown) => console.error(e))
    }).catch((e: unknown) => {
      held.pending = held.pending.filter((one) => one !== change)
      held.view = held.pending.reduce((file, one) => one(file) ?? file, held.file)
      back?.()
      this.told(held)
      throw e
    })
    return this.tracked(done)
  }

  private async write(held: Held, change: Change, since: number): Promise<void> {
    if (since !== held.read) throw new Error(CHANGED_OUTSIDE)
    if (held.refusal !== undefined) throw new Error(held.refusal)
    const { project } = held
    const path = pathOf(project, BRIEF_FILE)
    // A folder that is not MOLDA's own is not looked through.
    await ownFolder(project.dir)
    const stands = await stampOf(path)
    if (stands?.size !== held.stamp?.size || stands?.mtimeMs !== held.stamp?.mtimeMs) {
      await this.readAgain(held)
      this.deps.notices.notify(`brief-changed:${path}:${stands?.mtimeMs ?? 'gone'}`, `${path} was changed outside ${APP_TITLE}, so ${APP_TITLE} did not write over it. It now shows the file as it is.`)
      throw new Error(CHANGED_OUTSIDE)
    }
    const next = change(held.file)
    if (!next) throw new Error('That change was not saved, since the entry it changes was not.')
    const text = writeBriefFile(next)
    if (Buffer.byteLength(text) > MAX_BRIEF_BYTES) {
      throw new Error(`${path} would be over ${MAX_BRIEF_BYTES / 1024 / 1024} MB, which is more than ${APP_TITLE} reads, so it is not written. Remove entries that are done with.`)
    }
    await writeOwn(project.dir, BRIEF_FILE, text)
    held.stamp = await stampOf(path)
    held.file = next
    held.pending = held.pending.filter((one) => one !== change)
  }

  /** Takes the file as it is now. The changes on their way were made to the old one, and are refused. */
  private async readAgain(held: Held): Promise<void> {
    const before = new Map(held.view.entries.map((entry) => [entry.id, JSON.stringify([entry.scope, entry.check])]))
    const read = await this.readFileOf(held.project)
    held.file = held.view = read.file
    held.stamp = read.stamp
    held.refusal = read.refusal
    held.pending = []
    held.read++
    const changed = read.file.entries.filter((entry) => before.get(entry.id) !== JSON.stringify([entry.scope, entry.check]))
    this.dropVerdicts(held, changed.map((entry) => entry.id))
    this.fit(held)
    this.told(held)
  }

  /** Holds the state to the entries there are: it may be older or newer than the file, which git and the person change. */
  private fit(held: Held): void {
    const { entries } = held.file
    const checked = new Set(entries.filter((entry) => entry.check).map((entry) => entry.id))
    const answered = new Set(entries.filter((entry) => entry.question?.state === 'answered').map((entry) => entry.id))
    held.state = {
      ...held.state,
      verdicts: Object.fromEntries(Object.entries(held.state.verdicts).filter(([id]) => checked.has(id))),
      untold: held.state.untold.filter((id) => answered.has(id))
    }
  }

  private async readState(held: Held): Promise<void> {
    const { dir } = held.project
    if ((await whyNotOwn(dir).catch(said)) !== null) return
    const path = pathOf(held.project, BRIEF_STATE_FILE)
    let missing = false
    let text: string | null = null
    try {
      text = await readText(path)
    } catch (e) {
      missing = (e as NodeJS.ErrnoException).code === 'ENOENT'
    }
    const state = text === null ? null : readBriefState(text)
    if (state) {
      held.state = state
      held.stateText = text!
      this.fit(held)
      return
    }
    // No state: nothing new to tell, but the answers given in a list that no prompt can have carried.
    const [newest] = await listPrompts(dir, { most: 1 }).catch(() => [])
    held.state.untold = held.file.entries
      .filter(({ question }) => question?.state === 'answered' && question.where === 'list' && Date.parse(question.answeredAt ?? '') > (newest?.at ?? 0))
      .map((entry) => entry.id)
    // One that is there is not the person's: it is written over. With none, nothing is written for looking.
    if (!missing) await this.saveState(held).catch((e: unknown) => console.error(e))
  }

  /** Writes what was told, with no one waiting: a write that fails tells it again after a restart, which loses nothing. */
  private saveBehind(held: Held): void {
    void this.tracked(inLine(lines, held.project.dir, () => this.saveState(held))).catch((e: unknown) => console.error(e))
  }

  /** Writes the state as it stands now, when the disk does not have it. Asked in the project's line only. */
  private async saveState(held: Held): Promise<void> {
    if (held.refusal !== undefined) return
    const text = writeBriefState(held.state)
    if (text === held.stateText) return
    const { dir } = held.project
    await ownFolder(dir)
    if (!held.ignored) {
      await ensureIgnored(dir, [BRIEF_STATE_FILE])
      held.ignored = true
    }
    await writeOwn(dir, BRIEF_STATE_FILE, text)
    held.stateText = text
  }

  private async readFileOf(project: ProjectInfo): Promise<Read> {
    const none: Read = { file: emptyFile(), stamp: null }
    // Not MOLDA's own: nothing is read through it, and a write says why.
    if ((await whyNotOwn(project.dir).catch(said)) !== null) return none
    const path = pathOf(project, BRIEF_FILE)
    let stamp: Stamp = null
    try {
      // Before it is read, so that a change made while it is read is seen at the next write.
      stamp = await stampOf(path)
      if (!stamp) return none
      const read = readBriefFile(await readText(path))
      if (read.ok) {
        if (read.problems.length) this.tellKept(path, stamp, read.problems)
        return { file: read.file, stamp }
      }
      if (read.newer === undefined) throw new Error(read.problem)
      const refusal = `${BRIEF_FILE} was written by a newer ${APP_TITLE} (format ${read.newer}). This one reads format ${BRIEF_FORMAT}, so it shows no entries and changes none.`
      this.deps.notices.notify(`brief-newer:${path}`, `${path}: ${refusal}`)
      return { ...none, stamp, refusal }
    } catch (e) {
      return this.moveAside(project, path, stamp, oneLine(said(e)))
    }
  }

  /** One notice of the entries that are kept and not shown, once for each state of the file. */
  private tellKept(path: string, { mtimeMs }: NonNullable<Stamp>, problems: string[]): void {
    const more = problems.length - MOST_PROBLEMS_TOLD
    const told = problems.slice(0, MOST_PROBLEMS_TOLD).join(' ')
    this.deps.notices.notify(`brief-kept:${path}:${mtimeMs}`, `${path}: ${told}${more > 0 ? ` And ${more} more.` : ''}`)
  }

  /** Renames a file that cannot be used to `<name>.bad-<time>` beside it, and tells the person. Its ids are not given again. */
  private async moveAside(project: ProjectInfo, path: string, stamp: Stamp, why: string): Promise<Read> {
    const next = await nextAfter(path)
    const aside = `${path}.bad-${now().replace(/[:.]/g, '-')}`
    const told = (words: string): void => this.deps.notices.notify(`brief:${aside}`, `${path} cannot be read (${why}): ${words}`)
    const file = emptyFile(next)
    try {
      await rename(path, aside)
    } catch (e) {
      const refusal = `${APP_TITLE} will not write over ${path}, which it cannot read. Move it away and open the project again.`
      told(`and it could not be moved aside (${oneLine(said(e))}). ${refusal}`)
      return { file, stamp, refusal }
    }
    told(`it is kept as ${aside}, and the brief starts with no entries.`)
    // Written at once when the old one showed ids, so that a restart does not forget which were given.
    if (next === 1) return { file, stamp: null }
    await writeOwn(project.dir, BRIEF_FILE, writeBriefFile(file)).catch((e: unknown) => console.error(e))
    return { file, stamp: await stampOf(path).catch(() => null) }
  }

  private tracked<T>(work: Promise<T>): Promise<T> {
    this.writes.add(work)
    const over = (): void => void this.writes.delete(work)
    work.then(over, over)
    return work
  }

  private told(held: Held): void {
    const { id } = held.project
    if (this.held.get(id) !== held || !this.listeners.size) return
    const entries = this.list(id)
    for (const listener of this.listeners) {
      try {
        listener(id, entries)
      } catch (e) {
        // The entries are what they are whatever a listener makes of them.
        console.error(e)
      }
    }
  }
}

/** The answers on their way to projects that are not open, one at a time for each. */
const elsewhere = new Map<string, Promise<unknown>>()

/** For the Projects room: answers a question of a project that is not open, with this store's rules, and lets it go. */
export function answerElsewhere(project: ProjectInfo, id: string, answer: string, notices: Pick<Notices, 'notify'>): Promise<{ entry: Entry } | { refusal: string }> {
  return inLine(elsewhere, project.dir, async () => {
    const store = new BriefStore({ project: () => project, scopes: () => ({ items: new Set(), links: new Set() }), notices })
    try {
      await store.open(project)
      const got = store.answer(project.id, id, answer, 'list', false)
      if ('refusal' in got) return got
      await got.written
      return { entry: got.entry }
    } catch (e) {
      return { refusal: said(e) }
    }
  })
}
