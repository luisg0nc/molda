// Saved exports: an export with its options and pieces chosen once. "Export" runs an item's again with nothing to
// choose, one job after another, from its newest good build; one that is kept up to date also runs after each good
// build. Their files are written to `<project>/exports/<item>/` (`publish.ts`).

import { APP_TITLE } from '../../shared/app'
import { EXPORT_WORDS, EXPORTS_FOLDER, type ExportPiece, type ExportReport, type ExportSet, failedSince, type FileOffer, fromWords, inTheWayWords, MOST_SAVED_EXPORTS, optionsKey, type SavedNote, type SavedPieces, type SavedStand, type SavedView } from '../../shared/exports'
import { sameFile } from '../../shared/fileNames'
import type { ProjectInfo } from '../../shared/project'
import { said } from '../../shared/within'
import type { Builds } from '../builds'
import type { Jobs } from '../jobs'
import { changedSince, type Foreign, foreignWords, listed, lookAt, NotWritten, publish, removeAt, shownAs } from './publish'
import { setPath } from './prune'
import type { Exporter } from './run'
import type { ExportStore, SavedExport } from './store'

/** The most files a verdict names. */
const MOST_NAMED = 5

export interface SavedDeps {
  exporter: Exporter
  store: ExportStore
  jobs: Pick<Jobs, 'state' | 'onChange'>
  builds: Pick<Builds, 'latest'>
  log?(line: string): void
}

export interface SaveSpec {
  item: string
  export: string
  options?: Record<string, unknown>
  pieces: SavedPieces
}

/** A file the person chose to have written over or removed, with the SHA-256 of what they were shown. */
export interface ChosenFile {
  name: string
  seen: string
}

/** Why the last run of a saved export was refused, and the files the person is asked about. Of this run of the app. */
interface Problem {
  words: string
  foreign: Foreign[]
}

const someOf = (names: string[]): string =>
  names.length > MOST_NAMED ? `${names.slice(0, MOST_NAMED).join(', ')} and ${names.length - MOST_NAMED} more` : names.join(', ')

const quoted = (ids: string[]): string => listed(ids.map((id) => JSON.stringify(id)))
const are = (ids: string[], one: string, many: string): string => (ids.length === 1 ? one : many)

export class SavedExports {
  /** The projects that are open: of one that is closed nothing more is started. */
  private readonly opened = new Set<string>()
  /** The runs of each item, one after another, and how many are there. By `<project> <item>`. */
  private readonly lines = new Map<string, { last: Promise<unknown>; runs: number }>()
  /** The items whose kept-up-to-date exports wait to be run: a newer build adds nothing to one that waits. */
  private readonly waiting = new Set<string>()
  /** What follows builds, while it goes on. */
  private readonly following = new Set<Promise<unknown>>()
  /** Lets go whoever waits for an item's job to end. */
  private readonly wakers = new Set<() => void>()
  /** By `<project> <saved id>`. */
  private readonly problems = new Map<string, Problem>()
  /** The files the person said to replace, until a run ends well. */
  private readonly allowed = new Map<string, Map<string, string>>()
  private readonly running = new Set<string>()
  private readonly listeners = new Set<(projectId: string) => void>()

  constructor(private readonly deps: SavedDeps) {}

  open(projectId: string): void {
    this.opened.add(projectId)
  }

  /** The project is being left: what waits is dropped, and nothing more of it is started. */
  close(projectId: string): void {
    this.opened.delete(projectId)
    for (const set of [this.waiting, this.problems, this.allowed]) for (const key of [...set.keys()]) if (key.startsWith(`${projectId} `)) set.delete(key)
    for (const wake of [...this.wakers]) wake()
  }

  /** Resolves once nothing is being run or waits to be. */
  async idle(): Promise<void> {
    for (;;) {
      const busy = [...this.following, ...[...this.lines.values()].map((line) => line.last)]
      if (busy.length === 0) return
      await Promise.allSettled(busy)
    }
  }

  list(projectId: string, itemId?: string): SavedExport[] {
    return this.deps.store.read(projectId).saved.filter((one) => itemId === undefined || one.item === itemId)
  }

