// Making a set: the export's `make`, run as a job of the item into a folder the host made, from one good build; then its
// record, and what is pruned. Also what is asked of a toolkit about an export: its pieces and its advice.

import type { BuildRecord, CheckBuild, ExportDef, ItemInfo, JobEnd } from '@molda/sdk'
import { z } from 'zod'
import { EXPORT_WORDS, type ExportOffered, type ExportPiece, type ExportSet, MOST_EXPORT_RECORDS, setFolder, setId, setKey, type SetView, type UsualAnswer, samePiecesWords } from '../../shared/exports'
import { oneFileTwice } from '../../shared/fileNames'
import type { ProjectInfo } from '../../shared/project'
import { said, within } from '../../shared/within'
import type { Builds } from '../builds'
import { oneLine } from '../builds/answer'
import { MOST_RECORDS } from '../builds/records'
import { ensureIgnored } from '../ignored'
import type { Items } from '../items'
import type { Jobs } from '../jobs'
import type { HeldExport } from '../toolkits/hostParts/exports'
import { checkMade, makeSetFolder, pruneSets, removeSetFolder, segmentsOf, setStands, setWhole } from './prune'
import type { ExportStore } from './store'

/** How long an export's `pieces` and its `advice` are each given. */
export const EXPORT_ASK_TIMEOUT_MS = 10_000
/** How many advices are asked at once for the usual exports of the page's rows. */
export const USUAL_AT_ONCE = 3
const MOST_PIECES = 2000
const MAX_PIECE_TEXT = 200
const MAX_ADVICE = 300

export interface ExporterDeps {
  store: ExportStore
  items: Pick<Items, 'all' | 'switchedOn'>
  /** The exports the toolkit of this id has registered. */
  exportsOf(toolkit: string): ReadonlyMap<string, HeldExport>
  toolkitName(id: string): string
  builds: Pick<Builds, 'latest' | 'out'>
  jobs: Pick<Jobs, 'run' | 'state'>
  log?(line: string): void
}

export interface MakeSpec {
  item: string
  export: string
  options?: Record<string, unknown>
  /** The pieces a file is made for; all of the build's when none are named. */
  pieces?: string[]
  /** The build to make it from; the newest good one when none is named. */
  build?: number
}

/** What is done with the set in the same job, such as writing its files out. What it answers follows the verdict. */
export type Then = (set: ExportSet, signal: AbortSignal, say: (line: string) => void) => Promise<string | void>

export type Started =
  /** There is such a set already, and no job ran. */
  | { earlier: ExportSet; words: string }
  /** The job runs. `done` resolves to how it ended, with the set; `cancelled` says whether its signal aborted. */
  | { done: Promise<JobEnd & { set: ExportSet }>; cancelled(): boolean }

export interface Found {
  info: ItemInfo
  held: HeldExport
}

const pieceShape = z.array(z.object({ id: z.string().min(1).max(MAX_PIECE_TEXT), name: z.string().min(1).max(MAX_PIECE_TEXT) })).max(MOST_PIECES)
const adviceShape = z.object({ line: z.string(), suggest: z.object({ options: z.record(z.string(), z.unknown()), pieces: z.literal('all') }).optional() }).nullable()

export class Exporter {
  /** The sets whose jobs run, by `setId`: none is pruned or removed. */
  readonly running = new Set<string>()
  private readonly listeners = new Set<(projectId: string) => void>()
  /**
   * What each export's advice said of a build, for the run: by the project's folder, the item and the build's number.
   * A toolkit loaded again holds its exports anew, so nothing of the one before is answered for it.
   */
  private readonly advised = new WeakMap<HeldExport, Map<string, Promise<ExportOffered['advice']>>>()
  private asking = 0
  private readonly queued: Array<() => void> = []

  constructor(private readonly deps: ExporterDeps) {}

  switchedOn(project: ProjectInfo, toolkit: string): boolean {
    return this.deps.items.switchedOn(project).includes(toolkit)
  }

  /** The exports of an item's kind, in the order its toolkit registered them. */
  registered(info: ItemInfo): HeldExport[] {
    return [...this.deps.exportsOf(info.toolkit).values()].filter((one) => one.def.kind === info.kind)
  }

  /** The exports offered for an item, by their ids. */
  offered(info: ItemInfo): HeldExport[] {
    return this.registered(info).sort((a, b) => (a.def.id < b.def.id ? -1 : 1))
  }

