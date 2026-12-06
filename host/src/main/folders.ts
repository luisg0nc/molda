// A folder a toolkit knows: a project folder with no `molda.json` is shown to every loaded toolkit's recognizer, and
// what one offers is the person's to take. A recognizer and an offer's `adopt` are a toolkit's code: one that throws,
// is slow or answers nonsense costs its own offer alone.
//
// Nothing is written for looking. An offer that is taken has its items and toolkit put into `molda.json` through
// `ProjectBook`, then its `adopt` is asked what the host writes for it: places, entries of the brief and marks, each
// stamped `adopted: <toolkit id>`. A folder with a `molda.json` is never offered.

import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Adopted, FolderOffer, Frame, ProjectRef } from '@molda/sdk'
import { APP_TITLE } from '../shared/app'
import type { OfferShown } from '../shared/bridge/folders'
import type { ProjectInfo } from '../shared/project'
import { PROJECT_FILE, type ItemEntry } from '../shared/projectFile'
import { itemIdProblem } from '../shared/ref'
import { said, within } from '../shared/within'
import type { BriefStore } from './brief/store'
import { spelled } from './exactName'
import type { MarkStore } from './marks'
import type { ProjectBook } from './projectFile'

export const RECOGNIZE_TIMEOUT_MS = 10_000
export const ADOPT_TIMEOUT_MS = 60_000
/** The most items and skipped folders one offer names, and the most lines an adoption says. */
const MOST_NAMED = 500
const MOST_LINES = 20
const LINE_LIMIT = 300
/** The most characters of what one prompt carries of the adoptions. */
const PROMPT_LIMIT = 600

export interface Recognizer {
  toolkit: string
  /** What the toolkit is called. */
  name: string
  /** The item kinds of its manifest. */
  kinds: ReadonlyArray<{ kind: string; name: string }>
  recognize(dir: string, ctx: { signal: AbortSignal }): Promise<FolderOffer | null>
}

export interface FoldersDeps {
  /** The recognizers of the toolkits that are loaded. */
  recognizers(): Recognizer[]
  /** The file of this project, if it is the one open. */
  book(project: ProjectInfo): ProjectBook | null
  brief: Pick<BriefStore, 'addBrought'>
  marks: Pick<MarkStore, 'add'>
  /** The requirement checks the toolkit of this id has registered. */
  checks(toolkit: string): ReadonlyMap<string, { kind: string }>
  /** The checks of the entries brought over are run. */
  checkSoon(project: ProjectInfo): void
  /** Tells the person, in the window. */
  notify(id: string, words: string): void
  log(id: string, message: string): void
}

interface Taken {
  from: Recognizer
  offer: FolderOffer
  shown: OfferShown
}

/** What is held of the one open project while it is asked about, offered and adopted. */
interface Held {
  project: ProjectInfo
  /** Aborts when the project is left. */
  left: AbortController
  /** What waits for the person; null while the toolkits are asked, and once it is answered. */
  offers: Taken[] | null
}

const oneLine = (words: string): string => words.replace(/\s+/g, ' ').trim().slice(0, LINE_LIMIT)
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const isTriple = (value: unknown): boolean => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))

const there = (path: string) => lstat(path).catch(() => null)

/** Whether anything at all is where the project's file goes. */
const hasFile = async (dir: string): Promise<boolean> => (await there(join(dir, PROJECT_FILE))) !== null

/** What has the shape of an offer: the toolkit's answer, of which nothing else is taken at its word. */
function isOffer(value: unknown): value is FolderOffer {
  if (!isObject(value) || !isText(value.says) || typeof value.adopt !== 'function') return false
  const { items, skipped } = value
  return (
    Array.isArray(items) &&
    items.length > 0 &&
    items.length <= MOST_NAMED &&
    items.every((one) => isObject(one) && typeof one.id === 'string' && typeof one.kind === 'string') &&
    Array.isArray(skipped) &&
    skipped.length <= MOST_NAMED &&
    skipped.every((one) => isObject(one) && typeof one.folder === 'string' && typeof one.why === 'string')
  )
}

