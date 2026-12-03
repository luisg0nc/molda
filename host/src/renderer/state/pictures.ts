// Which items of the project on show have a picture, each by its version. Main alone takes and keeps them: the window
// asks for an image only of an item listed here, at an address with its version.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'

export const picturesStore = createStore<{ versions: Record<string, string> }>(() => ({ versions: {} }))

export const usePictures = (): Record<string, string> => useZustand(picturesStore, (s) => s.versions)

/** The pictures of this project's items, those that are there and those taken from now on. Returns what stops it and puts them away. */
export function connectPictures(projectId: string): () => void {
  let gone = false
  const off = window.molda.pictures.onChange(({ projectId: of, item, version }) => {
    // With no item it is the project's own, which the Projects room reads.
    if (of === projectId && item !== null) picturesStore.setState({ versions: { ...picturesStore.getState().versions, [item]: version } })
  })
  void window.molda.pictures.list(projectId).then(
    // What was told while this was on its way is newer.
    (there) => {
      if (!gone) picturesStore.setState({ versions: { ...there, ...picturesStore.getState().versions } })
    },
    (e: unknown) => console.error(e)
  )
  return () => {
    gone = true
    off()
    picturesStore.setState({ versions: {} })
  }
}
