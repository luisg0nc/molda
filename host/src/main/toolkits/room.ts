// What main does for the Toolkits room: the list, a check run again, and a toolkit added or removed.

import { basename, dirname, resolve } from 'node:path'
import { APP_TITLE } from '../../shared/app'
import type { ActionLine, AddHow, AddResult, AddSource, ShownIcon, ToolkitDownload, ToolkitQuestion, ToolkitState, UiReport } from '../../shared/toolkits'
import { said } from '../../shared/within'
import { checkIcon, iconFiles } from './icon'
import { type AddDeps, addFrom, type Asked, sweep, uninstall } from './install'
import { iconStamp, type Loader } from './loader'
import type { EngineChoiceAnswer, engineChoice } from './engineChoice'
import { type StateParts, toolkitStates } from './states'

export interface DeskDeps extends Omit<StateParts, 'engine'>, Pick<AddDeps, 'into' | 'downloads' | 'fetcher' | 'rename'> {
  /** Where each toolkit's engines run, and the person's choice of it; with none, nothing is said of it. */
  engines?: ReturnType<typeof engineChoice>
  loader: Loader
  /** The dialog for the folder of a toolkit; null when none is chosen. */
  pickFolder(): Promise<string | null>
  /** The dialog for a toolkit's archive, in the same way. */
  pickFile(): Promise<string | null>
  /** Tells the person something, once for each id (`notices.ts`). */
  notify(id: string, text: string): void
}

export interface ToolkitsDesk {
  /**
   * Done once what a cut short run left of an add has been seen to (`sweep`). The toolkits are looked for after it:
   * it may put one back.
   */
  swept: Promise<void>
  list(): Promise<ToolkitState[]>
  /** "Check again". */
  check(id: string): Promise<void>
  /**
   * The person's choice of where a toolkit's engines run on this computer. `stopBuilds`: they said yes to stopping its
   * builds that run, without which a change while one runs is refused, with the items that build.
   */
  setEngineIn(id: string, where: 'native' | 'container', opts?: { stopBuilds?: boolean }): Promise<EngineChoiceAnswer>
  /** The button of a check's action. One at a time for a toolkit: a press while one runs is ignored. */
  action(id: string, actionId: string): void
  cancelAction(id: string): void
  onActionLine(cb: (line: ActionLine) => void): () => void
  /**
   * "Add a toolkit": the dialog for a folder or an archive, or the address given. Then as `addFrom`. Null where
   * nothing was chosen.
   */
  add(how?: AddHow): Promise<AddResult | null>
  /**
   * Adds the toolkit of this source, once the person has said to: it replaces an older added copy of its id, if one,
   * and is loaded at once. Null where the person said no.
   */
  addFrom(source: AddSource): Promise<AddResult | null>
  /**
   * Cancels the download of this number while it is under way or being unpacked: its add answers null and leaves
   * nothing behind. After that, and for any other number, nothing.
   */
  cancelDownload(download: number): void
  /** Told how each download goes, and that it is over. */
  onDownload(cb: (now: ToolkitDownload) => void): () => void
  /** Stops an added toolkit and deletes its folder. Its environment and every project's files are left alone. */
  remove(id: string): Promise<void>
  /**
   * Deletes an added folder that is listed as another of the toolkit of this id, by its folder (`ToolkitState.others`).
   * What runs is left alone, as are its environment and every project's files.
   */
  removeOther(id: string, dir: string): Promise<void>
  /** Told when the list, or the readiness of one in it, changes. */
  onChange(cb: () => void): () => void
  /** Who puts a question to the person. */
  onAsk(cb: (question: ToolkitQuestion) => void): void
  answer(ask: number, yes: boolean): void
  /** What the window says of a toolkit's UI module (`UiReport`). It is not taken at its word. */
  uiState(report: unknown): void
  /**
   * The folder and the icon files of a toolkit by its id: of the one the person is asked about adding, else of one
   * that is listed. It is what the window is served of a toolkit that is not loaded (`protocols.ts`).
   */
  icons(id: string): { dir: string; files: string[] } | undefined
}

/** How often at most the window is told how far a download is. */
const DOWNLOAD_TELL_MS = 250

/** The most characters of why a UI did not load. */
const UI_PROBLEM_LIMIT = 1000

