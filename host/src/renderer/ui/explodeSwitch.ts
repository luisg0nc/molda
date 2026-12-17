// The bar's Explode, whichever scene it is on: in the Assembly it moves the items (`state/assemblyExplode.ts`), on an
// item's page its parts (`state/partsExplode.ts`).

import { useSyncExternalStore } from 'react'
import { assemblyExplode } from '../state/assemblyExplode'
import { partsExplode } from '../state/partsExplode'

const isOn = (projectId: string, scene: string): boolean =>
  scene === 'assembly' ? assemblyExplode.of(projectId).on : partsExplode.of(projectId, scene).on

/** Turns it on where it is off, and off where it is on. */
export function toggleExplode(projectId: string, scene: string): void {
  const on = !isOn(projectId, scene)
  if (scene === 'assembly') assemblyExplode.set(projectId, { on })
  else partsExplode.set(projectId, scene, { on })
}

const subscribe = (fn: () => void): (() => void) => {
  const offs = [assemblyExplode.subscribe(fn), partsExplode.subscribe(fn)]
  return () => offs.forEach((off) => off())
}

export function useExplodeSwitch(projectId: string, scene: string): { on: boolean; toggle(): void } {
  const read = () => isOn(projectId, scene)
  const on = useSyncExternalStore(subscribe, read, read)
  return { on, toggle: () => toggleExplode(projectId, scene) }
}
