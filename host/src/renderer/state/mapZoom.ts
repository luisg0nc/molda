// The zoom of each project's Map, as the window holds it, by the project's folder. Main keeps it in config.json,
// beside the known project's entry (`shared/mapZoom.ts`).
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

export const mapZoomStore = createStore<Readonly<Record<string, number>>>(() => ({}))

/** How long the person has to have stopped zooming before it is kept: a pinch is many changes. */
export const KEEP_AFTER_MS = 300

/** What waits to be kept, by folder. */
const waiting = new Map<string, ReturnType<typeof setTimeout>>()
/** The folders the person has zoomed in this run: what main answers to a question asked before is old. */
const chosen = new Set<string>()

export const mapZoomActions = {
  /** Holds the person's zoom, and has main keep it. */
  keep(dir: string, zoom: number): void {
    chosen.add(dir)
    mapZoomStore.setState({ [dir]: zoom })
    clearTimeout(waiting.get(dir))
    waiting.set(
      dir,
      setTimeout(() => {
        waiting.delete(dir)
        window.molda.layout.setMapZoom(dir, zoom).catch((e: unknown) => console.error(e))
      }, KEEP_AFTER_MS)
    )
  },
  /** As the window began: for tests. */
  reset(): void {
    for (const timer of waiting.values()) clearTimeout(timer)
    waiting.clear()
    chosen.clear()
    mapZoomStore.setState({}, true)
  }
}

/** Reads what main keeps of the project in this folder. */
export function connectMapZoom(dir: string): void {
  window.molda.layout.mapZoom(dir).then(
    (zoom) => {
      if (zoom !== null && !chosen.has(dir)) mapZoomStore.setState({ [dir]: zoom })
    },
    (e: unknown) => console.error(e)
  )
}

/** The zoom held for a project; undefined while there is none, which is 100 %. */
export const useMapZoom = (dir: string): number | undefined => useStore(mapZoomStore, (zooms) => zooms[dir])
