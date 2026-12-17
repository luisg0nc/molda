// Measure's lane of the bench: a tag for each size, what to press next while Measure is in hand (with the wall behind a
// first face), and for the chosen size its radius or diameter, "From its axis", Remove and "Keep as a requirement".

import { useEffect, useState } from 'react'
import { applyFrame } from '@molda/sdk'
import { placed, wall as wallOf } from '../../../shared/sizes'
import type { FaceHit } from '../../scene/measure'
import type { Scene } from '../../scene/Scene'
import {
  cannotKeep, endOf, fromAxis, keptWords, MEASURE_WORDS, measuredOf, type SizeEnd, sizedOf, sizes, type SizesState, takeWall, textOf, turnRound, type ViewSize,
  whereOf
} from '../../state/sizes'
import { reason } from '../reason'
import { typedPlace } from './ruler'

export const PRESS_FIRST = 'Press a face, or a round one for its diameter'
export const PRESS_SECOND = 'Now a second face, on any item'
export const NOTHING_CHECKS = 'Nothing checks this one'

/** What a check answered of a size: its name, or null for none, with the size it was asked about (`JSON` of it). */
export interface CheckedAnswer {
  asked: string
  name: string | null
}

/**
 * What the lane says of what checks the chosen size: only an answer about this very size, as it is now. Nothing while
 * it is asked, so that the answer about another size, or about this one before its toolkit made it exact, is never said.
 */
export function checkedNote(answer: CheckedAnswer | null, asked: string | null): string | null {
  if (asked === null || answer === null || answer.asked !== asked) return null
  return answer.name === null ? NOTHING_CHECKS : `Checked by ${answer.name}`
}

export interface MeasureLaneProps {
  scene: Scene | null
  projectId: string
  /** `assembly`, or the item's id. */
  of: string
  state: SizesState
  /** Measure is in hand. */
  held: boolean
}

/** The wall behind the first face, where the face behind it is parallel. */
function useWall(scene: Scene | null, first: SizeEnd | null): { far: FaceHit; words: string } | null {
  const [found, setFound] = useState<{ far: FaceHit; words: string } | null>(null)
  useEffect(() => {
    if (!scene || !first || first.surface.type !== 'plane') return setFound(null)
    const far = scene.wallBehind(first)
    const end = far && endOf(far)
    const frame = scene.frameOf(first.item)
    if (!end || !frame) return setFound(null)
    const face = (one: SizeEnd) => ({ surface: placed(one.surface, frame), point: applyFrame(frame, one.point), exact: one.exact })
    const sized = wallOf(face(first), face(end))
    setFound(sized && far ? { far, words: textOf(sized) } : null)
  }, [scene, first])
  return found
}

export function MeasureLane({ scene, projectId, of, state, held }: MeasureLaneProps) {
  const frameOf = (item: string) => scene?.frameOf(item) ?? null
  const wall = useWall(scene, state.first)
  const open = state.sizes.find((size) => size.id === state.open) ?? null
  return (
    <div className="bench-lane bench-measure" role="group" aria-label="Measure">
      <h4>Measure</h4>
      <div className="bench-tape">
        <ul className="bench-sizes" aria-label="Sizes">
          {state.sizes.map((size) => {
            const sized = sizedOf(size, frameOf)
            const words = sized ? textOf(sized) : '…'
            return (
              <li key={size.id} className="bench-size" data-size={size.id} data-open={size.id === state.open || undefined}>
                <button
                  type="button"
                  className="bench-size-name"
                  aria-pressed={size.id === state.open}
                  aria-label={`${MEASURE_WORDS[size.measure]} ${words}, ${whereOf(size)}`}
                  onClick={() => sizes.change(projectId, of, (now) => ({ ...now, open: now.open === size.id ? null : size.id }))}
                >
                  <b className="num">{words}</b> <span>{whereOf(size)}</span>
                </button>
                <button type="button" className="bench-x" aria-label={`Remove ${MEASURE_WORDS[size.measure].toLowerCase()} ${words}`} onClick={() => sizes.remove(projectId, of, size.id)}>
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </li>
            )
          })}
        </ul>
        {held && <p className="bench-hint">{state.first ? PRESS_SECOND : PRESS_FIRST}</p>}
        {held && state.first && wall && (
          <button type="button" className="bench-b bench-line" onClick={() => sizes.change(projectId, of, (now) => takeWall(now, wall.far, sizes.nextId()))}>
            Wall here: {wall.words}
          </button>
        )}
        {state.note && (
          <p className="bench-note" role="status">
            {state.note}
          </p>
        )}
      </div>
      {open && <OpenSize key={open.id} scene={scene} projectId={projectId} of={of} size={open} />}
    </div>
  )
}