  /**
   * The usual export of an item: of the exports of its kind, as registered, the first whose advice of the newest good
   * build suggests one. None for an advice that cannot be had before such a one. It does not reject.
   */
  async usual(project: ProjectInfo, itemId: string): Promise<UsualAnswer> {
    const info = this.items(project).find((one) => one.id === itemId)
    if (!info) return { build: null, usual: null }
    const build = this.newestGood(itemId)
    if (!build) return { build: null, usual: null }
    // The answer names the row's build whatever the switch says: the table takes no answer of another.
    const none: UsualAnswer = { build: build.number, usual: null }
    if (!this.switchedOn(project, info.toolkit)) return none
    for (const held of this.registered(info)) {
      if (!held.def.advice) continue
      let advice: ExportOffered['advice']
      try {
        advice = await (this.kept(project, info, held, build) ?? this.inTurn(() => this.advice(project, info, held, build)))
      } catch {
        return none
      }
      if (advice?.suggest) return { build: build.number, usual: { export: held.def.id, name: held.def.name, line: advice.line, options: advice.suggest } }
    }
    return none
  }

  /** All the project's items. */
  items(project: ProjectInfo): ItemInfo[] {
    return this.deps.items.all(project)
  }

  item(project: ProjectInfo, itemId: string): ItemInfo {
    const info = this.items(project).find((one) => one.id === itemId)
    if (!info) throw new Error(`There is no item ${JSON.stringify(itemId)}.`)
    return info
  }

  /** An export of an item that may be made now. Throws, in words. */
  find(project: ProjectInfo, itemId: string, exportId: string): Found {
    const info = this.item(project, itemId)
    if (!this.switchedOn(project, info.toolkit)) throw new Error(`${this.deps.toolkitName(info.toolkit)} is switched off in this project.`)
    const offered = this.offered(info)
    const held = offered.find((one) => one.def.id === exportId)
    if (!held) {
      const there = offered.length ? `Its exports are ${offered.map((one) => one.def.id).join(', ')}.` : 'It has none.'
      throw new Error(`${itemId} has no export ${JSON.stringify(exportId)}. ${there}`)
    }
    return { info, held }
  }

  /** The newest good build whose folder is there; null for none. */
  newestGood(itemId: string): CheckBuild | null {
    for (const record of this.records(itemId)) {
      if (record.status !== 'ok') continue
      const out = this.deps.builds.out(itemId, record.number)
      return out === null ? null : { number: record.number, out }
    }
    return null
  }

  /** The build to export from: the one named, or else the newest good one. Throws, in words. */
  buildOf(itemId: string, number?: number): CheckBuild {
    if (number === undefined) {
      const newest = this.newestGood(itemId)
      if (!newest) throw new Error(`${itemId} has no good build to export from yet.`)
      return newest
    }
    const record = this.records(itemId).find((one) => one.number === number)
    if (record?.status === 'failed') throw new Error(`Build #${number} of ${itemId} failed: nothing is exported from it.`)
    const out = record?.kept ? this.deps.builds.out(itemId, number) : null
    if (out === null) throw new Error(`Build #${number} of ${itemId} is not kept any more.`)
    return { number, out }
  }

  /** The options as `make` is handed them, defaults filled. Throws for ones that are wrong. */
  options(held: HeldExport, given: Record<string, unknown> = {}): Record<string, unknown> {
    const read = z.strictObject(held.def.options).safeParse(given)
    if (!read.success) throw new Error(`The options of ${held.def.name} are wrong: ${oneLine(z.prettifyError(read.error))}`)
    return read.data as Record<string, unknown>
  }

  /** The pieces of a build the export can make a file for; null for an export with none to choose. Throws, in words. */
  async pieces(project: ProjectInfo, info: ItemInfo, held: HeldExport, build: CheckBuild): Promise<ExportPiece[] | null> {
    const { def } = held
    if (!def.pieces) return null
    const answer = await this.ask(def, 'pieces', (signal) => def.pieces!({ ...info }, { project: { ...project }, build: { ...build }, signal }))
    const read = pieceShape.safeParse(answer)
    if (!read.success || new Set(read.data.map((one) => one.id)).size !== read.data.length) {
      throw new Error(`The pieces of ${def.name} could not be told: its answer is not a list of pieces, each with an id of its own and a name.`)
    }
    return read.data
  }

  /** One export as it is offered for an item, with what its toolkit says of the build. It does not reject. */
  async describe(project: ProjectInfo, info: ItemInfo, held: HeldExport, build: CheckBuild | null): Promise<ExportOffered> {
    const { def, fields } = held
    const offered: ExportOffered = { id: def.id, name: def.name, line: def.line, fields, advice: null, pieces: null, problem: null }
    if (!build) return offered
    const problems: string[] = []
    const [pieces, advice] = await Promise.all([
      this.pieces(project, info, held, build).catch((e: unknown) => (problems.push(said(e)), null)),
      this.advice(project, info, held, build).catch((e: unknown) => (problems.push(said(e)), null))
    ])
    return { ...offered, pieces, advice, problem: problems.join(' ') || null }
  }

