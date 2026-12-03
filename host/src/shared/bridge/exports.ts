// What the window may ask about exports: its part of `Bridge`. All of it is the person's.

import type { ExportItemView, ExportReport, ExportRow, SavedPieces, UsualAnswer } from '../exports'

export interface ExportAsk {
  item: string
  export: string
  options: Record<string, unknown>
}

/** What "Show in folder" shows: a set, or the project's exports folder, whole or an item's in it. */
export type ExportShow = { set: string } | { item: string | null }

export interface ExportsBridge {
  exports: {
    /** The rows of the Export page's table. */
    page(projectId: string): Promise<ExportRow[]>
    /** One item whole, as the page shows it under the table; null for one it does not list. */
    item(projectId: string, item: string): Promise<ExportItemView | null>
    /** The usual export of an item, for its row's "Make usual". */
    usual(projectId: string, item: string): Promise<UsualAnswer>
    /** The saved exports there are, for what offers to run them. */
    saved(projectId: string): Promise<Array<{ id: string; item: string }>>
    /** "Make": one set. Resolves once it is made, with its verdict, or that it was made earlier. */
    make(projectId: string, ask: ExportAsk & { pieces?: string[] }): Promise<string>
    save(projectId: string, ask: ExportAsk & { pieces: SavedPieces }): Promise<void>
    /** Forgets a saved export. Its files stay. */
    unsave(projectId: string, savedId: string): Promise<void>
    keepUpToDate(projectId: string, savedId: string, on: boolean): Promise<string>
    /** "Export": the saved exports of an item, or with null all of them. */
    run(projectId: string, item: string | null): Promise<ExportReport[]>
    /** "Replace it" and "Remove it", for one file the page offered, as it was then. */
    replace(projectId: string, savedId: string, name: string, seen: string): Promise<ExportReport>
    /** "Replace all": every file of one saved export that the question listed, each as it was then. */
    replaceAll(projectId: string, savedId: string, files: Array<{ name: string; seen: string }>): Promise<ExportReport>
    removeFile(projectId: string, savedId: string, name: string, seen: string): Promise<void>
    /** "Keep" of a set, and its "Remove". */
    keep(projectId: string, setId: string, kept: boolean): Promise<void>
    remove(projectId: string, setId: string): Promise<void>
    show(projectId: string, what: ExportShow): Promise<void>
    onChange(cb: (message: { projectId: string }) => void): () => void
  }
}
