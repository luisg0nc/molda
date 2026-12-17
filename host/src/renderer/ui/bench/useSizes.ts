// Measure in a scene of the app's: a press of the view while Measure is in hand, what keeps the sizes with what the
// scene draws (`state/sizesFollow.ts`), and the faces of the chosen size lit. The rules are `state/sizes.ts`'s.

import { useEffect, useSyncExternalStore } from 'react'
import type { Scene } from '../../scene/Scene'
import { markActions } from '../../state/marks'
import { sceneTools } from '../../state/sceneTools'
import { pressFace, sizes, type SizesState } from '../../state/sizes'
import { followSizes } from '../../state/sizesFollow'

export function useSizes(scene: Scene | null, projectId: string, of: string): SizesState {
  const read = () => sizes.of(projectId, of)
  const state = useSyncExternalStore(sizes.subscribe, read, read)

  useEffect(() => {
    if (!scene) return
    const followed = followSizes({
      read: () => sizes.of(projectId, of),
      put: (state) => sizes.put(projectId, of, state),
      change: (change) => sizes.change(projectId, of, change),
      status: () => scene.status(),
      buildDrawn: (item) => scene.buildDrawn(item),
      faceOfRef: (item, ref, near) => scene.faceOfRef(item, ref, near),
      surface: (ref, build) => window.molda.sizes.surface(projectId, ref, build),
      carry: (item, from, refs) => window.molda.sizes.carry(projectId, item, from, refs)
    })
    const offClick = scene.onClick((_picked, at) => {
      if (markActions.tool() !== 'measure' || sceneTools.held() !== null) return
      sizes.change(projectId, of, (now) => pressFace(now, scene.faceAt(at.x, at.y), sizes.nextId()))
    })
    followed.follow()
    followed.ask()
    followed.tool(markActions.tool())
    const offs = [offClick, scene.onChange(followed.follow), sizes.subscribe(followed.ask), markActions.onTool(followed.tool)]
    return () => {
      for (const off of offs) off()
      followed.stop()
    }
  }, [scene, projectId, of])

  // The chosen size's faces, and a first face that waits, are lit.
  useEffect(() => {
    if (!scene) return
    const open = state.sizes.find((size) => size.id === state.open)
    const lit = [...(open ? [open.a, ...(open.b ? [open.b] : [])] : []), ...(state.first ? [state.first] : [])]
    scene.setLitFaces(lit)
    return () => scene.setLitFaces([])
  }, [scene, state])

  return state
}
