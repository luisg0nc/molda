// The tool bar on a view, down its left edge: the tool the person holds on what the view draws. It is the app's, over
// a scene and a toolkit's view alike. One tool is held at a time; Select is the one held when no other is, and Escape
// goes back to it. After the app's tools is the place of the toolkits' (`SceneToolBar.tsx`), whose held tool is one of
// the one too.

import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { hint, type KeyId, pressed } from '../state/keys'
import { markActions, type Tool, useMarks } from '../state/marks'
import { sceneTools } from '../state/sceneTools'
import { ViewKeySheet } from './ViewKeySheet'
import { toolOfKey, viewHears } from './viewKeys'

/**
 * A view with its bar of tools on it. `hostTools` are the app's own beyond Select and Pin (the Assembly's Explode), and
 * `toolkitTools` go in the bar after them, and `cards` stand on the view.
 * It takes the focus when it is pressed on, which is what a toolkit's tool's key is heard by.
 * `bare` has no bar at all, and hears none of its keys: it is for a view in which nothing can be picked or pinned.
 */
export function ViewStage({ hostTools, toolkitTools, cards, bare, children }: { hostTools?: ReactNode; toolkitTools?: ReactNode; cards?: ReactNode; bare?: boolean; children: ReactNode }) {
  return (
    <div className="view-stage" tabIndex={-1}>
      {children}
      {!bare && <ViewTools hostTools={hostTools} toolkitTools={toolkitTools} />}
      {cards}
    </div>
  )
}

const TOOLS: ReadonlyArray<{ tool: Tool; name: string; key: KeyId; does: string; icon: string }> = [
  { tool: 'none', name: 'Select', key: 'view.select', does: 'A click takes what is under the pointer', icon: 'M3.5 2.5v10l2.9-2.6 1.9 4 1.6-.8-1.9-3.9 3.7-.3z' },
  {
    tool: 'pin',
    name: 'Pin',
    key: 'view.pin',
    does: 'While it is held, a click on something puts a pin there',
    icon: 'M8 14.5s4.5-4.4 4.5-8a4.5 4.5 0 0 0-9 0c0 3.6 4.5 8 4.5 8zM8 8.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4z'
  }
]

/** The picture on a button of a view. */
export function ViewIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/**
 * What is said beside a button of a view while the pointer or the keys are on it. The button holds the same words in
 * its name, its key and its description, so this is not read out.
 */
export function ViewTip({ name, cap, does }: { name: string; cap?: string; does?: string }) {
  return (
    <span className="view-tip" aria-hidden="true">
      <span className="view-tip-name">{name}</span>
      {cap !== undefined && <kbd>{cap}</kbd>}
      {does !== undefined && <span className="view-tip-does">{does}</span>}
    </span>
  )
}

/** Takes one of the app's tools in hand. Select is no tool at all: a toolkit's held one is let go for it. */
function take(tool: Tool): void {
  if (tool === 'none') sceneTools.letGo()
  markActions.setTool(tool)
}

const aToolkitsIsHeld = (): boolean => sceneTools.held() !== null

function ViewTools({ hostTools, toolkitTools }: { hostTools?: ReactNode; toolkitTools?: ReactNode }) {
  const marking = useMarks((s) => s.tool)
  const theirs = useSyncExternalStore(sceneTools.subscribe, aToolkitsIsHeld, aToolkitsIsHeld)
  /** The app's tool in hand; null while a toolkit's is. */
  const held = theirs ? null : marking
  const [keys, setKeys] = useState(false)
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      if (viewHears(e) && pressed(e, 'view.keys')) {
        e.preventDefault()
        return setKeys(true)
      }
      const next = toolOfKey(e, markActions.tool())
      if (next === null) return
      e.preventDefault()
      take(next)
    }
    window.addEventListener('keydown', keyed)
    return () => {
      window.removeEventListener('keydown', keyed)
      // A tool is put down with its page.
      markActions.setTool('none')
    }
  }, [])
  return (
    <>
      <div className="view-tools" role="toolbar" aria-label="Tools of the view" aria-orientation="vertical">
        <div className="view-tools-group">
          {TOOLS.map(({ tool, name, key, does, icon }) => (
            <button
              key={tool}
              type="button"
              className="view-tool"
              aria-label={name}
              aria-keyshortcuts={hint(key)}
              aria-description={does}
              aria-pressed={held === tool}
              // Pressed again, the tool in hand is put down for Select.
              onClick={() => take(held === tool ? 'none' : tool)}
            >
              <ViewIcon d={icon} />
              <ViewTip name={name} cap={hint(key)} does={does} />
            </button>
          ))}
        </div>
        {hostTools && (
          <div className="view-tools-group" data-group="host">
            {hostTools}
          </div>
        )}
        <div className="view-tools-group" data-group="toolkits">
          {toolkitTools}
        </div>
        <div className="view-tools-group">
          <button type="button" className="view-tool" aria-label="Keys" aria-keyshortcuts={hint('view.keys')} aria-haspopup="dialog" aria-expanded={keys} onClick={() => setKeys(true)}>
            <span aria-hidden="true">{hint('view.keys')}</span>
            <ViewTip name="Keys" cap={hint('view.keys')} does="Every key a view answers" />
          </button>
        </div>
      </div>
      {keys && <ViewKeySheet onClose={() => setKeys(false)} />}
    </>
  )
}
