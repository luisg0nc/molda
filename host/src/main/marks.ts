// The marks of the open project: pins the person and the agent put on things. The host's, kept in
// `<project>/.molda/marks.json`, and held here from when the project opens, so that a prompt takes the drafts at once.
// And the line a prompt says the marks it carries in.
//
// A change is held as soon as it is made. What is held is the marks as they were last read or written, with the changes
// still on their way over them: each is written on top of those that were, so one that fails is taken back alone and is
// in no later write, as with the brief (`brief/store.ts`).

import { lstat, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { Mark } from '@molda/sdk'
import { z } from 'zod'
import { APP_TITLE, toolName } from '../shared/app'
import { withMadeAt } from '../shared/madeAt'
import { type HostMark, markWhere, MOST_MARKS, type NewMark, noteProblem, readAnchor } from '../shared/marks'
import type { ProjectInfo } from '../shared/project'
import { parseView } from '../shared/views'
import { said } from '../shared/within'
import type { StampDeps } from './carry'
import type { Notices } from './notices'
import { FOLDER, whyNotOwn, writeOwn } from './own'

const FILE = 'marks.json'
/**
 * No more of a file than this is read, and none larger is written. The open marks are far under it; the resolved ones,
 * which are all kept, could pass it in time.
 */
export const MAX_FILE_BYTES = 32 * 1024 * 1024

export interface NewMarkBy extends NewMark {
  by: Mark['by']
  /** Of one a toolkit brought over with a folder: the toolkit's id. */
  adopted?: string
}

export interface MarkFilter {
  status?: Mark['status']
  item?: string
}

export interface MarksDeps extends StampDeps {
  /** The open project of this id. */
  project(id: string): ProjectInfo | undefined
  /** The items of the open project, each with its views. */
  items(project: ProjectInfo): Promise<Array<{ id: string; views: Array<{ id: string }> }>>
  notices: Pick<Notices, 'notify'>
}

/**
 * A mark's anchor in the scene as it is held: `of`, the host's own, is the build of its item the ref was named in, kept
 * beside a ref that is to be carried to later builds (`carry.ts`).
 */
type SceneAnchor = Extract<Mark['anchor'], { in: 'scene' }> & { of?: number }

const triple = z.tuple([z.number(), z.number(), z.number()])
// What a mark has beside these is kept as it is.
const markSchema = z.looseObject({
  id: z.string().regex(/^[1-9]\d{0,8}$/),
  item: z.string(),
  kind: z.literal('pin'),
  note: z.string(),
  status: z.enum(['draft', 'sent', 'resolved']),
  by: z.enum(['person', 'agent']),
  madeAt: z.string(),
  anchor: z.discriminatedUnion('in', [
    z.looseObject({ in: z.literal('scene'), ref: z.string().nullable(), point: triple }),
    z.looseObject({ in: z.literal('view'), view: z.string(), data: z.unknown() })
  ]),
  resolution: z.string().optional(),
  adopted: z.string().optional()
})
const fileSchema = z.object({ format: z.literal(1), marks: z.array(z.preprocess(withMadeAt, markSchema)) })

/** A change to the marks as they stand; null when the mark it changes is not among them. */
type Change = (marks: Mark[]) => Mark[] | null

interface Read {
  project: ProjectInfo
  /** The marks as the file has them. */
  file: Mark[]
  /** Why its file must not be written over: it could not be read, nor moved aside. */
  keep?: string
}

/** What is held of one project. */
interface Held extends Read {
  /** `file`, with the changes of `pending` over it, and `sent` over those. */
  marks: Mark[]
  pending: Change[]
  /** The drafts a prompt has taken. They were sent, written or not, so every write from then on says so. */
  sent: Set<string>
  /** The last number given in this run: none is given again, though its mark was taken back. */
  given: number
}

const oneLine = (words: string): string => words.replace(/\s*\n\s*/g, ' ')

const changing =
  (id: string, change: (mark: Mark) => Mark): Change =>
  (marks) =>
    marks.some((mark) => mark.id === id) ? marks.map((mark) => (mark.id === id ? change(mark) : mark)) : null

const asSent = (marks: Mark[], sent: ReadonlySet<string>): Mark[] =>
  marks.map((mark) => (mark.status === 'draft' && sent.has(mark.id) ? { ...mark, status: 'sent' } : mark))

/** The work on each project's file, one piece at a time, whichever store it is of: a project reads what was written. */
const lines = new Map<string, Promise<unknown>>()
function inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
  const done = (lines.get(key) ?? Promise.resolve()).catch(() => {}).then(work)
  lines.set(key, done)
  const over = (): void => void (lines.get(key) === done && lines.delete(key))
  done.then(over, over)
  return done
}

