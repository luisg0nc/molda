// The camera of the Assembly and of each item's 3D view, as the person left it: kept in this window, for the run, until
// the project is closed or another is opened (`connectNav` forgets it). A view that comes back shows it as it was left.
// Compare's sides keep none.

import type { CameraState } from '../scene/cameraMoves'

/** By project, then by scene: `assembly`, or an item's id. */
const kept = new Map<string, Map<string, CameraState>>()

export const cameras = {
  /** The camera kept of a scene of a project; null for none. A copy. */
  of(projectId: string, scene: string): CameraState | null {
    const camera = kept.get(projectId)?.get(scene)
    return camera ? structuredClone(camera) : null
  },
  keep(projectId: string, scene: string, camera: CameraState): void {
    const ofProject = kept.get(projectId) ?? new Map<string, CameraState>()
    kept.set(projectId, ofProject)
    ofProject.set(scene, structuredClone(camera))
  },
  /** All of a project, as it is closed or another opens. */
  forget(projectId: string): void {
    kept.delete(projectId)
  },
  /** As the window began. */
  reset(): void {
    kept.clear()
  }
}