function readReport(report: unknown): UiReport | null {
  const { id, start, ui } = (typeof report === 'object' && report !== null ? report : {}) as Partial<UiReport>
  if (typeof id !== 'string' || typeof start !== 'number') return null
  if (ui?.state === 'loaded') return { id, start, ui: { state: 'loaded' } }
  if (ui?.state !== 'failed') return null
  const problem = typeof ui.problem === 'string' && ui.problem !== '' ? ui.problem.slice(0, UI_PROBLEM_LIMIT) : 'no reason was given'
  return { id, start, ui: { state: 'failed', problem } }
}

export function toolkitsDesk({ loader, registry, readiness, into, downloads, pickFolder, pickFile, fetcher, rename, notify, engines }: DeskDeps): ToolkitsDesk {
  let asker: ((question: ToolkitQuestion) => void) | null = null
  let asks = 0
  /** The question the person has not answered. */
  let waiting: { ask: number; done(yes: boolean): void } | null = null
  /** The icon of the toolkit asked about, which is staged and not added yet: its files are served from there. */
  let asked: { icon: ShownIcon; dir: string } | null = null

  const answer = (ask: number, yes: boolean): void => {
    if (waiting?.ask !== ask) return
    const { done } = waiting
    waiting = null
    done(yes)
  }

  /** One question at a time: one that nobody answered (the window was loaded again) is a no once another is asked. */
  const askPerson = (question: Omit<ToolkitQuestion, 'ask'>): Promise<boolean> => {
    if (waiting) answer(waiting.ask, false)
    if (!asker) return Promise.resolve(false)
    const ask = ++asks
    return new Promise((done) => {
      waiting = { ask, done }
      asker!({ ask, ...question })
    })
  }

  /** What the add would do to what runs, for the question to say, and no more than that. */
  const outcome = async (manifest: Asked['manifest'], target: string, old: string | undefined): Promise<Pick<ToolkitQuestion, 'stops' | 'behind'>> => {
    const coming = { dir: target, builtIn: false, manifest }
    const { chosen, running } = await loader.foresee(coming, old)
    const wins = chosen === coming
    const replaced = running !== undefined && old !== undefined && resolve(running.dir) === resolve(old)
    return {
      // The one replaced goes whatever is chosen; another only for one that goes ahead of it.
      ...(running && (replaced || wins) ? { stops: { version: running.version, builtIn: running.builtIn, replaced } } : {}),
      ...(!wins && 'manifest' in chosen ? { behind: { version: chosen.manifest.version, builtIn: chosen.builtIn } } : {})
    }
  }

  const askAbout = async ({ staged, manifest, target, old, ...about }: Asked): Promise<boolean> => {
    const { id, name, version } = manifest
    const will = await outcome(manifest, target, old)
    // The address of a loaded toolkit's icon is served from the one that runs, which this is not.
    const running = loader.loaded().some((one) => one.manifest.id === id)
    const good = running ? undefined : (await checkIcon(staged, manifest.icon)).icon
    const mine = good ? { icon: { ...good, id, stamp: iconStamp() }, dir: staged } : null
    asked = mine
    try {
      return await askPerson({ id, name, version, ...about, ...will, ...(mine ? { icon: mine.icon } : {}) })
    } finally {
      // A question asked since has an icon of its own here.
      if (asked === mine) asked = null
    }
  }

  /** Runs `work`, which may start toolkits: each it starts is checked. Not waited for: a check may take as long as it is given. */
  const checked = async (work: () => Promise<unknown>): Promise<void> => {
    const off = loader.onStarted((started) => void readiness.run(started))
    try {
      await work()
    } finally {
      off()
    }
  }

  const swept = sweep(into, downloads, notify)

  const downloadListeners = new Set<(now: ToolkitDownload) => void>()
  /** The downloads that can still be cancelled, by their numbers. */
  const cancels = new Map<number, AbortController>()
  let lastDownload = 0

  const tell = (now: ToolkitDownload): void => downloadListeners.forEach((listener) => listener(now))

  /**
   * Passes on how a download is, at most once in `DOWNLOAD_TELL_MS` while it goes: the first at once, the newest of
   * those held back when that time is up, and its end at once, after which nothing of it is told.
   */
  const teller = (download: number): NonNullable<AddDeps['downloading']> => {
    let held: ToolkitDownload | null = null
    let quiet: ReturnType<typeof setTimeout> | undefined
    const say = (now: ToolkitDownload): void => {
      tell(now)
      quiet = setTimeout(() => {
        quiet = undefined
        const next = held
        held = null
        if (next) say(next)
      }, DOWNLOAD_TELL_MS)
    }
    return (now) => {
      if (!now) {
        clearTimeout(quiet)
        cancels.delete(download)
        return tell({ download, over: true })
      }
      if (quiet === undefined) say({ download, ...now })
      else held = { download, ...now }
    }
  }

  const add = async (source: AddSource): Promise<AddResult | null> => {
    await swept
    const download = 'url' in source ? ++lastDownload : undefined
    const cancel = new AbortController()
    if (download !== undefined) cancels.set(download, cancel)
    try {
      const added = await addFrom(source, {
        into,
        downloads,
        fetcher,
        rename,
        signal: cancel.signal,
        ...(download === undefined ? {} : { downloading: teller(download) }),
        ask: askAbout,
        load: (target, old, move) =>
          checked(async () => {
            if (old !== undefined) return loader.replace(old, target, move)
            await move()
            await loader.loadOne(target, false)
          })
      })
      return added && { ok: true, id: added.id }
    } catch (e) {
      return { ok: false, problem: said(e) }
    } finally {
      if (download !== undefined) cancels.delete(download)
    }
  }

  /** Throws unless `folder`, of the toolkit named, is one the person added: only a folder among those is deleted. */
  const mustBeAdded = (name: string, folder: { dir: string; builtIn: boolean }): void => {
    if (folder.builtIn) throw new Error(`${name} comes with ${APP_TITLE} and cannot be removed.`)
    // Never the folder of the added ones itself, which is listed when it cannot be read.
    if (resolve(dirname(folder.dir)) !== resolve(into)) throw new Error(`${APP_TITLE} did not add ${name}, so it does not remove it.`)
  }

  return {
    swept,
    list: () => toolkitStates({ loader, registry, readiness, ...(engines ? { engine: (id) => engines.state(id) } : {}) }),
    check: async (id) => void (await readiness.run(id)),
    setEngineIn: async (id, where, opts) => (engines ? engines.set(id, where, opts) : { ok: false, problem: 'No engine can be moved here.' }),
    action: (id, actionId) => readiness.act(id, actionId),
    cancelAction: (id) => readiness.cancel(id),
    onActionLine: (cb) => readiness.onLine(cb),
    add: async (how = 'folder') => {
      if (typeof how === 'object') return add(how)
      const path = how === 'file' ? await pickFile() : await pickFolder()
      return path === null ? null : add(how === 'file' ? { file: path } : { folder: path })
    },
    addFrom: add,
    cancelDownload: (download) => cancels.get(download)?.abort(),
    onDownload: (cb) => {
      downloadListeners.add(cb)
      return () => void downloadListeners.delete(cb)
    },
    remove: async (id) => {
      const state = loader.states().find((one) => one.id === id)
      if (!state) return
      mustBeAdded(state.name, state)
      // Another folder of its id may start in its place.
      await checked(() => loader.unload(id))
      await uninstall(basename(state.dir), into)
    },
    removeOther: async (id, dir) => {
      const state = loader.states().find((one) => one.id === id)
      if (!state) return
      // The window's folder is only a name to look one up by: what is deleted is one the loader lists.
      const other = state.others?.find((one) => one.dir === dir)
      if (!other) throw new Error(`${APP_TITLE} did not add that copy of ${state.name}, so it does not remove it.`)
      mustBeAdded(state.name, other)
      await uninstall(basename(other.dir), into)
      await loader.forgetOther(id, other.dir)
    },
    onChange: (cb) => {
      const offs = [loader.onChange(cb), readiness.onChange(cb)]
      return () => offs.forEach((off) => off())
    },
    onAsk: (cb) => void (asker = cb),
    icons: (id) => (asked?.icon.id === id ? { dir: asked.dir, files: iconFiles(asked.icon) } : loader.icons(id)),
    answer,
    uiState: (report) => {
      const read = readReport(report)
      if (read) loader.setUi(read.id, read.start, read.ui)
    }
  }
}
