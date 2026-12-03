// The channels of exports (`shared/bridge/exports.ts`). What the window names is not taken at its word: a project must
// be the one that is open, a set and a saved export are found by their ids, and a file is one the page offered.

import type { SavedPieces } from '../../shared/exports'
import type { ExportAsk, ExportShow } from '../../shared/bridge/exports'
import type { ProjectInfo } from '../../shared/project'
import { exportItem, exportRows, folderToShow } from '../exports/page'
import type { Exporter } from '../exports/run'
import type { ChosenFile, SavedExports } from '../exports/saved'
import type { ExportStore } from '../exports/store'
import type { IpcSeam } from './seam'

export interface ExportsIpcDeps {
  store: ExportStore
  exporter: Exporter
  saved: SavedExports
  /** Told of a build that has landed: the page says which build is the newest, and which failed. */
  onBuild(fn: (projectId: string) => void): void
  /** Shows a file or folder in the person's file manager. It writes nothing. */
  reveal(path: string): void
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 2000 && value.every((one) => typeof one === 'string')

/** At most as many as an export can have pieces. */
const areFiles = (value: unknown): value is ChosenFile[] =>
  Array.isArray(value) && value.length <= 2000 && value.every((one) => typeof (one as ChosenFile | null)?.name === 'string' && typeof (one as ChosenFile).seen === 'string')

function readAsk(value: unknown): ExportAsk & { pieces: unknown } {
  const { item, export: exportId, options, pieces } = (value ?? {}) as { item?: unknown; export?: unknown; options?: unknown; pieces?: unknown }
  if (typeof item !== 'string' || typeof exportId !== 'string' || typeof options !== 'object' || options === null || Array.isArray(options)) throw new Error('That is no export.')
  return { item, export: exportId, options: options as Record<string, unknown>, pieces }
}

export function registerExportsIpc({ handle, broadcast, openProject, mustBeOpen }: IpcSeam, { store, exporter, saved, onBuild, reveal }: ExportsIpcDeps): void {
  handle('exports:page', (id: unknown) => exportRows(exporter, saved, mustBeOpen(id)))
  handle('exports:item', (id: unknown, item: unknown) => exportItem(exporter, saved, mustBeOpen(id), String(item)))
  handle('exports:usual', (id: unknown, item: unknown) => exporter.usual(mustBeOpen(id), String(item)))
  handle('exports:saved', (id: unknown) => {
    const project = openProject(id)
    return project ? saved.runnable(project).map(({ id: savedId, item }) => ({ id: savedId, item })) : []
  })
  handle('exports:make', async (id: unknown, asked: unknown) => {
    const project: ProjectInfo = mustBeOpen(id)
    const { pieces, ...ask } = readAsk(asked)
    if (pieces !== undefined && !isStrings(pieces)) throw new Error('Those are no pieces.')
    const started = await exporter.start(project, { ...ask, ...(pieces === undefined ? {} : { pieces }) })
    return 'earlier' in started ? started.words : (await started.done).verdict
  })
  handle('exports:save', async (id: unknown, asked: unknown) => {
    const { pieces, ...ask } = readAsk(asked)
    if (pieces !== 'all' && !isStrings(pieces)) throw new Error('Those are no pieces.')
    await saved.save(mustBeOpen(id), { ...ask, pieces: pieces as SavedPieces })
  })
  handle('exports:unsave', (id: unknown, savedId: unknown) => saved.remove(mustBeOpen(id), String(savedId)))
  handle('exports:keepUpToDate', (id: unknown, savedId: unknown, on: unknown) => saved.keepUpToDate(mustBeOpen(id), String(savedId), on === true))
  handle('exports:run', (id: unknown, item: unknown) => saved.run(mustBeOpen(id), item === null ? null : String(item)))
  handle('exports:replace', (id: unknown, savedId: unknown, name: unknown, seen: unknown) => saved.replace(mustBeOpen(id), String(savedId), String(name), String(seen)))
  handle('exports:replaceAll', (id: unknown, savedId: unknown, files: unknown) => {
    if (!areFiles(files)) throw new Error('Those are no files.')
    return saved.replaceAll(mustBeOpen(id), String(savedId), files.map(({ name, seen }) => ({ name, seen })))
  })
  handle('exports:removeFile', (id: unknown, savedId: unknown, name: unknown, seen: unknown) => saved.removeFile(mustBeOpen(id), String(savedId), String(name), String(seen)))
  handle('exports:keep', (id: unknown, setId: unknown, kept: unknown) => exporter.keep(mustBeOpen(id).id, String(setId), kept === true))
  handle('exports:remove', (id: unknown, setId: unknown) => exporter.remove(mustBeOpen(id), String(setId)))
  handle('exports:show', (id: unknown, what: unknown) => {
    const project = mustBeOpen(id)
    const { set, item } = (what ?? {}) as { set?: unknown; item?: unknown }
    const asked: ExportShow = typeof set === 'string' ? { set } : { item: typeof item === 'string' ? item : null }
    reveal(folderToShow(store, project, asked))
  })

  // Of a project that has been left, nothing is said.
  const changed = (projectId: string): void => {
    if (openProject(projectId)) broadcast('exports:change', { projectId })
  }
  store.onChange(changed)
  saved.onChange(changed)
  exporter.onChange(changed)
  onBuild(changed)
}
