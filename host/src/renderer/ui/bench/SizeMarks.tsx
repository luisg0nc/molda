// The sizes drawn over the model: a line in ink from end to end with its value on a tag at its middle. Each end is drawn
// where its part is drawn, so the line follows parts moved apart while the value is of the parts as they stand. Only
// the tags take the pointer, and not while Measure is in hand: a press chooses the size in the lane.
//
// What is drawn (which sizes, their words) is React's, again at each change of the sizes or of what the scene draws.
// Where each one is drawn follows the scene each time it draws a frame, whatever moved (the camera, parts moved apart,
// the bench growing under it): the elements are placed then, with no render of React for each frame.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Vec3 } from '@molda/sdk'
import type { Scene } from '../../scene/Scene'
import { measureWords, sizedOf, sizes, type SizeEnd, type SizesState, textOf } from '../../state/sizes'

interface Shown {
  id: number
  words: string
  label: string
  /** The ends of its line, each with the face it is drawn by. */
  ends: [{ end: SizeEnd; point: Vec3 }, { end: SizeEnd; point: Vec3 }]
}

/** Where a size's line goes in the view, by where its ends' parts are drawn; null where either is out of sight. */
export function placeOf(scene: Pick<Scene, 'drawnAt'>, { ends }: Pick<Shown, 'ends'>): { from: { x: number; y: number }; to: { x: number; y: number } } | null {
  const from = scene.drawnAt(ends[0].end.item, ends[0].end.mesh, ends[0].point)
  const to = scene.drawnAt(ends[1].end.item, ends[1].end.mesh, ends[1].point)
  return from && to ? { from, to } : null
}

/** The sizes that can be drawn, with their words, as the items stand now. */
function shownOf(state: SizesState, scene: Scene): Shown[] {
  const frameOf = (item: string) => scene.frameOf(item)
  return state.sizes.flatMap((size) => {
    const sized = sizedOf(size, frameOf)
    if (!sized) return []
    const last = size.b && (size.measure === 'between' || size.measure === 'wall') ? size.b : size.a
    const words = textOf(sized)
    return [{ id: size.id, words, label: `${measureWords(size, sized)} ${words}`, ends: [{ end: size.a, point: sized.points[0] }, { end: last, point: sized.points[1] }] }]
  })
}

const wordsOf = (shown: readonly Shown[]): string => shown.map(({ id, words }) => `${id} ${words}`).join('\n')

/**
 * `measuring`: Measure is in hand, and a press goes to the face under a tag, since a line that runs away from the camera
 * has its tag over the faces it joins. The lane chooses a size then.
 */
export function SizeMarks({ scene, projectId, of, state, measuring }: { scene: Scene; projectId: string; of: string; state: SizesState; measuring: boolean }) {
  const shown = shownOf(state, scene)
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef({ shown, state })
  latest.current = { shown, state }
  // What the scene draws changed (an item placed elsewhere, a new build): drawn again only where a size's words did, so
  // that a move of Explode, which tells of a change each frame, renders nothing.
  const [changes, redo] = useState(0)
  useEffect(
    () =>
      scene.onChange(() => {
        if (wordsOf(shownOf(latest.current.state, scene)) !== wordsOf(latest.current.shown)) redo((n) => n + 1)
      }),
    [scene]
  )

  // Placed now, and again each time the scene draws a frame.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const lay = (): void => {
      for (const one of latest.current.shown) {
        const place = placeOf(scene, one)
        const group = el.querySelector<SVGGElement>(`g[data-size="${one.id}"]`)
        const tag = el.querySelector<HTMLElement>(`.size-tag[data-size="${one.id}"]`)
        if (!group || !tag) continue
        group.style.display = tag.style.display = place ? '' : 'none'
        if (!place) continue
        const { from, to } = place
        for (const line of group.querySelectorAll('line')) {
          line.setAttribute('x1', String(from.x))
          line.setAttribute('y1', String(from.y))
          line.setAttribute('x2', String(to.x))
          line.setAttribute('y2', String(to.y))
        }
        const [a, b] = group.querySelectorAll('circle')
        a?.setAttribute('cx', String(from.x))
        a?.setAttribute('cy', String(from.y))
        b?.setAttribute('cx', String(to.x))
        b?.setAttribute('cy', String(to.y))
        tag.style.left = `${(from.x + to.x) / 2}px`
        tag.style.top = `${(from.y + to.y) / 2}px`
      }
    }
    lay()
    return scene.onRendered(lay)
    // `changes` and the sizes are what can add or take away an element to place.
  }, [scene, changes, state, shown.length])

  if (shown.length === 0) return null
  return (
    <div ref={box} className="size-marks" data-measuring={measuring || undefined}>
      <svg className="size-lines" aria-hidden="true">
        {shown.map(({ id }) => (
          <g key={id} data-size={id} data-open={id === state.open || undefined}>
            <line className="size-halo" />
            <line />
            <circle r={3.5} />
            <circle r={3.5} />
          </g>
        ))}
      </svg>
      {shown.map(({ id, words, label }) => (
        <button
          key={id}
          type="button"
          className="size-tag num"
          tabIndex={measuring ? -1 : undefined}
          data-size={id}
          aria-pressed={id === state.open}
          aria-label={label}
          onClick={() => sizes.change(projectId, of, (now) => ({ ...now, open: now.open === id ? null : id }))}
        >
          {words}
        </button>
      ))}
    </div>
  )
}
