// The arrow on the model that drags the cut along its axis: on the cut, past the top of what is drawn, pointing the way
// the axis goes on screen. It is for the pointer alone; the ruler's needle is the way for the keys.

import { type PointerEvent, useEffect, useState } from 'react'
import type { Scene } from '../../scene/Scene'
import type { SectionBar } from '../../scene/section'
import { heldIn, section } from '../../state/section'

export interface SectionArrowProps {
  scene: Scene
  projectId: string
  of: string
  bars: readonly SectionBar[]
}

type Arrow = ReturnType<Scene['sectionArrow']>

export function SectionArrow({ scene, projectId, of, bars }: SectionArrowProps) {
  const [arrow, setArrow] = useState<Arrow>(null)
  useEffect(() => {
    let frame = 0
    // Once a frame at most, after the scene has its cut: a camera's move tells many times a frame.
    const look = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setArrow(scene.sectionArrow())
      })
    }
    look()
    const offs = [scene.onCamera(look), scene.onChange(look), section.subscribe(look)]
    window.addEventListener('resize', look)
    return () => {
      cancelAnimationFrame(frame)
      for (const off of offs) off()
      window.removeEventListener('resize', look)
    }
  }, [scene])

  if (!arrow) return null
  const { at, along } = arrow
  const perMm = Math.hypot(along.x, along.y)
  // Seen end on, the axis does not move across the screen: there is nothing to drag along.
  if (perMm < 0.05) return null

  const drag = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const state = section.of(projectId, of)
    const from = heldIn(state.at[state.axis] ?? Number.NaN, bars)
    const [x, y] = [e.clientX, e.clientY]
    const el = e.currentTarget
    el.setPointerCapture?.(e.pointerId)
    const move = (m: globalThis.PointerEvent): void => {
      const mm = ((m.clientX - x) * along.x + (m.clientY - y) * along.y) / (perMm * perMm)
      section.set(projectId, of, { at: { [state.axis]: Math.round(heldIn(from + mm, bars) * 10) / 10 } })
    }
    const up = (): void => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  return (
    <div className="bench-knob" style={{ left: at.x, top: at.y }} aria-hidden="true">
      <div className="bench-grab" style={{ transform: `rotate(${Math.atan2(along.y, along.x)}rad)` }} onPointerDown={drag} title="Drag to move the cut">
        <svg viewBox="-22 -10 44 20" width="44" height="20">
          <path d="M-21 0-10-7.5V-2.5H10V-7.5L21 0 10 7.5V2.5H-10V7.5z" />
        </svg>
      </div>
    </div>
  )
}