  /** Those of items the project has: one of an item that has left it is kept, for the item's return. */
  runnable(project: ProjectInfo, itemId?: string): SavedExport[] {
    const there = new Set(this.deps.exporter.items(project).map((one) => one.id))
    return this.list(project.id, itemId).filter((one) => there.has(one.item))
  }

  /** What `builds` says of the saved exports that follow an item's builds, of one item or of all. */
  followingLines(project: ProjectInfo, itemId?: string): string[] {
    const { builds } = this.deps
    return this.list(project.id, itemId)
      .filter((one) => one.keepUpToDate)
      .map((one) => {
        const problem = this.problems.get(`${project.id} ${one.id}`)?.words
        const stands = `${fromWords(one.last?.build ?? 0, builds.latest(one.item, 1)[0])}${problem ? `, its last run: ${problem}` : ''}`
        return `Export that follows ${one.item}: ${one.id}, ${this.nameOf(project, one)} (${stands}).`
      })
  }

  /** What a saved export is called: its export's name, while the toolkit has it. */
  nameOf(project: ProjectInfo, saved: SavedExport): string {
    try {
      return this.deps.exporter.find(project, saved.item, saved.export).held.def.name
    } catch {
      return saved.export
    }
  }

  async save(project: ProjectInfo, spec: SaveSpec): Promise<SavedExport> {
    const { exporter, store } = this.deps
    const { info, held } = exporter.find(project, spec.item, spec.export)
    const options = exporter.options(held, spec.options)
    let { pieces } = spec
    if (pieces !== 'all') {
      if (!held.def.pieces) throw new Error(`${held.def.name} has no pieces to choose.`)
      if (pieces.length === 0) throw new Error('Choose at least one piece.')
      const build = exporter.buildOf(info.id)
      const ids = (await exporter.pieces(project, info, held, build))!.map((one) => one.id)
      const lacked = pieces.find((id) => !ids.includes(id))
      if (lacked !== undefined) throw new Error(`#${build.number} of ${info.id} has no piece ${JSON.stringify(lacked)}.`)
      const chosen = new Set(pieces)
      pieces = ids.filter((id) => chosen.has(id))
    }
    const what = (one: { export: string; options: Record<string, unknown>; pieces: SavedPieces }): string =>
      optionsKey({ export: one.export, options: one.options, pieces: one.pieces === 'all' ? 'all' : [...one.pieces].sort() })
    const saved = await store.change(project.id, (records) => {
      const twin = records.saved.find((one) => one.item === info.id && what(one) === what({ export: held.def.id, options, pieces }))
      if (twin) throw new Error(`That export is saved already, as ${twin.id}.`)
      if (records.saved.length >= MOST_SAVED_EXPORTS) throw new Error(`A project holds at most ${MOST_SAVED_EXPORTS} saved exports. Remove one to make room.`)
      const next = 1 + records.saved.reduce((most, one) => Math.max(most, Number(one.id.slice(1))), 0)
      const one: SavedExport = { id: `S${next}`, item: info.id, toolkit: info.toolkit, export: held.def.id, options, pieces, keepUpToDate: false }
      records.saved.push(one)
      return one
    })
    this.tell(project.id)
    return saved
  }

  /** Forgets a saved export. Its files stay, and stay MOLDA's for whichever saved export makes those names next. */
  async remove(project: ProjectInfo, savedId: string): Promise<void> {
    await this.deps.store.change(project.id, (records) => {
      const saved = this.in(records.saved, savedId)
      for (const file of saved.last?.files ?? []) {
        records.orphans = records.orphans.filter((one) => !(one.item === saved.item && one.name === file.name))
        for (const { sha256 } of [file, ...(file.next ? [file.next] : [])]) records.orphans.push({ item: saved.item, name: file.name, sha256 })
      }
      records.saved = records.saved.filter((one) => one !== saved)
    })
    this.problems.delete(`${project.id} ${savedId}`)
    this.allowed.delete(`${project.id} ${savedId}`)
    this.tell(project.id)
  }

