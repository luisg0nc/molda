// The sheet of keys of a view, over the window while it is asked for: every row of the table of keys that a view
// answers (`shared/keys.ts`), and what the pointer does in 3D. While it is up the keys are its own.

import { useEffect, useRef } from 'react'
import { KEYS } from '../../shared/keys'
import { hint, pressed } from '../state/keys'

const POINTER: ReadonlyArray<readonly [string, string]> = [
  ['Click', 'In 3D: take what is under the pointer, or with Pin held put a pin there'],
  ['Double click', 'In 3D: frame what is under the pointer'],
  ['Drag', 'In 3D: turn the view'],
  ['Right drag', 'In 3D: pan'],
  ['Scroll', 'In 3D: zoom']
]

export function ViewKeySheet({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  // The focus comes in as it opens, and goes back to where it was as it goes.
  useEffect(() => {
    const before = document.activeElement
    close.current!.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className="view-keys-layer"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        className="view-keys"
        role="dialog"
        aria-modal="true"
        aria-label="Keys"
        // So that a press within it leaves the keys in it.
        tabIndex={-1}
        onKeyDown={(e) => {
          // All of them: Escape here puts no tool down and stops no turn of the chat.
          e.stopPropagation()
          if (pressed(e, 'sheet.close') || pressed(e, 'view.keys')) {
            e.preventDefault()
            onClose()
          } else if (e.key === 'Tab') {
            // The button is all there is to go to.
            e.preventDefault()
            close.current!.focus()
          }
        }}
      >
        <header>
          <h3>Keys</h3>
          <button ref={close} type="button" className="molda-button molda-button-quiet" aria-label="Close" onClick={onClose}>
            Close
          </button>
        </header>
        <dl>
          {KEYS.filter((row) => row.scope === 'view').map((row) => (
            <div key={row.id}>
              <dt>
                <kbd>{hint(row.id)}</kbd>
              </dt>
              <dd>{row.does}</dd>
            </div>
          ))}
        </dl>
        <h4>With the pointer</h4>
        <dl>
          {POINTER.map(([gesture, does]) => (
            <div key={gesture}>
              <dt>{gesture}</dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
