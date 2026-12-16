// The cube that turns with the view: each of its six faces is a button that goes to that view, the one looked at
// straight is filled, and Iso is a button beside it. All six are reached by Tab; one turned away is not pressed by the
// pointer.

import { useRef } from 'react'
import { type CubeFace, faceTransforms, FIRST_VIEW, type Turned } from '../scene/facing'
import type { StandardView } from '../scene/Scene'
import { hint, type KeyId } from '../state/keys'
import { useTurned } from './useTurned'

/** In the order Tab takes them. */
const FACES: ReadonlyArray<{ face: CubeFace; name: string; key?: KeyId }> = [
  { face: 'top', name: 'Top', key: 'view.top' },
  { face: 'front', name: 'Front', key: 'view.front' },
  { face: 'right', name: 'Right', key: 'view.right' },
  { face: 'back', name: 'Back' },
  { face: 'left', name: 'Left' },
  { face: 'bottom', name: 'Bottom' }
]

/** A face this far towards the person is looked at straight. */
const SQUARE_ON = 0.995

/** What the faces are drawn by until the scene has been drawn. */
const FIRST = faceTransforms(FIRST_VIEW)

const titled = (name: string, key?: KeyId): string => (key ? `${name} (${hint(key)})` : name)

export function ViewCube({ scene, onView }: { scene?: Turned | null; onView: (view: StandardView) => void }) {
  const cube = useRef<HTMLDivElement>(null)
  useTurned(scene, (view) => {
    const turns = faceTransforms(view)
    for (const button of cube.current!.querySelectorAll<HTMLElement>('[data-face]')) {
      const { matrix3d, towards } = turns[button.dataset.face as CubeFace]
      button.style.transform = matrix3d
      button.toggleAttribute('data-on', towards > SQUARE_ON)
      button.toggleAttribute('data-away', towards <= 0)
    }
  })
  return (
    <div className="view-turn">
      <button type="button" className="view-iso" aria-label="Iso view" aria-keyshortcuts={hint('view.iso')} title={titled('Iso view', 'view.iso')} onClick={() => onView('iso')}>
        Iso
      </button>
      <div ref={cube} className="view-cube">
        {FACES.map(({ face, name, key }) => (
          <button
            key={face}
            type="button"
            className="view-cube-face"
            data-face={face}
            style={{ transform: FIRST[face].matrix3d }}
            aria-label={`${name} view`}
            aria-keyshortcuts={key && hint(key)}
            title={titled(`${name} view`, key)}
            onClick={() => onView(face)}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