  /** Switches "Keep up to date", and says what that comes to. */
  async keepUpToDate(project: ProjectInfo, savedId: string, on: boolean): Promise<string> {
    const item = await this.deps.store.change(project.id, (records) => {
      const saved = this.in(records.saved, savedId)
      saved.keepUpToDate = on
      return saved.item
    })
    this.tell(project.id)
    return on
      ? `${savedId} is kept up to date: it is exported after each good build.`
      : `${savedId} is not kept up to date any more. Its files in ${EXPORTS_FOLDER}/${item}/ stay as they are.`
  }

  /**
   * "Export": runs the saved exports of an item, or of every item when none is named, or one of them. Each runs as its
   * item's job, one after another. A job of the item that is no run of these refuses them, in the jobs' words.
   */
  async run(project: ProjectInfo, itemId: string | null, savedId?: string): Promise<ExportReport[]> {
    const wanted = this.runnable(project, itemId ?? undefined).filter((one) => savedId === undefined || one.id === savedId)
    const items = [...new Set(wanted.map((one) => one.item))]
    const reports = await Promise.all(
      items.map((item) => {
        const ids = wanted.filter((one) => one.item === item).map((one) => one.id)
        const key = `${project.id} ${item}`
        const job = this.lines.has(key) ? null : this.deps.jobs.state(project.id, item)
        if (job) return wanted.filter((one) => one.item === item).map((one) => this.report(project, one, false, `${item} is already running ${job.label}.`))
        return this.inLine(key, () => this.runEach(project, ids))
      })
    )
    return reports.flat()
  }

  /** A good build of an item has landed: what is kept up to date is exported, from the newest build there is then. */
  after(project: ProjectInfo, itemId: string): void {
    const key = `${project.id} ${itemId}`
    if (!this.opened.has(project.id) || this.waiting.has(key) || !this.list(project.id, itemId).some((one) => one.keepUpToDate)) return
    this.waiting.add(key)
    const follows = this.follow(project, itemId, key)
      .catch((e: unknown) => this.deps.log?.(`the exports of ${itemId} that are kept up to date could not be run: ${said(e)}`))
      .finally(() => this.following.delete(follows))
    this.following.add(follows)
  }

  private async follow(project: ProjectInfo, itemId: string, key: string): Promise<void> {
    while (this.waiting.has(key)) {
      const busy = await this.inLine(key, async () => {
        if (!this.waiting.has(key)) return false
        // Another job has the item: this waits for it, and holds nothing meanwhile.
        if (this.deps.jobs.state(project.id, itemId)) return true
        this.waiting.delete(key)
        const newest = this.deps.exporter.newestGood(itemId)?.number ?? 0
        const due = this.list(project.id, itemId).filter((one) => one.keepUpToDate && (one.last?.build ?? 0) < newest)
        await this.runEach(project, due.map((one) => one.id))
        return false
      })
      if (busy) await this.jobEnds(project.id, itemId)
    }
  }

