// The channels of the shelf: shelf:list, shelf:uses, shelf:use, shelf:remove, shelf:changeFolder, shelf:preview, shelf:previewLeave, and to the window
// shelf:change. Each change the window asks for is the person's own click.

import { MAX_DRAWN_BYTES, MAX_PREVIEW_IMAGE_BYTES, type PreviewShown } from '../../shared/preview'
import type { KnownProject } from '../../shared/project'
import { plainBytes } from '../previews/cache'
import type { ShelfUseResult } from '../../shared/shelf'
import { CopyHasChanges, type ShelfStore } from '../shelf/store'
import type { IpcSeam } from './seam'

export type ShelfDesk = Pick<ShelfStore, 'list' | 'uses' | 'use' | 'remove' | 'changeFolder' | 'onChange' | 'preview' | 'onPreviewsAgain'>

export function registerShelfIpc({ handle, broadcast, openProject, mustBeOpen }: IpcSeam, shelf: ShelfDesk, known: () => Promise<KnownProject[]>): void {
  handle('shelf:list', (id: unknown) => shelf.list(openProject(id) ?? null))
  // The projects are those main knows: the window names none.
  handle('shelf:uses', async () => shelf.uses(await known()))
  // A copy with changes of its own is answered, not thrown: the window asks the person, and asks again with `replace`,
  // the version they were asked about. Only that refusal is answered so; every other one is thrown and shown as it was.
  handle('shelf:use', async (id: unknown, entry: unknown, item: unknown, replace: unknown): Promise<ShelfUseResult> => {
    const yes = Number.isInteger(replace) && (replace as number) > 0 ? { replace: true, version: replace as number } : {}
    try {
      await shelf.use(mustBeOpen(id), { entry: String(entry), item: String(item), ...yes })
      return { used: true }
    } catch (e) {
      if (e instanceof CopyHasChanges) return { used: false, changes: { folder: e.folder, version: e.version } }
      throw e
    }
  })
  handle('shelf:remove', (entry: unknown) => shelf.remove(String(entry)))
  // The folder is the one the person chooses in the dialog: the window names none.
  handle('shelf:changeFolder', () => shelf.changeFolder())
  // What is on screen asks for its picture and says when it is not any more. The window names an entry, never a file: what
  // comes back is the kept picture as an address its `<img>` shows.
  const wanted = new Map<string, AbortController>()
  handle('shelf:preview', async (entry: unknown): Promise<PreviewShown | null> => {
    const id = String(entry)
    const stop = new AbortController()
    wanted.get(id)?.abort()
    wanted.set(id, stop)
    try {
      const picture = await shelf.preview(id, stop.signal)
      if (!picture || stop.signal.aborted) return null
      const bytes = await plainBytes(picture.file, Math.max(MAX_DRAWN_BYTES, MAX_PREVIEW_IMAGE_BYTES))
      return bytes ? { src: `data:${picture.type};base64,${bytes.toString('base64')}` } : null
    } finally {
      if (wanted.get(id) === stop) wanted.delete(id)
    }
  })
  handle('shelf:previewLeave', (entry: unknown) => void wanted.get(String(entry))?.abort())
  shelf.onChange(() => broadcast('shelf:change', null))
  shelf.onPreviewsAgain((toolkit) => broadcast('shelf:previewsAgain', toolkit))
}