/** The chosen size: what it can be turned to, and how it is kept. */
function OpenSize({ scene, projectId, of, size }: { scene: Scene | null; projectId: string; of: string; size: ViewSize }) {
  const sized = sizedOf(size, (item) => scene?.frameOf(item) ?? null)
  const why = cannotKeep(size)
  const kept = sized && measuredOf(size, sized)
  const round = size.measure === 'diameter' || size.measure === 'radius'
  const [form, setForm] = useState(false)
  const [target, setTarget] = useState('')
  const [tolerance, setTolerance] = useState('')
  /** What checks it, as last answered, with the size it was asked about. */
  const [checked, setChecked] = useState<CheckedAnswer | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const sizeKey = kept ? JSON.stringify(kept.size) : null
  const note = checkedNote(checked, sizeKey)

  useEffect(() => {
    setForm(false)
    setSaid(null)
    if (!kept || sizeKey === null) return
    let live = true
    void window.molda.sizes.checkedBy(projectId, kept.size).then(
      (name) => live && setChecked({ asked: sizeKey, name }),
      () => live && setChecked({ asked: sizeKey, name: null })
    )
    return () => {
      live = false
    }
  }, [projectId, size.id, sizeKey])

  const keep = async (): Promise<void> => {
    if (!kept || !sized) return
    const at = typedPlace(target)
    const within = tolerance.trim() === '' ? undefined : typedPlace(tolerance)
    if (at === null || within === null || (within !== undefined && within < 0)) return setSaid('Give a target, and a tolerance of 0 or more.')
    try {
      const answer = await window.molda.sizes.keep(projectId, kept.size, kept.of, { target: at, ...(within === undefined ? {} : { tolerance: within }) }, keptWords(size, sized))
      if ('problem' in answer) return setSaid(answer.problem)
      setForm(false)
      setSaid(`In the brief: ${answer.id}`)
    } catch (e) {
      setSaid(reason(e))
    }
  }

  return (
    <div className="bench-open" role="group" aria-label={`${MEASURE_WORDS[size.measure]}, ${whereOf(size)}`}>
      {round && (
        <div className="bench-row">
          <button type="button" className="bench-b bench-line" onClick={() => sizes.change(projectId, of, (now) => turnRound(now, size.id))}>
            {size.measure === 'diameter' ? 'Radius' : 'Diameter'}
          </button>
          <button type="button" className="bench-b bench-quiet" onClick={() => sizes.change(projectId, of, (now) => fromAxis(now, size.id))}>
            From its axis
          </button>
        </div>
      )}
      {why !== null ? (
        <p className="bench-note">{why}</p>
      ) : form ? (
        <form
          className="bench-req"
          onSubmit={(e) => {
            e.preventDefault()
            void keep()
          }}
        >
          <label>
            <span>Target</span>
            <input className="num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.currentTarget.value)} />
          </label>
          <label>
            <span>Tolerance</span>
            <input className="num" inputMode="decimal" placeholder="±" value={tolerance} onChange={(e) => setTolerance(e.currentTarget.value)} />
          </label>
          <button type="submit" className="bench-b bench-ink">
            Add to the brief
          </button>
          <button type="button" className="bench-b bench-quiet" onClick={() => setForm(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="bench-b bench-line"
          onClick={() => {
            setTarget(sized ? sized.value.toFixed(size.measure === 'angle' ? 1 : 2) : '')
            setTolerance('')
            setSaid(null)
            setForm(true)
          }}
        >
          Keep as a requirement
        </button>
      )}
      {why === null && note && <p className="bench-note">{note}</p>}
      {said && (
        <p className="bench-note" role="status">
          {said}
        </p>
      )}
    </div>
  )
}
