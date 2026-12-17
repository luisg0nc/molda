// The tool bar on a view, down its left edge: the tool the person holds on what the view draws. It is the app's, over
// a scene and a toolkit's view alike. One tool is held at a time; Select is the one held when no other is, and Escape
// goes back to it. After the app's tools is the place of the toolkits' (`SceneToolBar.tsx`), whose held tool is one of
// the one too.

import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { hint, type KeyId, pressed } from '../state/keys'
import { markActions, type Tool, useMarks } from '../state/marks'
import { sceneTools } from '../state/sceneTools'
import { section } from '../state/section'
import { sizes } from '../state/sizes'
import { toggleExplode, useExplodeSwitch } from './explodeSwitch'
import { ViewKeySheet } from './ViewKeySheet'
import { switchOfKey, toolOfKey, viewHears } from './viewKeys'

/**
 * A view with its bar of tools on it. `hostTools` are the app's own beyond Select and Pin (the Assembly's Explode), and
 * `toolkitTools` go in the bar after them, and `cards` stand on the view.
 * It takes the focus when it is pressed on, which is what a toolkit's tool's key is heard by.
 * `bare` has no bar at all, and hears none of its keys: it is for a view in which nothing can be picked or pinned.
 */
export function ViewStage({
  hostTools,
  toolkitTools,
  cards,
  bare,
  tools,
  children
}: {
  hostTools?: ReactNode
  toolkitTools?: ReactNode
  cards?: ReactNode
  bare?: boolean
  /** The scene the app draws here, whose Section, Measure and Explode the bar has: none for a toolkit's view. */
  tools?: SceneTools
  children: ReactNode
}) {
  return (
    <div className="view-stage" tabIndex={-1}>
      {children}
      {!bare && <ViewTools hostTools={hostTools} toolkitTools={toolkitTools} tools={tools} />}
      {cards}
    </div>
  )
}

/** A scene of the app's in a project: `assembly`, or an item's id. */
export interface SceneTools {
  projectId: string
  scene: string
}

const SECTION = {
  name: 'Section',
  does: 'A cut across what is drawn, slid along the ruler at the foot',
  icon: 'M2.5 5 8 2l5.5 3v6L8 14l-5.5-3zM8 2v12M8 5l-3 1.7M8 8l-4 2.2M8 11l-2.5 1.4'
}
const MEASURE = {
  name: 'Measure',
  does: 'While it is held, a click on a face takes a size from it',
  icon: 'M1.5 5.5h13v5h-13zM4.5 5.5V8M7.5 5.5V8M10.5 5.5V8'
}
export const EXPLODE = {
  name: 'Explode',
  does: 'Moves the parts apart, or in the Assembly the items',
  // Four arrows out from a point.
  icon: 'M8 6.5V1.75M6.25 3.25 8 1.5l1.75 1.75M8 9.5v4.75M6.25 12.75 8 14.5l1.75-1.75M6.5 8H1.75M3.25 6.25 1.5 8l1.75 1.75M9.5 8h4.75M12.75 6.25 14.5 8l-1.75 1.75'
}

/** One of the group's buttons. */
function GroupTool({ what, keyId, pressed: on, onPress, tool }: { what: typeof SECTION; keyId: KeyId; pressed: boolean; onPress(): void; tool: string }) {
  return (
    <button type="button" className="view-tool" data-tool={tool} aria-label={what.name} aria-keyshortcuts={hint(keyId)} aria-description={what.does} aria-pressed={on} onClick={onPress}>
      <ViewIcon d={what.icon} />
      <ViewTip name={what.name} cap={hint(keyId)} does={what.does} />
    </button>
  )
}

/** Section, Measure and Explode of a scene: two switches and a held tool. */
function SceneToolGroup({ tools: { projectId, scene }, held }: { tools: SceneTools; held: Tool | null }) {
  const readSection = () => section.of(projectId, scene).on
  const sectionOn = useSyncExternalStore(section.subscribe, readSection, readSection)
  const exploded = useExplodeSwitch(projectId, scene)
  return (
    <div className="view-tools-group" data-group="view">
      <GroupTool what={SECTION} keyId="view.section" tool="section" pressed={sectionOn} onPress={() => section.toggle(projectId, scene)} />
      <GroupTool what={MEASURE} keyId="view.measure" tool="measure" pressed={held === 'measure'} onPress={() => take(held === 'measure' ? 'none' : 'measure')} />
      <GroupTool what={EXPLODE} keyId="view.explode" tool="explode" pressed={exploded.on} onPress={exploded.toggle} />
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

function ViewTools({ hostTools, toolkitTools, tools }: { hostTools?: ReactNode; toolkitTools?: ReactNode; tools?: SceneTools }) {
  const marking = useMarks((s) => s.tool)
  const theirs = useSyncExternalStore(sceneTools.subscribe, aToolkitsIsHeld, aToolkitsIsHeld)
  /** The app's tool in hand; null while a toolkit's is. */
  const held = theirs ? null : marking
  const [keys, setKeys] = useState(false)
  const projectId = tools?.projectId
  const scene = tools?.scene
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      if (viewHears(e) && pressed(e, 'view.keys')) {
        e.preventDefault()
        return setKeys(true)
      }
      const switched = projectId !== undefined && scene !== undefined ? switchOfKey(e) : null
      if (switched !== null) {
        e.preventDefault()
        if (switched === 'section') section.toggle(projectId!, scene!)
        else toggleExplode(projectId!, scene!)
        return
      }
      // Escape lets go of what is half done first: a first face of Measure that waits for its second.
      if (projectId !== undefined && scene !== undefined && viewHears(e) && pressed(e, 'view.leave') && markActions.tool() === 'measure' && sizes.letGoFirst(projectId, scene)) {
        e.preventDefault()
        return
      }
      const next = toolOfKey(e, markActions.tool())
      // Measure is a tool of the scenes the app draws alone.
      if (next === null || (next === 'measure' && scene === undefined)) return
      e.preventDefault()
      take(next)
    }
    window.addEventListener('keydown', keyed)
    return () => {
      window.removeEventListener('keydown', keyed)
      // A tool is put down with its page.
      markActions.setTool('none')
    }
  }, [projectId, scene])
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
        {tools && <SceneToolGroup tools={tools} held={held} />}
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
