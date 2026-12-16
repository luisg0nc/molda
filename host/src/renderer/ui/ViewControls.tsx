// The camera's controls, in the top right of a scene: the cube that turns with the view, Fit, the projection and the
// Display card. Their keys are heard while they are there.

import { useEffect, useRef } from 'react'
import type { Turned } from '../scene/facing'
import type { Projection, StandardView } from '../scene/Scene'
import { displayActions, displayCard, useDisplayCard } from '../state/display'
import { hint, type KeyId } from '../state/keys'
import { DisplayCard } from './DisplayCard'
import { ViewCube } from './ViewCube'
import { cameraOfKey, displayOfKey } from './viewKeys'

export interface ViewControlsProps {
  projection: Projection
  onView: (view: StandardView) => void
  onProjection: (projection: Projection) => void
  onFit: () => void
  /** What the cube turns with; with none it stands as the camera first looks. */
  scene?: Turned | null
  /** Said in the Display card, under Style. */
  note?: string
}

/** What the projection's one press says, and what it turns to. */
const PROJECTIONS: Record<Projection, { words: string; name: string; other: Projection }> = {
  perspective: { words: 'Perspective', name: 'Perspective: turn to orthographic', other: 'ortho' },
  ortho: { words: 'Ortho', name: 'Orthographic: turn to perspective', other: 'perspective' }
}

const titled = (name: string, key: KeyId): string => `${name} (${hint(key)})`

export function ViewControls(props: ViewControlsProps) {
  const { projection, onView, onProjection, onFit, scene, note } = props
  const shown = useDisplayCard()
  const display = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  /** The card goes, and the focus it had goes to its button. */
  const closeCard = (): void => {
    displayCard.close()
    display.current?.focus()
  }
  // The listener is added once, and asks for what was last given.
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      const look = displayOfKey(e)
      if (look !== null) {
        e.preventDefault()
        if (look === 'ground') displayActions.nextGround()
        else if (card.current?.contains(document.activeElement)) closeCard()
        else displayCard.toggle()
        return
      }
      const asked = cameraOfKey(e)
      if (asked === null) return
      e.preventDefault()
      const now = latest.current
      if (asked === 'fit') now.onFit()
      else if (asked === 'projection') now.onProjection(PROJECTIONS[now.projection].other)
      else now.onView(asked.view)
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [])
  const { words, name, other } = PROJECTIONS[projection]
  return (
    <>
      <div className="view-camera" role="group" aria-label="Camera">
        <ViewCube scene={scene} onView={onView} />
        <div className="view-pills">
          <div className="view-pill">
            <button type="button" aria-label="Fit" aria-keyshortcuts={hint('view.fit')} title={titled('Fit the selection in view, or all of it', 'view.fit')} onClick={onFit}>
              Fit <kbd aria-hidden="true">{hint('view.fit')}</kbd>
            </button>
          </div>
          <div className="view-pill">
            <button type="button" aria-keyshortcuts={hint('view.projection')} title={titled(name, 'view.projection')} onClick={() => onProjection(other)}>
              {words} <kbd aria-hidden="true">{hint('view.projection')}</kbd>
            </button>
          </div>
          <div className="view-pill">
            <button ref={display} type="button" aria-expanded={shown} aria-keyshortcuts={hint('view.display')} title={titled('Display', 'view.display')} onClick={displayCard.toggle}>
              Display <kbd aria-hidden="true">{hint('view.display')}</kbd>
            </button>
          </div>
        </div>
      </div>
      {shown && <DisplayCard ref={card} note={note} onClose={closeCard} />}
    </>
  )
}
