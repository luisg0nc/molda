// Starting and stopping the toolkits' main modules. A toolkit is trusted code, but its faults are its own: one that
// throws, hangs or cannot be read is listed with why, and the rest are loaded. Of two or more folders with one id, one
// is the toolkit (`chooseOne`); the loader keeps where the others are, for when that one goes.

import { realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type MainHost, SDK_VERSION, type ToolkitMain, type ToolkitManifest } from '@molda/sdk'
import { satisfies } from 'semver'
import { APP_TITLE } from '../../shared/app'
import type { ToolkitState, UiState } from '../../shared/toolkits'
import { said, within } from '../../shared/within'
import { checkIcon, iconFiles } from './icon'
import { chooseOne, type Found, IN_USE, ONLY_CHOSEN, type Readable, readToolkit } from './locate'

export const ACTIVATE_TIMEOUT_MS = 10_000
export const DEACTIVATE_TIMEOUT_MS = 5_000

export interface LoaderDeps {
  /** What this toolkit's `activate` is handed. */
  hostFor(manifest: ToolkitManifest, dir: string): MainHost
  /** The `activate` of the toolkit of this id has returned: said before any that depends on it starts. */
  activated(id: string): void
  /** The toolkit of this id has stopped, or failed to start: what it registered is to be taken away. */
  released(id: string): void
  log(id: string, message: string): void
}

/**
 * Node keeps each module it has read under its address. A query of its own for each load of a main module makes it read
 * the file again. Counted for the whole process, so that no two loaders give one address.
 */
let loads = 0
/** Which start of a toolkit it is, counted for the whole process: the window loads a UI module anew for each. */
let starts = 0
/** Which read of an icon's files it is (`ShownIcon.stamp`), counted for the whole process. */
let icons = 0
export const iconStamp = (): number => ++icons
const LOAD_QUERY = /\?load=\d+/g

/** One toolkit as the loader holds it. */
interface Entry {
  state: ToolkitState
  /** Absent for one listed only to say why it was not taken: its id is its folder's name, and nothing depends on it. */
  manifest?: ToolkitManifest
  /** The main module of a loaded toolkit that has one. */
  module?: ToolkitMain
  /** Where the others of its id are: `state.others` says of each which it is. */
  rivals?: Place[]
}
type Candidate = Entry & { manifest: ToolkitManifest }
/** A folder a toolkit is looked for in. */
type Place = Pick<Found, 'dir' | 'builtIn'>

const samePlace = (a: Place, dir: string): boolean => resolve(a.dir) === resolve(dir)

/** What each of these folders holds now. One with no toolkit.json any more holds none. */
const readAgain = async (places: Place[]): Promise<Found[]> =>
  (await Promise.all(places.map(({ dir, builtIn }) => readToolkit(dir, builtIn)))).filter((found) => found !== null)

const stateOf = (dir: string, builtIn: boolean, from: Pick<ToolkitState, 'id' | 'name' | 'version' | 'description' | 'items' | 'dependsOn'>): ToolkitState => ({
  ...from, dir, builtIn, status: 'failed', tools: [], agents: [], agentProblems: [], readiness: { state: 'unknown', checks: [] }
})

/** One to be started, its icon's files looked at: whether or not it starts, it is shown by them. */
const candidate = async ({ manifest, dir, builtIn, warnings = [] }: Readable): Promise<Candidate> => {
  const { id, name, version, description, items, dependsOn } = manifest
  const state = stateOf(dir, builtIn, { id, name, version, description, items, dependsOn })
  if (manifest.startsOff) state.startsOff = true
  const checked = await checkIcon(dir, manifest.icon)
  if (checked.icon) state.icon = { ...checked.icon, id, stamp: iconStamp() }
  const wrong = [...warnings, ...checked.warnings]
  if (wrong.length) state.manifestWarnings = wrong
  return { manifest, state }
}

const needs = (ids: string[]): string => `needs ${ids.join(' and ')}, which did not load`

