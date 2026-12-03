// The camera's controls, in the top right of a scene: a cube whose faces and corner are the standard views, with the
// three views behind it, the projection and Fit. Their keys are heard while they are there.

import { type CSSProperties, useEffect, useRef } from 'react'
import { hint, type KeyId } from '../../shared/keys'
import type { Projection, StandardView } from '../scene/Scene'
import { useMenu } from './useMenu'
import { cameraOfKey } from './viewKeys'

export interface ViewControlsProps {
  projection: Projection
  onView: (view: StandardView) => void
  onProjection: (projection: Projection) => void
  onFit: () => void
}

/** The three faces seen from the corner: where each is in the cube's picture (100 by 100), and where its name goes. */
const FACES = [
  { view: 'top', name: 'Top', key: 'view.top', points: [[50, 8], [90, 30], [50, 52], [10, 30]], at: [50, 29] },
  { view: 'front', name: 'Front', key: 'view.front', points: [[10, 30], [50, 52], [50, 94], [10, 72]], at: [30, 63] },
  { view: 'right', name: 'Right', key: 'view.right', points: [[90, 30], [50, 52], [50, 94], [90, 72]], at: [70, 63] }
] as const

const MORE: ReadonlyArray<{ view: StandardView; name: string }> = [
  { view: 'back', name: 'Back' },
  { view: 'left', name: 'Left' },
  { view: 'bottom', name: 'Bottom' }
]

const titled = (name: string, key: KeyId): string => `${name} (${hint(key)})`

/** Where a face's button stands over the picture: the box round the face, cut to it, so that a press lands on the face. */
function over(points: ReadonlyArray<readonly [number, number]>): CSSProperties {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top]
  const clip = points.map(([x, y]) => `${((x - left) / width) * 100}% ${((y - top) / height) * 100}%`)
  return { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, clipPath: `polygon(${clip.join(', ')})` }
}

/** The cube: each face and the corner is a button, drawn by the picture under it. */
function ViewCube({ onView }: { onView: (view: StandardView) => void }) {
  return (
    <div className="view-cube">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {FACES.map(({ view, name, key, points, at }) => (
          <g key={view} data-face={view}>
            <polygon points={points.join(' ')} />
            <text x={at[0]} y={at[1]}>
              {name}
            </text>
            <text className="view-cube-key" x={at[0]} y={at[1] + 11}>
              {hint(key)}
            </text>
          </g>
        ))}
        <circle cx="50" cy="52" r="6" />
      </svg>
      {FACES.map(({ view, name, key, points }) => (
        <button
          key={view}
          type="button"
          className="view-cube-face"
          data-face={view}
          style={over(points)}
          aria-label={`${name} view`}
          aria-keyshortcuts={hint(key)}
          title={titled(`${name} view`, key)}
          onClick={() => onView(view)}
        />
      ))}
      <button type="button" className="view-cube-corner" aria-label="Iso view" aria-keyshortcuts={hint('view.iso')} title={titled('Iso view', 'view.iso')} onClick={() => onView('iso')} />
    </div>
  )
}

/** The views whose faces are not seen on the cube, behind a press. */
function MoreViews({ onView }: { onView: (view: StandardView) => void }) {
  const { shown, setShown, button, menu, close, onKeyDown } = useMenu()
  return (
    <div className="view-more">
      <button
        ref={button}
        type="button"
        className="view-more-button"
        aria-label="More views"
        title="Back, Left and Bottom"
        aria-haspopup="menu"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
      >
        <span aria-hidden="true">···</span>
      </button>
      {shown && (
        <div ref={menu} className="view-menu" role="menu" aria-label="More views" onKeyDown={onKeyDown}>
          {MORE.map(({ view, name }) => (
            <button
              key={view}
              type="button"
              role="menuitem"
              onClick={() => {
                close()
                onView(view)
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ViewControls(props: ViewControlsProps) {
  const { projection, onView, onProjection, onFit } = props
  // The listener is added once, and asks for what was last given.
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      const asked = cameraOfKey(e)
      if (asked === null) return
      e.preventDefault()
      const now = latest.current
      if (asked === 'fit') now.onFit()
      else if (asked === 'projection') now.onProjection(now.projection === 'ortho' ? 'perspective' : 'ortho')
      else now.onView(asked.view)
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [])
  return (
    <div className="view-camera" role="group" aria-label="Camera">
      <ViewCube onView={onView} />
      <MoreViews onView={onView} />
      <div className="view-pill" role="group" aria-label="Projection">
        <button type="button" aria-pressed={projection === 'perspective'} title={titled('Perspective', 'view.projection')} onClick={() => onProjection('perspective')}>
          Perspective
        </button>
        <button type="button" aria-pressed={projection === 'ortho'} aria-keyshortcuts={hint('view.projection')} title={titled('Orthographic', 'view.projection')} onClick={() => onProjection('ortho')}>
          Ortho <kbd aria-hidden="true">{hint('view.projection')}</kbd>
        </button>
      </div>
      <div className="view-pill">
        <button type="button" aria-label="Fit" aria-keyshortcuts={hint('view.fit')} title={titled('Fit the selection in view, or all of it', 'view.fit')} onClick={onFit}>
          Fit <kbd aria-hidden="true">{hint('view.fit')}</kbd>
        </button>
      </div>
    </div>
  )
}
