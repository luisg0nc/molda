// The bench along the foot of a scene of the app's (the Assembly, or an item's own 3D view): a lane for each of the view's
// tools that is on, Explode, Measure and Section from the top down. What it covers is the scene's foot, which the scene
// moves what it draws up by half of, so that nothing is under it once framed. It is never on a side of Compare.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { sceneControls } from '../../scene/controls'
import type { Scene } from '../../scene/Scene'
import type { SectionBar } from '../../scene/section'
import { cutOf, section } from '../../state/section'
import { SectionArrow } from './SectionArrow'
import { SectionLane } from './SectionLane'

/** The gap between the bench and the foot of the view. */
const UNDER_BENCH = 16

export interface BenchProps {
  scene: Scene | null
  projectId: string
  /** `assembly`, or the item's id. */
  of: string
  /** The ids of the items the scene draws. */
  items: readonly string[]
  /** What is drawn is an alternate. */
  alternate: boolean
  /** The height it covers, the gap under it counted: 0 with no lane. */
  onFoot(pixels: number): void
}

export function Bench({ scene, projectId, of, items, alternate, onFoot }: BenchProps) {
  const read = () => section.of(projectId, of)
  const state = useSyncExternalStore(section.subscribe, read, read)
  const by = of === 'assembly' ? 'item' : 'part'
  const [bars, setBars] = useState<readonly SectionBar[]>([])
  const ids = items.join('\n')

  // What the scene draws: what a clip of one of those turns the Section off for, and whose clips its on empties.
  useEffect(() => section.draws(projectId, of, ids === '' ? [] : ids.split('\n')), [projectId, of, ids])

  // Where its camera looks and its bars, for a first cut.
  useEffect(() => {
    if (!scene) return
    return section.provide(projectId, of, {
      look: () => {
        const { position, target } = scene.camera()
        return [target[0] - position[0], target[1] - position[1], target[2] - position[2]]
      },
      barsOf: (axis) => scene.sectionBars(axis, by)
    })
  }, [scene, projectId, of, by])

  // The cut the scene draws, and the bars along its axis, again whenever what is drawn or where it stands changes.
  useEffect(() => {
    if (!scene) return
    const dress = (): void => {
      const now = section.of(projectId, of)
      const along = now.on ? scene.sectionBars(now.axis, by) : []
      setBars((was) => (JSON.stringify(was) === JSON.stringify(along) ? was : along))
      scene.setSection(cutOf(now, along))
    }
    dress()
    const offs = [section.subscribe(dress), scene.onChange(dress), sceneControls.subscribe(dress)]
    return () => {
      for (const off of offs) off()
      scene.setSection(null)
    }
  }, [scene, projectId, of, by])

  const bench = useRef<HTMLElement>(null)
  const lanes = state.on ? 1 : 0
  useLayoutEffect(() => {
    const el = bench.current
    const tell = (pixels: number): void => {
      scene?.setFoot(pixels)
      onFoot(pixels)
    }
    if (!el) return tell(0)
    const sized = (): void => tell(el.offsetHeight + UNDER_BENCH)
    const watched = new ResizeObserver(sized)
    watched.observe(el)
    sized()
    return () => {
      watched.disconnect()
      tell(0)
    }
  }, [scene, lanes])

  if (lanes === 0) return null
  return (
    <>
      {scene && <SectionArrow scene={scene} projectId={projectId} of={of} bars={bars} />}
      <section ref={bench} className="bench" aria-label="Bench">
        <SectionLane projectId={projectId} scene={of} state={state} bars={bars} alternate={alternate} />
      </section>
    </>
  )
}