export class MarkStore {
  /** By project id. */
  private readonly held = new Map<string, Held>()
  private readonly listeners = new Set<(projectId: string, marks: Mark[]) => void>()
  private readonly writes = new Set<Promise<void>>()

  constructor(private readonly deps: MarksDeps) {}

  /** Reads the marks of a project that is opened. It does not reject: a file that cannot be read is moved aside. */
  async open(project: ProjectInfo): Promise<void> {
    const read = await inLine(project.dir, () => this.read(project))
    const given = read.file.reduce((most, one) => Math.max(most, Number(one.id)), 0)
    this.held.set(project.id, { ...read, marks: read.file, pending: [], sent: new Set(), given })
  }

  /** The project open now, or none: what is held of any other is let go. */
  keepOnly(projectId: string | null): void {
    for (const id of [...this.held.keys()]) if (id !== projectId) this.held.delete(id)
  }

  /** The marks of a project, oldest first; none for one that is not open. */
  list(projectId: string, { status, item }: MarkFilter = {}): Mark[] {
    const all = this.held.get(projectId)?.marks ?? []
    return structuredClone(all.filter((mark) => (status === undefined || mark.status === status) && (item === undefined || mark.item === item)))
  }

  /** A new pin: the person's is a draft, which goes with the next prompt; the agent's is sent. */
  async add(projectId: string, { item, anchor, note, by, adopted, drawn }: NewMarkBy): Promise<Mark> {
    const { project } = this.of(projectId)
    const wrong = noteProblem(note)
    if (wrong !== null) throw new Error(wrong)
    const items = await this.deps.items(project)
    const on = items.find((one) => one.id === item)
    if (!on) {
      const there = parseView(String(item), items.map((one) => ({ id: one.id, views: [] })))
      throw new Error('problem' in there ? there.problem : `There is no item ${JSON.stringify(item)}.`)
    }
    const read = readAnchor(item, anchor, on.views.map((view) => view.id).filter((id) => id !== 'scene'))
    if (!read.ok) throw new Error(read.problem)
    // Asked again: the project may have been left, and from here on nothing is waited for before the mark is held.
    const held = this.of(projectId)
    if (held.marks.filter((one) => one.status !== 'resolved').length >= MOST_MARKS) {
      throw new Error(`A project holds at most ${MOST_MARKS} open marks, drafts and sent ones, and this one has that many. Resolve one to make room.`)
    }
    const of = read.anchor.in === 'scene' && read.anchor.ref !== null ? this.deps.builtOf?.(projectId, read.anchor.ref, drawn) : undefined
    const late = of !== undefined && of < (this.deps.latestGood?.(projectId, item) ?? of)
    const mark: HostMark = {
      ...(adopted === undefined ? {} : { adopted }),
      id: String(++held.given),
      item,
      kind: 'pin',
      note,
      status: by === 'agent' ? 'sent' : 'draft',
      by: by === 'agent' ? 'agent' : 'person',
      madeAt: new Date().toISOString(),
      anchor: of === undefined ? read.anchor : ({ ...read.anchor, of } as SceneAnchor)
    }
    // Held at once, so that a carry asked for now finds it.
    const written = this.commit(held, (marks) => [...marks, mark])
    if (late) this.deps.overtaken?.(projectId, item)
    await written
    return structuredClone(mark)
  }

  /** Another note for a draft. One that has gone to the agent stays as it was told. */
  async edit(projectId: string, id: string, note: string): Promise<Mark> {
    const held = this.of(projectId)
    const wrong = noteProblem(note)
    if (wrong !== null) throw new Error(wrong)
    return this.replace(held, id, (mark) => {
      if (mark.status !== 'draft') throw new Error(`Mark #${mark.id} is not a draft any more, so its note stays as it is.`)
      return { note }
    })
  }

  async resolve(projectId: string, id: string, resolution?: string): Promise<Mark> {
    const held = this.of(projectId)
    const wrong = resolution === undefined ? null : noteProblem(resolution)
    if (wrong !== null) throw new Error(wrong)
    return this.replace(held, id, (mark) => {
      if (mark.status === 'resolved') throw new Error(`Mark #${mark.id} is resolved already.`)
      return { status: 'resolved', ...(resolution ? { resolution } : {}) }
    })
  }

