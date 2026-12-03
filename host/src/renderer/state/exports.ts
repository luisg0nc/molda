// Exports as the window holds them: what is saved in the project on show, what the Export page shows while it is up,
// and what came of what was asked. Main alone exports; the window asks, and draws what it is told.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { ExportAsk, ExportShow } from '../../shared/bridge/exports'
import type { ExportItemView, ExportReport, ExportRow, SavedPieces, UsualAnswer } from '../../shared/exports'
import { reason } from '../ui/reason'

/** The `busy` of a press of "Export all". */
export const ALL = '*'

export interface ExportsState {
  /** The saved exports there are, for the buttons that run them. */
  saved: Array<{ id: string; item: string }>
  /** The rows of the page's table; null while it has not been told. */
  rows: ExportRow[] | null
  /** The item the person chose in the table, for the run; null while they have chosen none. */
  chosen: string | null
  /** The item under the table, whole; null while it has not been told. */
  detail: ExportItemView | null
  /** What was last answered of each item's usual export. */
  usual: Record<string, UsualAnswer>
  /** The items something is being asked of, and `ALL` while all are exported. */
  busy: string[]
  reports: ExportReport[] | null
  /** Whose press the reports are of: an item's "Export", or `ALL`. */
  ran: string | null
  said: string | null
  problem: string | null
}

const FIRST: ExportsState = { saved: [], rows: null, chosen: null, detail: null, usual: {}, busy: [], reports: null, ran: null, said: null, problem: null }

/** The items whose usual export is being asked, and whether it was asked again meanwhile. */
const asking = new Map<string, boolean>()

export const exportsStore = createStore<ExportsState>(() => FIRST)

export const useExports = <T>(pick: (s: ExportsState) => T): T => useZustand(exportsStore, pick)

/** One thing asked of main: what it comes to, or why not, is said. It does not reject. */
async function ask(item: string | null, work: () => Promise<{ said?: string; reports?: ExportReport[] } | void>): Promise<void> {
  const busy = item === null ? [] : [item]
  exportsStore.setState((s) => ({ busy: [...s.busy, ...busy], said: null, problem: null }))
  try {
    const came = await work()
    if (came) exportsStore.setState(came)
  } catch (e) {
    exportsStore.setState({ problem: reason(e) })
  } finally {
    exportsStore.setState((s) => {
      const left = [...s.busy]
      for (const one of busy) left.splice(left.indexOf(one), 1)
      return { busy: left }
    })
  }
}

/** Asks main for an item's usual export: one ask at a time for each, and one more for what was asked meanwhile. */
async function seeUsual(projectId: string, item: string): Promise<void> {
  if (asking.has(item)) {
    asking.set(item, true)
    return
  }
  asking.set(item, false)
  const mine = asking
  try {
    const answer = await window.molda.exports.usual(projectId, item)
    if (mine.has(item)) exportsStore.setState((s) => ({ usual: { ...s.usual, [item]: answer } }))
  } catch {
    // Of a project that has been left. The row goes on looking until it is asked again.
  }
  const again = asking.get(item)
  asking.delete(item)
  if (again) await seeUsual(projectId, item)
}

/** What a press that replaces files came to, in the window's words. */
const cameOf = (report: ExportReport): { said: string } => ({ said: report.brief ?? report.words })

export const exportActions = {
  /** "Export" of an item, or with null "Export all". */
  run: (projectId: string, item: string | null): Promise<void> => {
    exportsStore.setState({ reports: null, ran: item ?? ALL })
    return ask(item ?? ALL, async () => ({ reports: await window.molda.exports.run(projectId, item) }))
  },
  choose: (item: string): void => exportsStore.setState({ chosen: item }),
  seeUsual: (projectId: string, item: string): void => void seeUsual(projectId, item),
  closeReports: (): void => exportsStore.setState({ reports: null }),
  make: (projectId: string, spec: ExportAsk & { pieces?: string[] }): Promise<void> => ask(spec.item, async () => ({ said: await window.molda.exports.make(projectId, spec) })),
  save: (projectId: string, spec: ExportAsk & { pieces: SavedPieces }): Promise<void> => ask(spec.item, () => window.molda.exports.save(projectId, spec)),
  unsave: (projectId: string, savedId: string): Promise<void> => ask(null, () => window.molda.exports.unsave(projectId, savedId)),
  keepUpToDate: (projectId: string, savedId: string, on: boolean): Promise<void> => ask(null, async () => ({ said: await window.molda.exports.keepUpToDate(projectId, savedId, on) })),
  replace: (projectId: string, savedId: string, name: string, seen: string): Promise<void> => ask(null, async () => cameOf(await window.molda.exports.replace(projectId, savedId, name, seen))),
  replaceAll: (projectId: string, savedId: string, files: Array<{ name: string; seen: string }>): Promise<void> =>
    ask(null, async () => cameOf(await window.molda.exports.replaceAll(projectId, savedId, files))),
  removeFile: (projectId: string, savedId: string, name: string, seen: string): Promise<void> => ask(null, () => window.molda.exports.removeFile(projectId, savedId, name, seen)),
  keep: (projectId: string, setId: string, kept: boolean): Promise<void> => ask(null, () => window.molda.exports.keep(projectId, setId, kept)),
  remove: (projectId: string, setId: string): Promise<void> => ask(null, () => window.molda.exports.remove(projectId, setId)),
  show: (projectId: string, what: ExportShow): Promise<void> => ask(null, () => window.molda.exports.show(projectId, what)),
  /** As the window began: nothing of a project. */
  reset: (): void => {
    asking.clear()
    exportsStore.setState(FIRST, true)
  }
}

/** Reads again whenever main says exports or items have changed: one read at a time, and one more for what came meanwhile. */
function follow(projectId: string, read: () => Promise<Partial<ExportsState>>): () => void {
  let gone = false
  let reading = false
  let again = false
  const load = async (): Promise<void> => {
    if (reading) {
      again = true
      return
    }
    reading = true
    do {
      again = false
      try {
        const got = await read()
        if (!gone) exportsStore.setState(got)
      } catch (e) {
        if (!gone) exportsStore.setState({ problem: reason(e) })
      }
    } while (again && !gone)
    reading = false
  }
  const heard = ({ projectId: of }: { projectId: string }): void => {
    if (of === projectId) void load()
  }
  // The items' own change names no project: a toolkit switched, or an item made or gone.
  const offs = [window.molda.exports.onChange(heard), window.molda.items.onChange(() => void load())]
  void load()
  return () => {
    gone = true
    for (const off of offs) off()
  }
}

/** What is saved in this project, from now on. Returns what stops it and puts all of the project's away. */
export function connectExports(projectId: string): () => void {
  const stop = follow(projectId, async () => ({ saved: await window.molda.exports.saved(projectId) }))
  return () => {
    stop()
    exportActions.reset()
  }
}

/** The rows of the Export page's table, while it is up. */
export function connectExportPage(projectId: string): () => void {
  const stop = follow(projectId, async () => ({ rows: await window.molda.exports.page(projectId) }))
  return () => {
    stop()
    exportsStore.setState({ rows: null, said: null, problem: null })
  }
}

/** The item under the table, while it is the one shown. */
export function connectExportItem(projectId: string, item: string): () => void {
  const stop = follow(projectId, async () => ({ detail: await window.molda.exports.item(projectId, item) }))
  return () => {
    stop()
    exportsStore.setState({ detail: null })
  }
}
