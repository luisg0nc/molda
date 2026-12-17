// The arrow on the model that drags the cut along its axis: on the cut, past the top of what is drawn, pointing the way
// the axis goes on screen. It is for the pointer alone; the ruler's needle is the way for the keys. It is placed each
// time the scene draws a frame, whatever moved (the camera, the cut, parts moved apart, the bench growing under it),
// with no render of React for each frame: React only says whether it is there.

import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Scene } from '../../scene/Scene'
import type { SectionBar } from '../../scene/section'
import { heldIn, section } from '../../state/section'
import { followDrag } from './drag'

export interface SectionArrowProps {
  scene: Scene
  projectId: string
  of: string
  bars: readonly SectionBar[]
}

type Arrow = NonNullable<ReturnType<Scene['sectionArrow']>>

/** How far one millimetre of the axis goes across the screen, in pixels. */
const perMmOf = ({ along }: Arrow): number => Math.hypot(along.x, along.y)
/** Seen end on, the axis does not move across the screen: there is nothing to drag along. */
const shownArrow = (arrow: ReturnType<Scene['sectionArrow']>): Arrow | null => (arrow && perMmOf(arrow) >= 0.05 ? arrow : null)

export function SectionArrow({ scene, projectId, of, bars }: SectionArrowProps) {
  const [there, setThere] = useState(() => shownArrow(scene.sectionArrow()) !== null)
  const knob = useRef<HTMLDivElement>(null)
  const grab = useRef<HTMLDivElement>(null)
  const now = useRef<Arrow | null>(null)

  useLayoutEffect(() => {
    const place = (): void => {
      const arrow = (now.current = shownArrow(scene.sectionArrow()))
      setThere(arrow !== null)
      if (!arrow || !knob.current || !grab.current) return
      knob.current.style.left = `${arrow.at.x}px`
      knob.current.style.top = `${arrow.at.y}px`
      grab.current.style.transform = `rotate(${Math.atan2(arrow.along.y, arrow.along.x)}rad)`
    }
    place()
    return scene.onRendered(place)
  }, [scene, there])

  if (!there) return null

  const drag = (e: PointerEvent<HTMLDivElement>): void => {
    const arrow = now.current
    if (e.button !== 0 || !arrow) return
    e.preventDefault()
    e.stopPropagation()
    const { along } = arrow
    const perMm = perMmOf(arrow)
    const state = section.of(projectId, of)
    const was = state.at[state.axis]
    const from = heldIn(was ?? Number.NaN, bars)
    const [x, y] = [e.clientX, e.clientY]
    const el = e.currentTarget
    el.setPointerCapture?.(e.pointerId)
    followDrag(el, window, {
      move: (mx, my) => {
        const mm = ((mx - x) * along.x + (my - y) * along.y) / (perMm * perMm)
        section.set(projectId, of, { at: { [state.axis]: Math.round(heldIn(from + mm, bars) * 10) / 10 } })
      },
      back: () => {
        el.releasePointerCapture?.(e.pointerId)
        section.set(projectId, of, { at: { [state.axis]: was ?? from } })
      }
    })
  }

  return (
    <div ref={knob} className="bench-knob" aria-hidden="true">
      <div ref={grab} className="bench-grab" onPointerDown={drag} title="Drag to move the cut">
        <svg viewBox="-22 -10 44 20" width="44" height="20">
          <path d="M-21 0-10-7.5V-2.5H10V-7.5L21 0 10 7.5V2.5H-10V7.5z" />
        </svg>
      </div>
    </div>
  )
}
