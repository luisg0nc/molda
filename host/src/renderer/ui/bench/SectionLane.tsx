// The Section's lane of the bench: at its side the axis, the place typed, Flip and Off, and beside them the ruler.

import { useState } from 'react'
import type { Ref } from '@molda/sdk'
import type { Axis, SectionBar } from '../../scene/section'
import { heldIn, section, type SectionState } from '../../state/section'
import { Ruler } from './Ruler'
import { placeWords, typedPlace } from './rulerScale'

export interface SectionLaneProps {
  projectId: string
  scene: string
  state: SectionState
  /** Along the state's axis. */
  bars: readonly SectionBar[]
  /** What is drawn is an alternate: one bar, which is no press, since nothing of it can be left whole. */
  alternate: boolean
}

const AXES: readonly Axis[] = ['x', 'y', 'z']

export function SectionLane({ projectId, scene, state, bars, alternate }: SectionLaneProps) {
  const at = heldIn(state.at[state.axis] ?? Number.NaN, bars)
  const set = (change: Partial<SectionState>): void => section.set(projectId, scene, change)
  const place = (to: number): void => set({ at: { [state.axis]: Math.round(to * 10) / 10 } })
  /** What is typed in the field while it has the focus; null while it shows the place. */
  const [typing, setTyping] = useState<string | null>(null)
  const typed = (): void => {
    const to = typing === null ? null : typedPlace(typing)
    if (to !== null) place(heldIn(to, bars))
    setTyping(null)
  }
  return (
    <div className="bench-lane bench-section" role="group" aria-label="Section">
      <div className="bench-side">
        <h4>Section</h4>
        <div className="bench-seg" role="group" aria-label="Axis">
          {AXES.map((axis) => (
            <button key={axis} type="button" aria-pressed={state.axis === axis} aria-label={`Across ${axis.toUpperCase()}`} onClick={() => set({ axis })}>
              {axis.toUpperCase()}
            </button>
          ))}
        </div>
        <input
          className="bench-at num"
          aria-label={`Cut at, in mm along ${state.axis.toUpperCase()}`}
          inputMode="decimal"
          value={typing ?? placeWords(at)}
          onFocus={(e) => {
            setTyping(placeWords(at))
            e.currentTarget.select()
          }}
          onChange={(e) => setTyping(e.currentTarget.value)}
          onBlur={typed}
          onKeyDown={(e) => {
            if (e.key === 'Enter') typed()
            else if (e.key === 'Escape') {
              setTyping(null)
              e.currentTarget.blur()
            } else return
            e.preventDefault()
            e.stopPropagation()
          }}
        />
        <div className="bench-row">
          <button type="button" className="bench-b bench-line" aria-pressed={state.flip} onClick={() => set({ flip: !state.flip })}>
            Flip
          </button>
          <button type="button" className="bench-b bench-quiet" onClick={() => set({ on: false })}>
            Off
          </button>
        </div>
      </div>
      {bars.length > 0 ? (
        <Ruler
          axis={state.axis}
          bars={bars}
          at={at}
          whole={state.whole}
          toggles={!alternate}
          onAt={place}
          onWhole={(ref: Ref) => section.toggleWhole(projectId, scene, ref)}
        />
      ) : (
        <p className="bench-note">Nothing drawn to cut.</p>
      )}
    </div>
  )
}
