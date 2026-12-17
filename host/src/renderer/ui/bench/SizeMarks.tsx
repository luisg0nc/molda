// The sizes drawn over the model: a line in ink from end to end with its value on a tag at its middle. Each end is drawn
// where its part is drawn, so the line follows parts moved apart while the value is of the parts as they stand. Only
// the tags take the pointer, and not while Measure is in hand: a press chooses the size in the lane.

import { useEffect, useState } from 'react'
import type { Scene } from '../../scene/Scene'
import { MEASURE_WORDS, sizedOf, sizes, type SizesState, textOf } from '../../state/sizes'

interface Drawn {
  id: number
  from: { x: number; y: number }
  to: { x: number; y: number }
  words: string
  label: string
}

/**
 * `measuring`: Measure is in hand, and a press goes to the face under a tag, since a line that runs away from the camera
 * has its tag over the faces it joins. The lane chooses a size then.
 */
export function SizeMarks({ scene, projectId, of, state, measuring }: { scene: Scene; projectId: string; of: string; state: SizesState; measuring: boolean }) {
  const [drawn, setDrawn] = useState<Drawn[]>([])
  useEffect(() => {
    let frame = 0
    const lay = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const frameOf = (item: string) => scene.frameOf(item)
        setDrawn(
          state.sizes.flatMap((size) => {
            const sized = sizedOf(size, frameOf)
            if (!sized) return []
            const last = size.b && size.measure !== 'diameter' && size.measure !== 'radius' ? size.b : size.a
            const from = scene.drawnAt(size.a.item, size.a.mesh, sized.points[0])
            const to = scene.drawnAt(last.item, last.mesh, sized.points[1])
            if (!from || !to) return []
            const words = textOf(sized)
            return [{ id: size.id, from, to, words, label: `${MEASURE_WORDS[size.measure]} ${words}` }]
          })
        )
      })
    }
    lay()
    const offs = [scene.onCamera(lay), scene.onChange(lay)]
    window.addEventListener('resize', lay)
    return () => {
      cancelAnimationFrame(frame)
      for (const off of offs) off()
      window.removeEventListener('resize', lay)
    }
  }, [scene, state])

  if (drawn.length === 0) return null
  return (
    <div className="size-marks" data-measuring={measuring || undefined}>
      <svg className="size-lines" aria-hidden="true">
        {drawn.map(({ id, from, to }) => (
          <g key={id} data-open={id === state.open || undefined}>
            <line className="size-halo" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            <circle cx={from.x} cy={from.y} r={3.5} />
            <circle cx={to.x} cy={to.y} r={3.5} />
          </g>
        ))}
      </svg>
      {drawn.map(({ id, from, to, words, label }) => (
        <button
          key={id}
          type="button"
          className="size-tag num"
          tabIndex={measuring ? -1 : undefined}
          data-size={id}
          aria-pressed={id === state.open}
          aria-label={label}
          style={{ left: (from.x + to.x) / 2, top: (from.y + to.y) / 2 }}
          onClick={() => sizes.change(projectId, of, (now) => ({ ...now, open: now.open === id ? null : id }))}
        >
          {words}
        </button>
      ))}
    </div>
  )
}
