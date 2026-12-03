// The picture of a library entry its toolkit made: asked for while the entry is on screen, and let go of when it is not.
// A null is the toolkit's logo, and nothing is said of why: main logs it.

import { type Picture, usePreview } from './previews'

export function useLibraryPreview(toolkit: string, library: string, entry: string, wanted: boolean): Picture {
  return usePreview(
    `library:${JSON.stringify([toolkit, library, entry])}`,
    toolkit,
    () => ({ ask: () => window.molda.library.preview(toolkit, library, entry), leave: () => window.molda.library.previewLeave(toolkit, library, entry) }),
    wanted
  )
}
