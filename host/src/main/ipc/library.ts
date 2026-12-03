// The channels of the libraries: library:sections, library:search, library:describe, library:preview,
// library:previewLeave, and to the window library:change. The window names a toolkit, a library and an entry by their
// ids and never a file: what comes back is what the host has held to its limits, and a picture as an address.

import type { LibraryDescribed, LibrarySearched, LibrarySection } from '../../shared/library'
import { MAX_DRAWN_BYTES, MAX_PREVIEW_IMAGE_BYTES, type PreviewShown } from '../../shared/preview'
import type { LibraryDesk } from '../library/desk'
import { plainBytes } from '../previews/cache'
import type { IpcSeam } from './seam'

export type LibraryIpcDesk = Pick<LibraryDesk, 'sections' | 'search' | 'describe' | 'preview' | 'onChange'>

/** The window's searches are one asker's: a newer one for a library takes the place of the one before. */
export const WINDOW_ASKER = 'window'

export function registerLibraryIpc({ handle, broadcast }: IpcSeam, library: LibraryIpcDesk): void {
  handle('library:sections', (): LibrarySection[] => library.sections())
  handle('library:search', (toolkit: unknown, id: unknown, query: unknown): Promise<LibrarySearched> => library.search(String(toolkit), String(id), String(query ?? ''), WINDOW_ASKER))
  handle('library:describe', (toolkit: unknown, id: unknown, entry: unknown): Promise<LibraryDescribed> => library.describe(String(toolkit), String(id), String(entry)))
  // What is on screen asks for its picture and says when it is not any more, as the shelf's do.
  const wanted = new Map<string, AbortController>()
  handle('library:preview', async (toolkit: unknown, id: unknown, entry: unknown): Promise<PreviewShown | null> => {
    const name = JSON.stringify([String(toolkit), String(id), String(entry)])
    const stop = new AbortController()
    wanted.get(name)?.abort()
    wanted.set(name, stop)
    try {
      const picture = await library.preview(String(toolkit), String(id), String(entry), stop.signal)
      if (!picture || stop.signal.aborted) return null
      const bytes = await plainBytes(picture.file, Math.max(MAX_DRAWN_BYTES, MAX_PREVIEW_IMAGE_BYTES))
      return bytes ? { src: `data:${picture.type};base64,${bytes.toString('base64')}` } : null
    } finally {
      if (wanted.get(name) === stop) wanted.delete(name)
    }
  })
  handle('library:previewLeave', (toolkit: unknown, id: unknown, entry: unknown) => void wanted.get(JSON.stringify([String(toolkit), String(id), String(entry)]))?.abort())
  library.onChange(() => broadcast('library:change', null))
}