  /** The refs of the item that open marks are on, each with the mark and the build it is of. */
  refsHeld(projectId: string, item: string): Array<{ id: string; ref: string; build: number }> {
    return (this.held.get(projectId)?.marks ?? []).flatMap((mark) => {
      if (mark.status === 'resolved' || mark.item !== item || mark.anchor.in !== 'scene') return []
      const { ref, of } = mark.anchor as SceneAnchor
      return ref !== null && Number.isSafeInteger(of) ? [{ id: mark.id, ref, build: of! }] : []
    })
  }

  /**
   * What a mark's ref of build `was.build` has become in build `to`, written in its place. With no like the mark keeps
   * its point and the ref as it was said, and is carried no more. A mark whose ref is another by now is left alone.
   */
  async carry(projectId: string, id: string, was: { ref: string; build: number }, like: string | null, to: number): Promise<void> {
    const held = this.of(projectId)
    const due = (mark: Mark): boolean => {
      if (mark.id !== id || mark.status === 'resolved' || mark.anchor.in !== 'scene') return false
      const { ref, of } = mark.anchor as SceneAnchor
      return ref === was.ref && of === was.build
    }
    if (!held.marks.some(due)) return
    const moved = (mark: Mark): Mark => {
      if (!due(mark)) return mark
      const { of: _of, ...anchor } = mark.anchor as SceneAnchor
      return { ...mark, anchor: (like === null ? anchor : { ...anchor, ref: like, of: to }) as SceneAnchor }
    }
    await this.commit(held, changing(id, moved))
  }

  /**
   * The drafts, which are sent from now on: for the prompt that carries them. It answers at once, so that two prompts
   * never carry one mark, and writes behind; a write that fails is said to the person.
   */
  takeDrafts(projectId: string): Mark[] {
    const held = this.held.get(projectId)
    if (!held?.marks.some((mark) => mark.status === 'draft')) return []
    const drafts = new Set(held.marks.filter((mark) => mark.status === 'draft').map((mark) => mark.id))
    for (const id of drafts) held.sent.add(id)
    held.marks = asSent(held.marks, held.sent)
    const taken = held.marks.filter((mark) => drafts.has(mark.id))
    this.told(held)
    void this.write(held).catch((e: unknown) =>
      this.deps.notices.notify(
        `marks-write:${held.project.dir}`,
        `The marks sent with a prompt could not be written to ${this.path(held.project)}: ${oneLine(said(e))}`
      )
    )
    return structuredClone(taken)
  }