  private kept(project: ProjectInfo, info: ItemInfo, held: HeldExport, build: CheckBuild): Promise<ExportOffered['advice']> | undefined {
    return this.advised.get(held)?.get(`${project.dir}\n${info.id}\n${build.number}`)
  }

  /** The advice of an export of a build, asked once: what came of it, a failure too, is kept. */
  private advice(project: ProjectInfo, info: ItemInfo, held: HeldExport, build: CheckBuild): Promise<ExportOffered['advice']> {
    const had = this.kept(project, info, held, build)
    if (had) return had
    const asked = this.askAdvice(project, info, held, build)
    asked.catch(() => {})
    const of = this.advised.get(held) ?? new Map<string, Promise<ExportOffered['advice']>>()
    this.advised.set(held, of.set(`${project.dir}\n${info.id}\n${build.number}`, asked))
    return asked
  }

  /** One of `USUAL_AT_ONCE` at a time; the rest wait in the order they came. */
  private async inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (this.asking < USUAL_AT_ONCE) this.asking++
    else await new Promise<void>((resolve) => this.queued.push(resolve))
    try {
      return await work()
    } finally {
      const next = this.queued.shift()
      if (next) next()
      else this.asking--
    }
  }

  private async askAdvice(project: ProjectInfo, info: ItemInfo, held: HeldExport, build: CheckBuild): Promise<ExportOffered['advice']> {
    const { def } = held
    if (!def.advice) return null
    const answer = await this.ask(def, 'advice', (signal) => def.advice!({ ...info }, { project: { ...project }, build: { ...build }, signal }))
    const read = adviceShape.safeParse(answer)
    if (!read.success) throw new Error(`The advice of ${def.name} could not be read.`)
    if (!read.data) return null
    // A suggestion with options that are wrong is not offered.
    const suggested = read.data.suggest && z.strictObject(def.options).safeParse(read.data.suggest.options)
    return { line: oneLine(read.data.line).slice(0, MAX_ADVICE), suggest: suggested?.success ? (suggested.data as Record<string, unknown>) : null }
  }

  /** A question put to a toolkit, which has `EXPORT_ASK_TIMEOUT_MS`. */
  private async ask<T>(def: ExportDef, what: 'pieces' | 'advice', work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    try {
      const answered = await within((async () => work.call(def, controller.signal))(), EXPORT_ASK_TIMEOUT_MS)
      if (!answered) throw new Error(`it took more than ${EXPORT_ASK_TIMEOUT_MS / 1000} s`)
      return answered.value
    } catch (e) {
      throw new Error(`The ${what} of ${def.name} could not be told: ${oneLine(said(e))}`)
    } finally {
      controller.abort()
    }
  }

  /** The item's sets, newest first, kept or not. */
  list(projectId: string, itemId: string): ExportSet[] {
    return this.deps.store
      .read(projectId)
      .sets.filter((set) => set.item === itemId)
      .reverse()
  }

  /** The same, each with what the page and the agent say of it. */
  sets(project: ProjectInfo, itemId: string): SetView[] {
    return this.list(project.id, itemId).map((set) => {
      const id = setId(set)
      const running = this.running.has(id)
      return { ...set, id, name: this.deps.exportsOf(set.toolkit).get(set.export)?.def.name ?? set.export, gone: !running && !setStands(project.dir, set), running }
    })
  }

  /**
   * Makes the set of an export, or finds the one there is of the same build, options and pieces. With `then` there is a
   * job either way. Rejects, with nothing made, for what cannot be: while another job of the item runs, in the jobs'
   * words.
   */
  async start(project: ProjectInfo, spec: MakeSpec, then?: Then): Promise<Started> {
    const { info, held } = this.find(project, spec.item, spec.export)
    const build = this.buildOf(info.id, spec.build)
    const options = this.options(held, spec.options)
    const listed = await this.pieces(project, info, held, build)
    const ids = (listed ?? []).map((one) => one.id)
    const lacked = spec.pieces?.find((id) => !ids.includes(id))
    if (lacked !== undefined) throw new Error(`#${build.number} of ${info.id} has no piece ${JSON.stringify(lacked)}.`)
    const wanted = spec.pieces ? ids.filter((id) => spec.pieces!.includes(id)) : ids
    if (listed !== null && wanted.length === 0) throw new Error(`There is no piece of #${build.number} of ${info.id} to export.`)

    // Before anything is made: a make writes a file for a piece, and one of two such files would replace the other.
    const twins = oneFileTwice(wanted)
    if (twins) throw new Error(samePiecesWords(...twins))

    const segments = setFolder(info.toolkit, info.id, build.number, held.def.id, setKey(options, wanted))
    const id = segments.join('/')
    const found = (): ExportSet | undefined => this.deps.store.read(project.id).sets.find((set) => setId(set) === id && setWhole(project.dir, set))
    const earlier = found()
    if (earlier && !then) return { earlier, words: EXPORT_WORDS.earlier(build.number) }
    const kept = this.deps.store.read(project.id).sets.filter((set) => set.kept && setId(set) !== id).length
    if (!earlier && kept >= MOST_EXPORT_RECORDS) throw new Error(`A project records at most ${MOST_EXPORT_RECORDS} export sets, and you keep that many. Remove one to make room.`)

    let cancelled = (): boolean => false
    let mine = false
    // Refused here while another job of the item runs, before anything is touched.
    const { done } = await this.deps.jobs.run(info.toolkit, project.id, { item: info.id, label: `Export: ${held.def.name}` }, async (say, signal) => {
      cancelled = () => signal.aborted
      mine = true
      this.running.add(id)
      this.tell(project.id)
      const set = found() ?? (await this.make(project, { info, held, build, options, pieces: wanted, segments, say, signal }))
      const more = await then?.(set, signal, say)
      return { verdict: [set.verdict, more].filter(Boolean).join(' ') }
    })
    let made: ExportSet | undefined
    const over = (): void => {
      made = this.deps.store.read(project.id).sets.find((set) => setId(set) === id)
      if (mine) this.running.delete(id)
      this.tell(project.id)
    }
    return {
      cancelled: () => cancelled(),
      done: done.then(
        (end) => {
          over()
          return { ...end, set: made! }
        },
        (e: unknown) => {
          over()
          // A `make` given up on has not cleared its own folder away. At once: the next job may make it again.
          if (!made) void removeSetFolder(project.dir, segments).catch((error: unknown) => this.deps.log?.(said(error)))
          throw e
        }
      )
    }
  }

  private async make(
    project: ProjectInfo,
    run: Found & { build: CheckBuild; options: Record<string, unknown>; pieces: string[]; segments: string[]; say(line: string): void; signal: AbortSignal }
  ): Promise<ExportSet> {
    const { info, held, build, options, pieces, segments, say, signal } = run
    await ensureIgnored(project.dir, [`${info.toolkit}/exports/`])
    const out = makeSetFolder(project.dir, segments)
    try {
      const answer = await held.def.make({ ...info }, structuredClone(options), { project: { ...project }, build: { ...build }, out, signal, say, pieces: [...pieces] })
      if (signal.aborted) throw new Error('Cancelled.')
      const files = checkMade(out, answer?.files)
      if (typeof answer.verdict !== 'string') throw new Error('It gave no verdict.')
      const set: ExportSet = { item: info.id, toolkit: info.toolkit, export: held.def.id, build: build.number, options, pieces, files, verdict: oneLine(answer.verdict), madeAt: new Date().toISOString(), kept: false }
      const id = setId(set)
      await this.deps.store.change(project.id, (records) => {
        const was = records.sets.find((one) => setId(one) === id)
        records.sets = [...records.sets.filter((one) => setId(one) !== id), { ...set, kept: was?.kept ?? false }]
      })
      // A prune that fails costs nothing of the set that was made.
      await pruneSets(this.deps.store, project, this.running).catch((e: unknown) => this.deps.log?.(`old export sets could not be pruned: ${said(e)}`))
      return set
    } catch (e) {
      await removeSetFolder(project.dir, segments)
      throw e
    }
  }

  async keep(projectId: string, id: string, kept: boolean): Promise<void> {
    await this.deps.store.change(projectId, (records) => {
      const set = records.sets.find((one) => setId(one) === id)
      if (!set) throw new Error('That set is not there any more.')
      set.kept = kept
    })
  }

  /** Removes a set, folder and record. */
  async remove(project: ProjectInfo, id: string): Promise<void> {
    if (this.running.has(id)) throw new Error('That set cannot be removed while its job runs.')
    const set = await this.deps.store.change(project.id, (records) => {
      const found = records.sets.find((one) => setId(one) === id)
      if (!found) throw new Error('That set is not there any more.')
      records.sets = records.sets.filter((one) => setId(one) !== id)
      return found
    })
    await removeSetFolder(project.dir, segmentsOf(set))
  }

  /** Told of the project when a set's job starts or ends. */
  onChange(fn: (projectId: string) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private records(itemId: string): BuildRecord[] {
    return this.deps.builds.latest(itemId, MOST_RECORDS + 1)
  }

  private tell(projectId: string): void {
    for (const listener of this.listeners) {
      try {
        listener(projectId)
      } catch (e) {
        console.error(e)
      }
    }
  }
}