/** Why an offer is not taken whole, for the person; null when every item of it can be. */
async function whyRefused(dir: string, from: Recognizer, items: FolderOffer['items']): Promise<string | null> {
  const seen: string[] = []
  for (const { id, kind } of items) {
    const wrong = itemIdProblem(id, seen)
    if (wrong !== null) return wrong.includes(`"${id}"`) ? wrong : `"${oneLine(id)}" is not an item id. ${wrong}`
    seen.push(id)
    if (!from.kinds.some((one) => one.kind === kind)) return `${from.name} has no item kind ${JSON.stringify(kind)}.`
    const name = await spelled(dir, id).catch(() => null)
    if (name && !name.exact && name.other !== null) return `there is no folder ${id}: it is there as ${name.other}, and must be named exactly ${id}.`
    if (!name?.exact) return `there is no folder ${id}.`
    // A link is no item's folder, wherever it leads.
    if (!(await there(join(dir, id)))?.isDirectory()) return `there is no folder ${id}.`
  }
  return null
}

export class Folders {
  private held: Held | null = null
  /** The lines the next prompt of a project is told of what was brought into it. */
  private readonly lines = new Map<string, string[]>()
  private readonly listeners = new Set<(projectId: string, offers: OfferShown[] | null) => void>()

  constructor(private readonly deps: FoldersDeps) {}

  /** What is offered of this project's folder and waits for the person; null for nothing. */
  offers(projectId: string): OfferShown[] | null {
    return this.held?.project.id === projectId ? (this.held.offers?.map((one) => structuredClone(one.shown)) ?? null) : null
  }

