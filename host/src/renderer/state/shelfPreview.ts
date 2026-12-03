// The picture of a shelf entry its toolkit made: asked for while the entry is on screen, and let go of when it is not. A
// null is the toolkit's logo, and nothing is said of why: main logs it.

import { type Picture, usePreview } from './previews'

export function useShelfPreview(entry: string, version: number, toolkit: string, wanted: boolean): Picture {
  return usePreview(`shelf:${entry}@${version}`, toolkit, () => ({ ask: () => window.molda.shelf.preview(entry), leave: () => window.molda.shelf.previewLeave(entry) }), wanted)
}
