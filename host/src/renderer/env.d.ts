import type { Bridge, OpenResult } from '../shared/bridge'
import type { AddResult, AddSource } from '../shared/toolkits'
import type { ComparedScene, PicturedScene, SceneReport, StagedReport } from './state/testHooks'
import type { Floor } from './scene/floor'
import type { CameraState, Pick } from './scene/Scene'
import type { AppState } from './state/store'

declare global {
  interface Window {
    /** Exposed by the preload script (`APP.bridge`); see src/shared/bridge.ts. */
    molda: Bridge
    /** Only when main runs under test (`APP.testHook`): what the e2e specs read and ask (`state/testHooks.ts`). */
    __moldaTest?: {
      /** What a fixture's or the example's UI module leaves here for a spec to read, each under a name of its own. */
      probes: Record<string, unknown>
      state(): AppState
      /** Opens a folder as the person would, with no dialog; undefined while another change is under way. */
      open(dir: string): Promise<OpenResult | undefined>
      /** Shows the Toolkits room and asks to add the toolkit of this source: it answers once the question is answered. */
      addToolkit(source: AddSource): Promise<AddResult | null | undefined>
      /** The scene on show, in the Assembly or an item's 3D view; null for none. `problem` is why it draws nothing. */
      scene(): SceneReport | null
      /** The scenes of Compare's two sides, as they draw now: each is drawn when asked, for `painted`. */
      compared(): ComparedScene[]
      /** What the last picture of a 3D view drew; null while none was taken. */
      pictured(): PicturedScene | null
      /** Each staged view of a toolkit's that is alive (`UiHost.scene.stage`), as it draws now. */
      staged(): StagedReport[]
      /** Draws the scene on show, and answers how many pixels of it something is on. */
      painted(): number
      /** The scene on show drawn now, over its view's background, as a PNG's data address; null for none. */
      drawn(): string | null
      /** The floor grid of the scene on show; null for none. */
      floor(): Floor | null
      /** The opacity of each line a content brings of its own, as drawn, by item. */
      ownLines(): Record<string, number[]> | null
      /** Where the middle of a ref is in the scene on show, in the pixels of its canvas from the top left. */
      point(ref: string): { x: number; y: number } | null
      /** A click at that point of the scene on show: what is there, which it selects. */
      pick(x: number, y: number): Pick | null
      /** The camera of the scene on show; null for none. */
      camera(): CameraState | null
      /** Puts the camera of the scene on show here. */
      look(camera: CameraState): void
      /** Where a point of the project is in the scene on show, in the pixels of its canvas; null for none, or behind it. */
      project(point: [number, number, number]): { x: number; y: number } | null
      /** Sets an item's clip in the open project, as a toolkit's `scene.controls.set` does; null clears it. */
      clip(item: string, clip: { at: [number, number, number]; normal: [number, number, number] } | null): void
      /** Sets an item's offsets in the open project, as a toolkit's `scene.controls.set` does. */
      offsets(item: string, offsets: Record<string, [number, number, number]>): void
      /** An item's scene controls in the open project. */
      controlsOf(item: string): import('@molda/sdk').SceneControls | null
    }
  }
}