  onChange(fn: (projectId: string, offers: OfferShown[] | null) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** The project open now, or none: what is held of any other is let go, and its toolkits' signals abort. */
  keepOnly(projectId: string | null): void {
    for (const id of [...this.lines.keys()]) if (id !== projectId) this.lines.delete(id)
    if (this.held && this.held.project.id !== projectId) {
      this.held.left.abort()
      this.held = null
    }
  }

  /** Asks every recognizer at once about a project that was just opened, if its folder has no `molda.json`. It does not reject. */
  async ask(project: ProjectInfo): Promise<void> {
    this.keepOnly(project.id)
    if (await hasFile(project.dir)) return
    const asked = this.deps.recognizers().sort((a, b) => (a.toolkit < b.toolkit ? -1 : 1))
    if (asked.length === 0) return
    const held: Held = { project: { ...project }, left: new AbortController(), offers: null }
    this.held = held
    const answers = await Promise.all(asked.map((one) => this.recognized(held, one)))
    const offers = answers.filter((one) => one !== null)
    if (this.held !== held || offers.length === 0 || (await hasFile(project.dir))) return
    held.offers = offers
    this.tell(project.id)
  }

  /** The project's file has been written: one that is there now is a project's, and nothing is offered of it. */
  fileWritten(project: ProjectInfo): void {
    const { held } = this
    if (!held?.offers || held.project.id !== project.id) return
    void hasFile(project.dir).then((has) => {
      if (has && this.held === held && held.offers) this.settle(held)
    })
  }

  /** "Open it empty": nothing is written. */
  leave(projectId: string): void {
    if (this.held?.project.id === projectId && this.held.offers) this.settle(this.held)
  }

  /** Takes the offers of these toolkits, in the order shown. It rejects, writing nothing, when none can be. */
  async take(projectId: string, toolkits: readonly string[]): Promise<void> {
    const { held } = this
    if (!held?.offers || held.project.id !== projectId) throw new Error('Nothing is offered for this folder.')
    const { project } = held
    const waiting = held.offers
    const chosen = waiting.filter((one) => toolkits.includes(one.from.toolkit))
    // Gone from here on: one answer is taken.
    this.settle(held)
    if (chosen.length === 0) return
    if (await hasFile(project.dir)) throw new Error(`This folder has a ${PROJECT_FILE} now, so nothing was brought into it.`)

    /** The ids taken, each by what the toolkit that took it is called. */
    const taken = new Map<string, string>()
    for (const one of chosen) {
      const { from, offer } = one
      const clash = offer.items.find((item) => taken.has(item.id))
      if (clash) {
        this.deps.notify(`folder-offer:${project.dir}:${from.toolkit}:clash`, `${from.name}'s offer names ${clash.id}, which ${taken.get(clash.id)}'s took: it was not taken`)
        continue
      }
      // The folder may have changed since it was looked at.
      const wrong = await whyRefused(project.dir, from, offer.items)
      if (wrong !== null) {
        this.refuse(project, from, wrong)
        continue
      }
      const book = this.deps.book(project)
      if (!book || held.left.signal.aborted) return
      try {
        await this.list(book, from, offer)
      } catch (e) {
        if (taken.size === 0) {
          // Nothing is written: the offer is the person's to answer again.
          if (this.held === held) {
            held.offers = waiting
            this.tell(project.id)
          }
          throw e
        }
        this.refuse(project, from, said(e))
        continue
      }
      for (const item of offer.items) taken.set(item.id, from.name)
      await this.adopt(held, one)
    }
  }

  /** The line of what was brought in, for the next prompt, which is then said; '' for none. */
  takeLine(projectId: string): string {
    const lines = this.lines.get(projectId)
    if (!lines) return ''
    this.lines.delete(projectId)
    const all = lines.join('\n')
    return all.length > PROMPT_LIMIT ? `${all.slice(0, PROMPT_LIMIT - 1)}…` : all
  }

  private settle(held: Held): void {
    held.offers = null
    this.tell(held.project.id)
  }

  private tell(projectId: string): void {
    const offers = this.offers(projectId)
    for (const listener of this.listeners) {
      try {
        listener(projectId, offers)
      } catch (e) {
        console.error(e)
      }
    }
  }

  private refuse(project: ProjectInfo, { toolkit, name }: Recognizer, why: string): void {
    this.deps.notify(`folder-offer:${project.dir}:${toolkit}`, `${name}'s offer was not taken: ${why}`)
  }

  /** What one recognizer offers; null for nothing, and for what is no offer, which the log says. */
  private async recognized({ project, left }: Held, from: Recognizer): Promise<Taken | null> {
    const slow = new AbortController()
    const signal = AbortSignal.any([left.signal, slow.signal])
    let answer: unknown
    try {
      const done = await within((async () => from.recognize(project.dir, { signal }))(), RECOGNIZE_TIMEOUT_MS)
      if (!done) {
        slow.abort()
        this.deps.log(from.toolkit, `its recognizer did not answer in ${RECOGNIZE_TIMEOUT_MS / 1000} s`)
        return null
      }
      answer = done.value
    } catch (e) {
      this.deps.log(from.toolkit, `its recognizer failed: ${said(e)}`)
      return null
    }
    if (answer === null || answer === undefined || left.signal.aborted) return null
    if (!isOffer(answer)) {
      this.deps.log(from.toolkit, 'its recognizer answered what is no offer')
      return null
    }
    // A copy of what is shown and written: what the toolkit keeps hold of stays its own. `adopt` is called on its answer.
    const items = answer.items.map(({ id, kind }) => ({ id, kind }))
    const skipped = answer.skipped.map(({ folder, why }) => ({ folder: oneLine(folder), why: oneLine(why) }))
    const wrong = await whyRefused(project.dir, from, items)
    if (wrong !== null) {
      this.refuse(project, from, wrong)
      return null
    }
    return {
      from,
      offer: { says: oneLine(answer.says), items, skipped, adopt: (...args) => answer.adopt(...args) } as FolderOffer,
      shown: {
        toolkit: from.toolkit,
        name: from.name,
        says: oneLine(answer.says),
        items: items.map(({ id, kind }) => ({ id, kind, kindName: from.kinds.find((one) => one.kind === kind)!.name })),
        skipped
      }
    }
  }

  /** The offer's items and toolkit into `molda.json`. */
  private list(book: ProjectBook, { toolkit }: Recognizer, offer: FolderOffer): Promise<void> {
    return book.change((file) => {
      const items: ItemEntry[] = [...file.items]
      for (const { id, kind } of offer.items) {
        const wrong = itemIdProblem(id, items.map((item) => item.id), file.links.map((link) => link.id))
        if (wrong !== null) throw new Error(wrong)
        items.push({ id, toolkit, kind, folder: id, frame: null, extra: {} })
      }
      return { ...file, items, toolkits: file.toolkits.includes(toolkit) ? file.toolkits : [...file.toolkits, toolkit] }
    })
  }

  /** Asks the offer to adopt, and writes what it answers. What it cannot have written is left out, and said. */
  private async adopt(held: Held, { from, offer }: Taken): Promise<void> {
    const { project, left } = held
    const slow = new AbortController()
    const signal = AbortSignal.any([left.signal, slow.signal])
    const ref: ProjectRef = { id: project.id, dir: project.dir, name: project.name }
    let answer: unknown
    try {
      const done = await within((async () => offer.adopt(ref, { signal }))(), ADOPT_TIMEOUT_MS)
      if (!done) {
        slow.abort()
        throw new Error(`it did not answer in ${ADOPT_TIMEOUT_MS / 1000} s`)
      }
      answer = done.value
      if (!isObject(answer)) throw new Error(`it gave no answer ${APP_TITLE} could read`)
    } catch (e) {
      if (left.signal.aborted) return
      this.deps.notify(`folder-adopt:${project.dir}:${from.toolkit}`, `${from.name} made its items, but could not bring over the rest: ${oneLine(said(e))}`)
      return
    }
    // The project may have been left while the toolkit worked: nothing more is written for it.
    if (left.signal.aborted || !this.deps.book(project)) return
    const out = await this.write(project, from, offer, answer as unknown as Partial<Adopted>)
    this.deps.checkSoon(project)

    const lines = [...listOf((answer as { lines?: unknown }).lines).filter(isText).slice(0, MOST_LINES).map(oneLine), ...out.slice(0, MOST_LINES)]
    if (out.length > MOST_LINES) lines.push(`${out.length - MOST_LINES} more were left out.`)
    if (lines.length === 0) return
    const words = lines.join(' ')
    this.deps.notify(`folder-adopt:${project.dir}:${from.toolkit}`, `${from.name} brought this folder in. ${words}`)
    this.lines.set(project.id, [...(this.lines.get(project.id) ?? []), `Brought into this project from its folder, by ${from.name}: ${words}`])
  }

  /** Writes the places, the entries and the marks of an adoption, and answers a line for each that was left out. */
  private async write(project: ProjectInfo, from: Recognizer, offer: FolderOffer, { entries, marks, frames }: Partial<Adopted>): Promise<string[]> {
    const out: string[] = []
    const kinds = new Map(offer.items.map((item) => [item.id, item.kind]))
    const leftOut = (what: string, why: string): void => void out.push(oneLine(`${what} was left out: ${why.replace(/\.$/, '')}.`))
    const notMine = 'it is not an item of this offer'

    const places = new Map<string, Frame>()
    for (const [id, frame] of Object.entries(isObject(frames) ? frames : {})) {
      const { position, rotation } = (isObject(frame) ? frame : {}) as Partial<Frame>
      if (!kinds.has(id)) leftOut(`The place of ${id}`, notMine)
      else if (!isTriple(position) || !isTriple(rotation)) leftOut(`The place of ${id}`, 'a position and a rotation are each three numbers')
      else places.set(id, { position: [...position!], rotation: [...rotation!] })
    }
    const book = this.deps.book(project)
    if (places.size && book) {
      await book
        .change((file) => ({ ...file, items: file.items.map((item) => (places.has(item.id) ? { ...item, frame: places.get(item.id)! } : item)) }))
        .catch((e: unknown) => leftOut('Where the items stand', said(e)))
    }

    for (const raw of listOf(entries)) {
      const { item, kind, text, by, check } = (isObject(raw) ? raw : {}) as Record<string, unknown>
      const what = `An entry on ${typeof item === 'string' ? item : 'no item'}`
      if (typeof item !== 'string' || !kinds.has(item)) leftOut(what, notMine)
      else if (kind !== 'words' && kind !== 'requirement' && kind !== 'decision') leftOut(what, 'an entry that is brought over is words, a requirement or a decision')
      else if (by !== 'person' && by !== 'agent') leftOut(what, 'it says no one wrote it')
      else if (!isText(text)) leftOut(what, 'it has no words')
      else {
        let own: { test: 'toolkit'; toolkit: string; check: string; params: Record<string, unknown> } | undefined
        if (check !== undefined) {
          const { check: id, params } = (isObject(check) ? check : {}) as Record<string, unknown>
          // Its own toolkit's alone, for this item's kind: a toolkit brings no check of another's.
          if (typeof id !== 'string' || this.deps.checks(from.toolkit).get(id)?.kind !== kinds.get(item)) {
            leftOut(what, `${JSON.stringify(id ?? null)} is not a check of ${from.name}`)
            continue
          }
          own = { test: 'toolkit', toolkit: from.toolkit, check: id, params: params as Record<string, unknown> }
        }
        await this.deps.brief
          .addBrought(project.id, { kind, scope: { on: 'item', item }, text, ...(own ? { check: own } : {}) }, by, from.toolkit)
          .catch((e: unknown) => leftOut(what, said(e)))
      }
    }

    for (const raw of listOf(marks)) {
      const { item, note, anchor, by } = (isObject(raw) ? raw : {}) as Record<string, unknown>
      const what = `A mark on ${typeof item === 'string' ? item : 'no item'}`
      if (typeof item !== 'string' || !kinds.has(item)) leftOut(what, notMine)
      else if (by !== 'person' && by !== 'agent') leftOut(what, 'it says no one put it')
      else {
        await this.deps.marks
          .add(project.id, { item, note: note as string, anchor: anchor as never, by, adopted: from.toolkit })
          .catch((e: unknown) => leftOut(what, said(e)))
      }
    }
    return out
  }
}