  /** Resolves once the item has no job, or a project is closed. */
  private jobEnds(projectId: string, itemId: string): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        off()
        this.wakers.delete(done)
        resolve()
      }
      const off = this.deps.jobs.onChange((of) => {
        if (of === projectId && !this.deps.jobs.state(projectId, itemId)) done()
      })
      this.wakers.add(done)
      if (!this.deps.jobs.state(projectId, itemId)) done()
    })
  }

  private inLine<T>(key: string, work: () => Promise<T>): Promise<T> {
    const line = this.lines.get(key) ?? { last: Promise.resolve(), runs: 0 }
    this.lines.set(key, line)
    line.runs++
    const done = line.last
      .catch(() => {})
      .then(work)
      .finally(() => {
        if (--line.runs === 0) this.lines.delete(key)
      })
    line.last = done
    return done
  }

  /** One after another. A cancel ends the run. */
  private async runEach(project: ProjectInfo, ids: string[]): Promise<ExportReport[]> {
    const reports: ExportReport[] = []
    let cancelled = false
    for (const id of ids) {
      if (!this.opened.has(project.id)) break
      const saved = this.list(project.id).find((one) => one.id === id)
      if (!saved) continue
      if (cancelled) {
        reports.push(this.report(project, saved, false, 'Not run: the export before it was cancelled.'))
        continue
      }
      const ran = await this.runOne(project, saved)
      cancelled = ran.cancelled
      reports.push(ran.report)
    }
    return reports
  }

  private report(project: ProjectInfo, saved: SavedExport, ok: boolean, words: string): ExportReport {
    return { item: saved.item, saved: saved.id, name: this.nameOf(project, saved), ok, words }
  }

  private async runOne(project: ProjectInfo, saved: SavedExport): Promise<{ report: ExportReport; cancelled: boolean }> {
    const { exporter, store } = this.deps
    const { id, item } = saved
    const key = `${project.id} ${id}`
    let cancelled = (): boolean => false
    this.running.add(key)
    this.tell(project.id)
    try {
      const { info, held } = exporter.find(project, item, saved.export)
      if (info.toolkit !== saved.toolkit) throw new Error(`${id} was saved for another toolkit's item. Remove it, and save an export of ${item} again.`)
      const build = exporter.buildOf(item)
      const { chosen, notes } = this.piecesFor(saved, build.number, await exporter.pieces(project, info, held, build))
      const started = await exporter.start(
        project,
        { item, export: saved.export, options: saved.options, ...(chosen ? { pieces: chosen } : {}), build: build.number },
        async (set: ExportSet, signal) => {
          const left = await publish({
            store,
            project,
            savedId: id,
            from: setPath(project.dir, set),
            files: set.files,
            build: set.build,
            pieces: set.pieces,
            allow: this.allowed.get(key) ?? new Map(),
            nameOf: (one) => this.nameOf(project, one),
            signal
          })
          const stayed = left.map((file) => `${EXPORT_WORDS.left(file.name, file.build, set.build)}.`)
          return [`Written to ${EXPORTS_FOLDER}/${item}/: ${someOf(set.files)}.`, ...notes, ...stayed.slice(0, MOST_NAMED)].join(' ')
        }
      )
      if ('earlier' in started) throw new Error('It ran no job.')
      cancelled = started.cancelled
      const { verdict } = await started.done
      this.problems.delete(key)
      this.allowed.delete(key)
      return { report: this.report(project, saved, true, verdict), cancelled: false }
    } catch (e) {
      const stopped = cancelled()
      const words = stopped ? 'Cancelled.' : said(e)
      const foreign = e instanceof NotWritten ? e.foreign : []
      this.problems.set(key, { words, foreign })
      const report = this.report(project, saved, false, words)
      const brief = foreign.length > 1 ? { brief: inTheWayWords(item, foreign.length, ' on the Export page') } : {}
      return { report: foreign.length ? { ...report, ...brief, needsPerson: true } : report, cancelled: stopped }
    } finally {
      this.running.delete(key)
      this.tell(project.id)
    }
  }

  /** The pieces a run of a saved export asks for, and what it says of those that are missing. */
  private piecesFor(saved: SavedExport, build: number, listedNow: ExportPiece[] | null): { chosen: string[] | null; notes: string[] } {
    if (listedNow === null) return { chosen: null, notes: [] }
    const ids = listedNow.map((one) => one.id)
    const notes: string[] = []
    if (saved.pieces === 'all') {
      if (ids.length === 0) throw new Error(`#${build} of ${saved.item} has no pieces to export.`)
      const gone = (saved.last?.pieces ?? []).filter((id) => !ids.includes(id))
      if (gone.length) notes.push(`${quoted(gone)} ${are(gone, 'was', 'were')} in #${saved.last!.build} and ${are(gone, 'is', 'are')} not in #${build}.`)
      return { chosen: ids, notes }
    }
    const chosen = saved.pieces.filter((id) => ids.includes(id))
    const missing = saved.pieces.filter((id) => !ids.includes(id))
    if (chosen.length === 0) throw new Error(`None of its pieces is in #${build}: ${quoted(missing)}.`)
    if (missing.length) notes.push(`${quoted(missing)} ${are(missing, 'is', 'are')} not in #${build}, so no file was made for ${are(missing, 'it', 'them')}.`)
    return { chosen, notes }
  }

  /** The saved exports of an item as the page and the agent are told of them. */
  async views(project: ProjectInfo, itemId: string): Promise<SavedView[]> {
    const { exporter, builds } = this.deps
    const saved = this.list(project.id, itemId)
    const [newest] = saved.length ? builds.latest(itemId, 1) : []
    const good = saved.length ? exporter.newestGood(itemId) : null
    /** Asked once for each export, however many of it are saved. */
    const pieces = new Map<string, Promise<ExportPiece[] | null>>()
    return Promise.all(
      saved.map(async (one): Promise<SavedView> => {
        const key = `${project.id} ${one.id}`
        const notes: SavedNote[] = []
        const lastBuild = one.last?.build ?? 0
        try {
          const { info, held } = exporter.find(project, itemId, one.export)
          if (good && held.def.pieces) {
            if (!pieces.has(one.export)) pieces.set(one.export, exporter.pieces(project, info, held, good))
            notes.push(...differences(one, good.number, (await pieces.get(one.export)!)!))
          }
        } catch (e) {
          notes.push({ says: said(e) })
        }
        const problem = this.problems.get(key) ?? null
        return {
          id: one.id,
          item: itemId,
          export: one.export,
          name: this.nameOf(project, one),
          options: one.options,
          pieces: one.pieces,
          keepUpToDate: one.keepUpToDate,
          from: fromWords(lastBuild, newest),
          lastBuild,
          failed: failedSince(lastBuild, newest),
          files: written(one),
          notes,
          offers: await this.offers(project, one),
          problem: problem?.words ?? null,
          running: this.running.has(key)
        }
      })
    )
  }

  /** How the saved exports of an item stand, for the page's table: nothing is asked of a toolkit. */
  async stands(project: ProjectInfo, itemId: string): Promise<SavedStand[]> {
    const saved = this.list(project.id, itemId)
    const [newest] = saved.length ? this.deps.builds.latest(itemId, 1) : []
    return Promise.all(
      saved.map(async (one): Promise<SavedStand> => {
        const key = `${project.id} ${one.id}`
        const lastBuild = one.last?.build ?? 0
        const problem = this.problems.get(key)
        const there = await Promise.all((problem?.foreign ?? []).map(({ name }) => lookAt(project.dir, one.item, name).catch(() => null)))
        return {
          id: one.id,
          running: this.running.has(key),
          lastBuild,
          failed: failedSince(lastBuild, newest),
          problem: problem?.words ?? null,
          inTheWay: there.filter((found) => found?.sha256).length,
          written: written(one).length > 0
        }
      })
    )
  }

  /** The files the person is asked about, as each stands now: one that is gone is asked about no more. */
  private async offers(project: ProjectInfo, saved: SavedExport): Promise<FileOffer[]> {
    const offers: FileOffer[] = []
    const offer = async (name: string, why: FileOffer['why'], says: string): Promise<void> => {
      const found = await lookAt(project.dir, saved.item, name).catch(() => null)
      // Once for a file, under the first of its names: one that tells no capitals apart shows it under both.
      if (offers.some((one) => one.name === name || (sameFile(one.name, name) && one.seen === found?.sha256))) return
      if (found?.sha256) offers.push({ file: shownAs(saved.item, name), name, why, says, seen: found.sha256 })
    }
    for (const { name } of this.problems.get(`${project.id} ${saved.id}`)?.foreign ?? []) {
      await offer(name, 'foreign', `${shownAs(saved.item, name)} was not written by ${APP_TITLE}, or was changed since.`)
    }
    for (const file of saved.last?.files ?? []) if (file.left) await offer(file.name, 'left', EXPORT_WORDS.left(file.name, file.build, saved.last!.build))
    return offers
  }

  /** The offers the person chose, as they stand, each held to what they were shown. */
  private async chosen(project: ProjectInfo, savedId: string, files: readonly ChosenFile[]): Promise<{ saved: SavedExport; offers: FileOffer[] }> {
    const saved = this.in(this.list(project.id), savedId)
    const there = new Map((await this.offers(project, saved)).map((one) => [one.name, one]))
    const offers = files.map(({ name, seen }) => {
      const offer = there.get(name)
      if (!offer) throw new Error(`${shownAs(saved.item, name)} is not offered to be replaced or removed.`)
      if (offer.seen !== seen) throw new Error(changedSince(saved.item, name))
      return offer
    })
    return { saved, offers }
  }

  /** "Replace it": the person's yes to one file being written over. The saved export is run. */
  replace(project: ProjectInfo, savedId: string, name: string, seen: string): Promise<ExportReport> {
    return this.replaceAll(project, savedId, [{ name, seen }])
  }

  /**
   * "Replace all": the person's one yes to each file of one saved export that they were shown being written over. One
   * that is not offered as it was shown refuses them all. The saved export is run once.
   */
  async replaceAll(project: ProjectInfo, savedId: string, files: readonly ChosenFile[]): Promise<ExportReport> {
    if (files.length === 0) throw new Error('No file was named.')
    const { saved, offers } = await this.chosen(project, savedId, files)
    const left = offers.find((one) => one.why !== 'foreign')
    if (left) throw new Error(`There is nothing to put in the place of ${left.file}: the last export did not make it.`)
    const key = `${project.id} ${savedId}`
    const allowed = this.allowed.get(key) ?? new Map<string, string>()
    for (const { name, seen } of files) allowed.set(name, seen)
    this.allowed.set(key, allowed)
    const [report] = await this.run(project, saved.item, savedId)
    return report!
  }

  /** "Remove it": deletes the one file the person chose. */
  async removeFile(project: ProjectInfo, savedId: string, name: string, seen: string): Promise<void> {
    const {
      saved,
      offers: [offer]
    } = await this.chosen(project, savedId, [{ name, seen }])
    await removeAt(project.dir, saved.item, name, seen)
    const key = `${project.id} ${savedId}`
    if (offer!.why === 'left') {
      await this.deps.store.change(project.id, (records) => {
        const one = this.in(records.saved, savedId)
        if (one.last) one.last.files = one.last.files.filter((file) => file.name !== name)
      })
    }
    const problem = this.problems.get(key)
    if (problem?.foreign.some((one) => one.name === name)) {
      const foreign = problem.foreign.filter((one) => one.name !== name)
      if (foreign.length) this.problems.set(key, { words: foreignWords(saved.item, foreign.map((one) => one.name)), foreign })
      else this.problems.delete(key)
    }
    this.tell(project.id)
  }

  /** Told of the project when what is saved, or how a run of it stands, has changed. */
  onChange(fn: (projectId: string) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  private in(saved: SavedExport[], id: string): SavedExport {
    const found = saved.find((one) => one.id === id)
    if (!found) throw new Error(`There is no saved export ${JSON.stringify(id)}.`)
    return found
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

/** The files the last run of a saved export made. */
const written = (saved: SavedExport): string[] => (saved.last?.files ?? []).filter((file) => !file.left).map((file) => file.name)

/** One sentence for one name; for several, one count with the names. */
const noted = (names: string[], one: (name: string) => string, many: string): SavedNote[] =>
  names.length === 0 ? [] : names.length === 1 ? [{ says: one(JSON.stringify(names[0])) }] : [{ says: `${names.length} ${many}`, of: names }]

/** What a build has that a saved export leaves out, and what it names or had that the build lacks. */
function differences(saved: SavedExport, build: number, now: ExportPiece[]): SavedNote[] {
  const ids = now.map((one) => one.id)
  if (saved.pieces === 'all') {
    const last = saved.last
    const gone = last && last.build > 0 && last.build < build ? last.pieces.filter((id) => !ids.includes(id)) : []
    return noted(gone, (id) => `${id} was in #${last!.build} and is not in #${build}.`, `pieces of #${last?.build} are not in #${build}`)
  }
  const chosen = new Set(saved.pieces)
  const missing = saved.pieces.filter((id) => !ids.includes(id))
  const leftOut = now.filter((one) => !chosen.has(one.id)).map((one) => one.name)
  return [
    ...noted(missing, (id) => `${id} is not in #${build}.`, `pieces it names are not in #${build}`),
    ...noted(leftOut, (name) => `It does not include ${name}.`, `pieces of #${build} are not in it`)
  ]
}