/** `message` with the paths under the toolkit's folder, by either of its names, made paths inside it. */
async function inside(dir: string, message: string): Promise<string> {
  const real = await realpath(dir).catch(() => dir)
  return [real, dir]
    .flatMap((folder) => [`${pathToFileURL(folder).href}/`, `${folder}${sep}`])
    .reduce((text, prefix) => text.replaceAll(prefix, ''), message)
    .replace(LOAD_QUERY, '')
}

/** The real path of the toolkit's main module, which has to be a file inside the toolkit's real folder. */
async function mainFile(dir: string, main: string): Promise<string> {
  const file = await realpath(join(dir, main)).catch((e: NodeJS.ErrnoException) => {
    throw new Error(e.code === 'ENOENT' || e.code === 'ENOTDIR' ? `${main} is not there` : `${main} could not be read (${e.code})`)
  })
  // The manifest's text keeps `main` inside the folder; a link on the way may still lead out of it.
  const path = relative(await realpath(dir), file)
  if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(`${main} is a link to a file outside the toolkit's folder`)
  if (!(await stat(file)).isFile()) throw new Error(`${main} is not a file`)
  return file
}

export class Loader {
  /** By id: those that have settled. */
  private entries = new Map<string, Entry>()
  /** The loaded ones, in the order they were started: each after what it depends on. */
  private started: Candidate[] = []
  /** Who was last given each id to register things under: only theirs may be released. */
  private owners = new Map<string, Entry>()
  private listeners = new Set<() => void>()
  private startListeners = new Set<(id: string) => void>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private deps: LoaderDeps) {}

  /** Starts what `locate` found, each after what it depends on. It does not reject. */
  loadAll(found: Found[]): Promise<void> {
    return this.inTurn(async () => void (await this.bringIn(found)))
  }

  /**
   * Starts the toolkit in one folder while the app runs, and then whatever was blocked for want of it. One that is
   * there from this folder already is stopped first. The main module is read again; what it imports from other files
   * stays as Node first read it. Where its id is another's, `chooseOne` says which of them runs: one that takes the
   * place of another has it stopped, and one that does not is only listed beside it. Answers with the state of the
   * toolkit of its id.
   */
  loadOne(dir: string, builtIn: boolean): Promise<ToolkitState> {
    return this.inTurn(async () => {
      const found = (await readToolkit(dir, builtIn)) ?? { dir, builtIn, problems: ['There is no toolkit.json in this folder.'] }
      const left = await this.takeAway([dir])
      const others = await readAgain(left.filter((place) => !samePlace(place, dir)))
      if ('problems' in found) {
        const refused = this.refuse(dir, builtIn, found.problems)
        if (others.length) await this.bringInAndTell(others)
        return structuredClone(refused.state)
      }
      await this.bringInAndTell([found, ...others])
      return structuredClone(this.entries.get(found.manifest.id)!.state)
    })
  }

  /**
   * What a `loadOne` or a `replace` that brought `coming` in, taking the folder `replaced` away, would do as things
   * stand: which folder of its id would be the one chosen, by `chooseOne` over those there would be, and the one of
   * the id that runs now. Nothing is changed.
   */
  async foresee(coming: Readable, replaced?: string): Promise<{ chosen: Found; running?: Place & { version: string } }> {
    const { id } = coming.manifest
    const entry = this.entries.get(id)
    const holder = entry?.manifest ? (entry as Candidate) : undefined
    const there: Found[] = holder ? [{ dir: holder.state.dir, builtIn: holder.state.builtIn, manifest: holder.manifest }, ...(await readAgain(holder.rivals ?? []))] : []
    const stay = there.filter((one) => 'manifest' in one && one.manifest.id === id && ![coming.dir, replaced].some((gone) => gone !== undefined && samePlace(one, gone)))
    const { chosen } = chooseOne([coming, ...stay], SDK_VERSION)
    if (!holder || !this.started.includes(holder)) return { chosen }
    const { dir, builtIn, version } = holder.state
    return { chosen, running: { dir, builtIn, version } }
  }

  /**
   * Puts an added toolkit in the place of an added one, all in one turn, so that no other folder of the id starts in
   * between: what runs from the folder `old` is stopped, `move` changes the folders, and what then holds a toolkit is
   * taken up as by `loadOne`: the one at `dir`, or the old one again where `move` failed. Rejects as `move` does.
   */
  replace(old: string, dir: string, move: () => Promise<void>): Promise<void> {
    return this.inTurn(async () => {
      const left = await this.takeAway([old, dir])
      try {
        await move()
      } finally {
        const places = [{ dir, builtIn: false }, { dir: old, builtIn: false }, ...left]
        await this.bringInAndTell(await readAgain(places.filter((place, at) => places.findIndex((other) => samePlace(other, place.dir)) === at)))
      }
    })
  }

  /**
   * Stops and forgets whatever is listed from these folders, which are about to be read anew, and no longer counts
   * them beside another. Gives those that were beside what was taken away, which may be left with no toolkit of their
   * id.
   */
  private async takeAway(dirs: string[]): Promise<Place[]> {
    const here = (place: Place): boolean => dirs.some((dir) => samePlace(place, dir))
    const left: Place[] = []
    for (const old of [...this.entries.values()].filter((e) => here(e.state))) {
      left.push(...(old.rivals ?? []))
      await this.remove(old)
    }
    for (const entry of this.entries.values()) {
      for (const dir of dirs) if (entry.rivals?.some((rival) => samePlace(rival, dir))) this.forgetBeside(entry, dir)
    }
    return left
  }

  /**
   * Takes up what was found, id by id, with the toolkit there is of that id: what `chooseOne` takes runs, and the rest
   * are listed beside it. One that runs and is taken again is left alone. Then starts those that are new, and what was
   * blocked. Gives those that started.
   */
  private async bringIn(found: Found[]): Promise<Candidate[]> {
    const ids = new Map<string, Readable[]>()
    for (const one of found) if ('manifest' in one) ids.set(one.manifest.id, [...(ids.get(one.manifest.id) ?? []), one])
    const batch: Candidate[] = []
    /** Those with no manifest to be read, one that was beside another before included: listed by their folders. */
    const unread: Found[] = found.filter((one) => 'problems' in one)
    for (const [id, news] of ids) {
      const listed = this.entries.get(id)
      const holder = listed?.manifest ? (listed as Candidate) : undefined
      const pool: Found[] = [...news]
      if (holder) {
        const { dir, builtIn } = holder.state
        const beside = await readAgain((holder.rivals ?? []).filter((rival) => !news.some((one) => samePlace(one, rival.dir))))
        // One that has taken another id since is not this one's to list: a `loadOne` of its folder takes it up.
        unread.push(...beside.filter((one) => 'problems' in one))
        pool.push({ dir, builtIn, manifest: holder.manifest }, ...beside.filter((one) => 'manifest' in one && one.manifest.id === id))
      }
      const { chosen, others } = chooseOne(pool, SDK_VERSION)
      if (holder && samePlace(holder.state, chosen.dir)) {
        this.listBeside(holder, others)
        this.changed()
        continue
      }
      if (holder) await this.remove(holder)
      const one = await candidate(chosen as Readable)
      for (const warning of one.state.manifestWarnings ?? []) this.log(id, warning)
      this.listBeside(one, others)
      batch.push(one)
    }
    const blocked = [...this.entries.values()].filter((e): e is Candidate => e.state.status === 'blocked' && e.manifest !== undefined)
    const all = [...batch, ...blocked]
    await this.startAll(all)
    // Last, so that a folder's name is never in the way of a toolkit's id.
    for (const one of unread) if ('problems' in one) this.refuse(one.dir, one.builtIn, one.problems)
    return all.filter((one) => this.started.includes(one))
  }

  private async bringInAndTell(found: Found[]): Promise<void> {
    for (const { manifest } of await this.bringIn(found)) this.tellStarted(manifest.id)
  }

  /** Lists these as the others of the toolkit's id. Each is logged when it is first said. */
  private listBeside(entry: Entry, others: ReturnType<typeof chooseOne>['others']): void {
    const said = new Set(entry.state.others?.map((other) => other.why))
    if (!others.length) {
      delete entry.rivals
      delete entry.state.others
      return
    }
    entry.rivals = others.map(({ found: { dir, builtIn } }) => ({ dir, builtIn }))
    entry.state.others = others.map(({ found, why }) => ({ version: 'manifest' in found ? found.manifest.version : '', builtIn: found.builtIn, dir: found.dir, why }))
    for (const { why } of entry.state.others) if (!said.has(why)) this.log(entry.state.id, why)
  }

  /** Takes `dir` out of the others listed beside the toolkit of this id, as when it is deleted. Nothing is stopped. */
  forgetOther(id: string, dir: string): Promise<void> {
    return this.inTurn(async () => {
      const entry = this.entries.get(id)
      if (entry?.rivals?.some((rival) => samePlace(rival, dir))) this.forgetBeside(entry, dir)
    })
  }

  /** Takes the folder `dir` out of the others of a toolkit's id. */
  private forgetBeside(entry: Entry, dir: string): void {
    // `rivals` and `state.others` have one place each for a folder, in one order.
    const keep = entry.rivals!.map((rival) => !samePlace(rival, dir))
    entry.state.others = entry.state.others!.filter((_other, at) => keep[at])
    entry.rivals = entry.rivals!.filter((_rival, at) => keep[at])
    if (!entry.rivals.length) {
      delete entry.rivals
      delete entry.state.others
    }
    this.changed()
  }

  /** Told of each toolkit a `loadOne` or an `unload` has started, once all it started are loaded. `loadAll` tells of none. */
  onStarted(cb: (id: string) => void): () => void {
    this.startListeners.add(cb)
    return () => void this.startListeners.delete(cb)
  }

  private tellStarted(id: string): void {
    for (const listener of this.startListeners) {
      try {
        listener(id)
      } catch (e) {
        console.error(e)
      }
    }
  }

  /**
   * Stops a toolkit and forgets it. What depends on it is stopped first, and stays, blocked, unless there is another
   * folder of its id: then the one `chooseOne` takes of those starts in its place, and what was blocked after it.
   * Those it starts are told of as a `loadOne`'s are.
   */
  unload(id: string): Promise<void> {
    return this.inTurn(async () => {
      const entry = this.entries.get(id)
      if (!entry) return
      await this.remove(entry)
      const others = await readAgain(entry.rivals ?? [])
      if (others.length) await this.bringInAndTell(others)
    })
  }

  /** Whether a loaded toolkit has a `deactivate` that has not been called. */
  get leaving(): boolean {
    return this.started.some((one) => one.module?.deactivate !== undefined)
  }

  /**
   * At a quit: calls the `deactivate` of each loaded toolkit, all at once, so that each has the whole of its time.
   * Nothing is released or told of, as the app is going. It does not wait its turn, so a toolkit being started or added
   * does not hold the quit up, and it does not reject.
   */
  async deactivateAll(): Promise<void> {
    const leaving = this.started.flatMap((one) => {
      const module = one.module
      if (module?.deactivate === undefined) return []
      // Called once, however often it is asked for.
      delete one.module
      return [this.deactivate(one.manifest.id, module)]
    })
    await Promise.all(leaving)
  }

  /** By name. */
  states(): ToolkitState[] {
    return [...this.entries.values()]
      .map((entry) => {
        const state = structuredClone(entry.state)
        // The one taken may not have started, and then it is not in use.
        if (state.status !== 'loaded') for (const other of state.others ?? []) other.why = other.why.replace(new RegExp(`${IN_USE}$`), ONLY_CHOSEN)
        return state
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  }

  /** Those that are loaded, each after what it depends on: the order they were started in. */
  loaded(): Array<{ manifest: ToolkitManifest; dir: string }> {
    return this.started.map(({ manifest, state }) => ({ manifest: structuredClone(manifest), dir: state.dir }))
  }

  /** The folder of the toolkit listed under this id, loaded or not, and the files that are its icon. */
  icons(id: string): { dir: string; files: string[] } | undefined {
    const entry = this.entries.get(id)
    return entry && { dir: entry.state.dir, files: iconFiles(entry.state.icon) }
  }

  /** What the window says of a toolkit's UI module. A word about another start of it, or about none, is dropped. */
  setUi(id: string, start: number, ui: UiState): void {
    const entry = this.entries.get(id)
    if (!entry || entry.state.uiModule?.start !== start) return
    const { state, problem } = entry.state.ui ?? {}
    // Told only of another word: the window reads the list after each change, and says its word again.
    if (state === ui.state && problem === ui.problem) return
    entry.state.ui = { ...ui }
    this.changed()
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  /** One call at a time: a toolkit is never started and stopped at once. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.queue.then(work)
    this.queue = done.catch(() => {})
    return done
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  private log(id: string, message: string): void {
    try {
      this.deps.log(id, message)
    } catch (e) {
      console.error(e)
    }
  }

  private release(id: string): void {
    try {
      this.deps.released(id)
    } catch (e) {
      this.log(id, `release failed: ${said(e)}`)
    }
  }

  /** `id`, or the first of `id~2`, `id~3`... that nothing has. No manifest's id has a `~`. */
  private freeId(id: string): string {
    let free = id
    for (let n = 2; this.entries.has(free); n++) free = `${id}~${n}`
    return free
  }

  private put(entry: Entry): void {
    const other = this.entries.get(entry.state.id)
    this.entries.set(entry.state.id, entry)
    // A folder listed under this name gives it up to the toolkit.
    if (other && other !== entry && !other.manifest) {
      other.state.id = this.freeId(other.state.id)
      this.entries.set(other.state.id, other)
    }
  }

  /** Lists a folder whose toolkit is not taken, with why. */
  private refuse(dir: string, builtIn: boolean, problems: string[]): Entry {
    const name = basename(dir)
    const entry: Entry = { state: stateOf(dir, builtIn, { id: this.freeId(name), name, version: '', description: '', items: [], dependsOn: [] }) }
    entry.state.problem = problems.join('\n')
    this.put(entry)
    this.log(entry.state.id, entry.state.problem)
    this.changed()
    return entry
  }

  private settle(entry: Entry, status: ToolkitState['status'], problem?: string): void {
    entry.state.status = status
    delete entry.state.uiModule
    delete entry.state.ui
    const { ui, views, panels } = entry.manifest ?? {}
    if (status === 'loaded' && ui !== undefined) {
      entry.state.uiModule = { path: ui, views: structuredClone(views ?? []), panels: structuredClone(panels ?? []), start: ++starts }
    }
    if (problem === undefined) delete entry.state.problem
    else entry.state.problem = problem
    this.put(entry)
    if (problem !== undefined) this.log(entry.state.id, problem)
    this.changed()
  }

  /** Starts each of `batch` after those of the batch it depends on. Those that go round in a circle are blocked. */
  private async startAll(batch: Candidate[]): Promise<void> {
    const waiting = new Map(batch.map((one) => [one.manifest.id, one]))
    /** The ids of the waiting ones that `from` waits on, at one remove or more. */
    const reached = (from: Candidate, seen = new Set<string>()): Set<string> => {
      for (const id of from.manifest.dependsOn) {
        const next = waiting.get(id)
        if (!next || seen.has(id)) continue
        seen.add(id)
        reached(next, seen)
      }
      return seen
    }
    while (waiting.size) {
      const next = [...waiting.values()].find((one) => !one.manifest.dependsOn.some((id) => waiting.has(id)))
      if (next) {
        waiting.delete(next.manifest.id)
        await this.startOne(next)
        continue
      }
      // Each waits on another, so there is a circle: all that are in one are found before any is taken out.
      const circles = [...waiting.values()]
        .map((one) => ({ one, reach: reached(one) }))
        .filter(({ one, reach }) => reach.has(one.manifest.id))
        .map(({ one, reach }) => ({ one, with: [...reach].filter((id) => reached(waiting.get(id)!).has(one.manifest.id)).sort() }))
      for (const circle of circles) {
        waiting.delete(circle.one.manifest.id)
        this.settle(circle.one, 'blocked', `is in a circle of dependencies: ${circle.with.join(', ')}`)
      }
    }
  }

  private async startOne(one: Candidate): Promise<void> {
    const { sdk, dependsOn } = one.manifest
    if (!satisfies(SDK_VERSION, sdk)) return this.settle(one, 'failed', `needs SDK ${sdk}; this ${APP_TITLE} has ${SDK_VERSION}`)
    const unmet = dependsOn.filter((id) => this.entries.get(id)?.state.status !== 'loaded')
    if (unmet.length) return this.settle(one, 'blocked', needs(unmet))
    const problem = await this.activate(one)
    if (problem !== null) return this.settle(one, 'failed', problem)
    this.started.push(one)
    this.settle(one, 'loaded')
  }

  /** Runs the toolkit's main module. Gives null when it has started, else why it has not. */
  private async activate(one: Candidate): Promise<string | null> {
    const { manifest, state } = one
    const { id, main } = manifest
    if (main === undefined) {
      this.owners.set(id, one)
      return null
    }
    let gaveUp = false
    const owns = (): boolean => this.owners.get(id) === one
    // The import is timed with the call: a module may await at its top.
    const starting = (async (): Promise<ToolkitMain | null> => {
      const file = await mainFile(state.dir, main)
      const module = (await import(/* @vite-ignore */ `${pathToFileURL(file).href}?load=${++loads}`)) as ToolkitMain
      if (typeof module.activate !== 'function') throw new Error(`${main} exports no activate`)
      if (gaveUp) return null
      this.owners.set(id, one)
      await module.activate(this.deps.hostFor(manifest, state.dir))
      // One that was given up on is released instead, and the id may be another's by now.
      if (!gaveUp && owns()) this.deps.activated(id)
      return module
    })()
    try {
      const done = await within(starting, ACTIVATE_TIMEOUT_MS)
      if (done) {
        one.module = done.value!
        return null
      }
    } catch (e) {
      if (owns()) this.release(id)
      return inside(state.dir, said(e))
    }
    gaveUp = true
    if (owns()) this.release(id)
    // It may still finish: then it is stopped, and what it registered meanwhile is taken away, unless the id has
    // since been given to another.
    void starting.then(
      async (module) => {
        if (!module) return
        await this.deactivate(id, module)
        if (owns()) this.release(id)
      },
      () => {
        if (owns()) this.release(id)
      }
    )
    return `did not finish starting in ${ACTIVATE_TIMEOUT_MS / 1000} s`
  }

  private async deactivate(id: string, module: ToolkitMain): Promise<void> {
    try {
      const done = await within((async () => module.deactivate?.())(), DEACTIVATE_TIMEOUT_MS)
      if (!done) this.log(id, `deactivate did not finish in ${DEACTIVATE_TIMEOUT_MS / 1000} s`)
    } catch (e) {
      this.log(id, `deactivate failed: ${said(e)}`)
    }
  }

  /** Deactivates and releases a loaded toolkit. */
  private async stop(one: Candidate): Promise<void> {
    this.started = this.started.filter((other) => other !== one)
    if (one.module) await this.deactivate(one.manifest.id, one.module)
    delete one.module
    this.release(one.manifest.id)
  }

  private async remove(entry: Entry): Promise<void> {
    const loaded = this.started.find((one) => one === entry)
    if (loaded) {
      // `started` has each after what it depends on, so one pass finds all that lean on this one.
      const gone = new Set([loaded.manifest.id])
      const leaning: Candidate[] = []
      for (const one of this.started) {
        if (!one.manifest.dependsOn.some((id) => gone.has(id))) continue
        gone.add(one.manifest.id)
        leaning.push(one)
      }
      for (const one of leaning.reverse()) {
        await this.stop(one)
        this.settle(one, 'blocked', needs(one.manifest.dependsOn.filter((id) => gone.has(id))))
      }
      await this.stop(loaded)
    }
    this.entries.delete(entry.state.id)
    this.changed()
  }
}
