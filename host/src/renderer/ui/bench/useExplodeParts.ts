// The parts' Explode on an item's own page: its offsets set over 220 ms (at once with reduced motion), from where the
// parts are to where its way and amount put them. What turns it off (a cut, offsets of another's) is heard by
// `state/partsExplode.ts`, whose rules these are.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Ref, Vec3 } from '@molda/sdk'
import { sceneControls } from '../../scene/controls'
import type { Scene } from '../../scene/Scene'
import { EXPLODE_MS, nothingApart, offsetWords, type PartBox, partsExplode, type PartsExplode, partsOffsets } from '../../state/partsExplode'

const STILL: Vec3 = [0, 0, 0]

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The item's top parts as the scene has them, read again at each change of what it draws; null until the scene draws
 * the item, so that a page that opens with Explode on does not read "no parts" while its content is read, and while
 * there is no scene to read (Explode off).
 */
function useParts(scene: Scene | null, item: string): PartBox[] | null {
  const [parts, setParts] = useState<PartBox[] | null>(null)
  useEffect(() => {
    setParts(null)
    if (!scene) return
    let words = ''
    const read = (): void => {
      if (!scene.status().drawn.includes(item)) return
      const now = scene.partBoxes(item)
      const said = JSON.stringify(now)
      if (said === words) return
      words = said
      setParts(now)
    }
    read()
    return scene.onChange(read)
  }, [scene, item])
  return parts
}

export interface ExplodeParts {
  state: PartsExplode
  /** Why nothing moves apart; null where something does. */
  nothing: string | null
}

export function useExplodeParts(scene: Scene | null, projectId: string, item: string, enabled: boolean): ExplodeParts {
  const read = () => partsExplode.of(projectId, item)
  const state = useSyncExternalStore(partsExplode.subscribe, read, read)
  // Read only while it is on: put away, the parts go back to no offsets, which needs none of them.
  const parts = useParts(enabled && state.on ? scene : null, item)
  const target = useMemo(() => (state.on && parts ? partsOffsets(parts, state) : {}), [parts, state])

  /** A move cut short by the page going to another item, or away: it ends where it was going, at once. */
  const cut = useRef<{ projectId: string; item: string; target: Record<Ref, Vec3> } | null>(null)
  const endCut = (): void => {
    const was = cut.current
    cut.current = null
    if (was && partsExplode.owns(was.projectId, was.item)) partsExplode.move(was.projectId, was.item, was.target)
  }

  // The parts go to where they are to be, from where they are now: only while the offsets there are its own, and while
  // it is on once the parts are known.
  useEffect(() => {
    // The same item goes on from where the move was cut; another ends it.
    if (enabled && cut.current?.projectId === projectId && cut.current.item === item) cut.current = null
    else endCut()
    if (!enabled || (state.on && parts === null) || !partsExplode.owns(projectId, item)) return
    const from = sceneControls.get(projectId, item).offsets
    if (offsetWords(from) === offsetWords(target)) return
    if (reducedMotion()) return partsExplode.move(projectId, item, target)
    const refs = [...new Set([...Object.keys(from), ...Object.keys(target)])]
    let start: number | null = null
    let ended = false
    let frame = requestAnimationFrame(function step(time) {
      start ??= time
      const done = Math.min(1, (time - start) / EXPLODE_MS)
      // Eased out: quick at first, slow as it arrives.
      const k = 1 - (1 - done) ** 3
      const at: Record<Ref, Vec3> = {}
      for (const ref of refs) {
        const [a, b] = [from[ref] ?? STILL, target[ref] ?? STILL]
        const by = a.map((n, i) => n + (b[i]! - n) * k) as Vec3
        if (by.some((n) => n !== 0)) at[ref] = by
      }
      partsExplode.move(projectId, item, done >= 1 ? target : at)
      ended = done >= 1
      if (!ended) frame = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(frame)
      if (!ended) cut.current = { projectId, item, target }
    }
    // `parts` is in `target`; only whether it is known yet is wanted here.
  }, [enabled, projectId, item, target, state.on && parts === null])
  // Declared after the move's, so that its cleanup has run when this one ends what it cut.
  useEffect(() => endCut, [])

  return { state, nothing: enabled && parts ? nothingApart(parts, state.way) : null }
}