  /** Told of each change, with all the project's marks as they stand. */
  onChange(fn: (projectId: string, marks: Mark[]) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** What is still being written, which never rejects; null at rest. */
  writing(): Promise<void> | null {
    return this.writes.size ? Promise.allSettled([...this.writes]).then(() => {}) : null
  }

  private of(projectId: string): Held {
    const held = this.held.get(projectId)
    if (!held || !this.deps.project(projectId)) throw new Error('That project is not open.')
    return held
  }

  /** Sets on one mark what `next` says of it as it is held now, and answers it as it then stands. */
  private async replace(held: Held, id: string, next: (mark: Mark) => Partial<Mark>): Promise<Mark> {
    const wanted = String(id).replace(/^#/, '')
    const was = held.marks.find((mark) => mark.id === wanted)
    if (!was) throw new Error(`There is no mark ${JSON.stringify(wanted.slice(0, 20))}.`)
    const over = next(was)
    const mark: Mark = { ...was, ...over }
    await this.commit(held, changing(wanted, (one) => ({ ...one, ...over })))
    return structuredClone(mark)
  }

  private path({ dir }: ProjectInfo): string {
    return join(dir, FOLDER, FILE)
  }

  /** Holds a change at once and writes it. One whose write fails is taken back. */
  private commit(held: Held, change: Change): Promise<void> {
    held.pending.push(change)
    held.marks = asSent(change(held.marks) ?? held.marks, held.sent)
    this.told(held)
    return this.write(held, change)
  }

  /**
   * Writes, once what was asked before is over, the marks the file has then, with this change if there is one, and with
   * what prompts have taken.
   */
  private write(held: Held, change?: Change): Promise<void> {
    const done = inLine(held.project.dir, async () => {
      if (held.keep !== undefined) throw new Error(held.keep)
      const changed = change ? change(held.file) : held.file
      if (!changed) throw new Error('That change was not saved, since the mark it changes was not.')
      const next = asSent(changed, held.sent)
      const text = `${JSON.stringify({ format: 1, marks: next }, null, 2)}\n`
      if (Buffer.byteLength(text) > MAX_FILE_BYTES) {
        throw new Error(`${this.path(held.project)} would be over ${MAX_FILE_BYTES / 1024 / 1024} MB, which is more than ${APP_TITLE} reads, so it is not written. Take resolved marks out of it.`)
      }
      await writeOwn(held.project.dir, FILE, text)
      held.file = next
      held.pending = held.pending.filter((one) => one !== change)
    }).catch((e: unknown) => {
      if (change) {
        held.pending = held.pending.filter((one) => one !== change)
        held.marks = asSent(held.pending.reduce((marks, one) => one(marks) ?? marks, held.file), held.sent)
        this.told(held)
      }
      throw e
    })
    this.writes.add(done)
    const over = (): void => void this.writes.delete(done)
    done.then(over, over)
    return done
  }

  private told(held: Held): void {
    const { id } = held.project
    if (this.held.get(id) !== held) return
    for (const listener of this.listeners) {
      try {
        listener(id, this.list(id))
      } catch (e) {
        // The marks are what they are whatever a listener makes of them.
        console.error(e)
      }
    }
  }

  private async read(project: ProjectInfo): Promise<Read> {
    const none: Read = { project, file: [] }
    // Not MOLDA's own: nothing is read through it, and a write says why.
    if ((await whyNotOwn(project.dir).catch(said)) !== null) return none
    const path = this.path(project)
    try {
      const what = await lstat(path)
      if (!what.isFile()) throw new Error('it is not a plain file')
      if (what.size > MAX_FILE_BYTES) throw new Error(`it is over ${MAX_FILE_BYTES / 1024 / 1024} MB`)
      const read = fileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')))
      if (!read.success) {
        const [issue] = read.error.issues
        throw new Error(`${issue.path.join('.') || 'it'}: ${issue.message}`)
      }
      return { project, file: read.data.marks as Mark[] }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return none
      return this.moveAside(none, path, oneLine(said(e)))
    }
  }

  /** Renames a file that cannot be used to `<name>.bad-<time>` beside it, as the config is, and tells the person. */
  private async moveAside(held: Read, path: string, why: string): Promise<Read> {
    const aside = `${path}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`
    const told = (words: string): void => this.deps.notices.notify(`marks:${aside}`, `${path} cannot be read (${why}): ${words}`)
    try {
      await rename(path, aside)
    } catch (e) {
      const keep = `${APP_TITLE} will not write over ${path}, which it cannot read. Move it away and open the project again.`
      told(`and it could not be moved aside (${oneLine(said(e))}). ${keep}`)
      return { ...held, keep }
    }
    told(`it is kept as ${aside}, and the project starts with no marks.`)
    return held
  }
}

/** The most marks a prompt names; the rest are counted. */
export const MOST_IN_PROMPT = 10
/** The most characters of the line, which is the host's own and beside its other lines. */
export const MARKS_LINE_LIMIT = 900
/** The most characters of one note in it, when there is room, and the fewest while a mark can be left out instead. */
const NOTE_IN_PROMPT = 600
const SHORTEST_NOTE = 20

/** What a prompt is told of the marks it carries: one line, or '' for none. */
export function marksLine(marks: Mark[], hasItem: (id: string) => boolean): string {
  if (!marks.length) return ''
  const line = (count: number, limit: number): string => {
    const more = marks.length > count ? `, and ${marks.length - count} more: call ${toolName('marks')}` : ''
    let cut = false
    const entries = marks.slice(0, count).map((mark) => {
      const long = mark.note.length > limit
      cut ||= long
      const note = long ? `${mark.note.slice(0, limit - 1)}…` : mark.note
      return `#${mark.id} on ${markWhere(mark)}${hasItem(mark.item) ? '' : ' (missing item)'}: ${JSON.stringify(note)}`
    })
    return `Marks with this prompt: ${entries.join(', ')}${more}${cut ? ` (${toolName('marks')} has the long notes whole)` : ''}`
  }
  // The notes are cut first. Where the places alone are too long, fewer are named: a ref is never cut in two.
  let count = Math.min(marks.length, MOST_IN_PROMPT)
  let limit = NOTE_IN_PROMPT
  while (line(count, limit).length > MARKS_LINE_LIMIT) {
    if (limit > SHORTEST_NOTE) limit = Math.max(Math.floor(limit * 0.8), SHORTEST_NOTE)
    else if (count > 1) count--
    else if (limit > 1) limit = Math.floor(limit * 0.8)
    else break
  }
  return line(count, limit)
}
