// What turns with a scene's camera is written to the page as the scene is drawn, so that React draws no frame of it.

import { useLayoutEffect, useRef } from 'react'
import type { Turned } from '../scene/facing'

/** Gives `write` the view matrix of a scene now and each time it is drawn; nothing while there is no scene. */
export function useTurned(scene: Turned | null | undefined, write: (view: number[]) => void): void {
  const latest = useRef(write)
  latest.current = write
  useLayoutEffect(() => {
    if (!scene) return
    const now = (): void => latest.current(scene.viewMatrix())
    now()
    return scene.onRendered(now)
  }, [scene])
}
