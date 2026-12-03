// The toolkits' scene tools on a view: their buttons in the toolkits' place of its bar (`ViewBar.tsx`), and the cards
// of those that are active.

import type { SceneToolDef } from '@molda/sdk/ui'
import { type CSSProperties, type ReactNode, useEffect, useRef, useSyncExternalStore } from 'react'
import type { ItemState } from '../../shared/items'
import { keyName } from '../../shared/keys'
import { type RegisteredTool, sceneTools, type ToolTarget } from '../state/sceneTools'
import { store } from '../state/store'
import { mountCard, uiViews } from '../toolkits/views'
import { useMenu } from './useMenu'
import { ViewTip } from './ViewBar'
import { viewHears } from './viewKeys'

type Shown = ReturnType<typeof sceneTools.of>

/** The tools there are for an item in a scene: none unless the scene draws it and its toolkit's UI has loaded. */
export function sceneToolsShown(scene: string, item: ItemState | null): Shown {
  if (!item || item.state !== 'ready' || !uiViews.loaded(item.toolkit) || !sceneTools.draws(scene, item.id)) return []
  const target = targetOf(item)
  // A tool the toolkit says is not shown for this item, or a choice with no options for it, is not drawn.
  return sceneTools.of(item.toolkit, item.kind).filter((tool) => !target || sceneTools.standing(target, tool.def.id).shown)
}

/**
 * The switches the item's toolkit has for it, which its row of the Assembly's Items tree shows: those its toolkit's UI
 * has registered for its kind, and its offer does not hide. A hold and a choice are the person's only on the item they
 * are on, so a row has none. Whether the scene draws the item does not matter: a switch is the item's.
 */
export function rowSwitches(item: ItemState): Shown {
  if (item.state !== 'ready' || !uiViews.loaded(item.toolkit)) return []
  const target = targetOf(item)
  return sceneTools.of(item.toolkit, item.kind).filter((tool) => tool.def.type === 'switch' && (!target || sceneTools.standing(target, tool.def.id).shown))
}

/**
 * The tool a key press asks for; null where it asks for none. A tool's key is heard where a key of the app's own on a
 * view is (`viewKeys.ts`), and only while the view has the focus.
 */
export function toolOfPress(e: KeyboardEvent, tools: Shown): string | null {
  const target = e.target as (Element & { closest?: Element['closest'] }) | null
  if (!viewHears(e) || !target?.closest?.('.view-stage')) return null
  const name = keyName(e)
  return tools.find((tool) => tool.key === name)?.def.id ?? null
}

/** Draws again at each change of the tools, of their states, of what the scenes draw and of the toolkit's UI. */
export function useSceneTools(item: ItemState | null): void {
  useSyncExternalStore(sceneTools.subscribe, sceneTools.version, sceneTools.version)
  const loaded = (): boolean => item !== null && uiViews.loaded(item.toolkit)
  useSyncExternalStore(uiViews.subscribe, loaded, loaded)
}

export function targetOf(item: ItemState): ToolTarget | null {
  const project = store.getState().project
  if (!project) return null
  const { id, dir, name } = project
  return { project: { id, dir, name }, item: { id: item.id, toolkit: item.toolkit, kind: item.kind } }
}

/** A tool's icon, drawn in the bar's ink by its shape alone; its name where there is none to draw. */
export function Face({ tool }: { tool: RegisteredTool }) {
  if (tool.icon === null) return <span className="scene-tool-name">{tool.def.name}</span>
  return <span className="scene-tool-icon" style={{ maskImage: `url("${tool.icon}")` } as CSSProperties} aria-hidden="true" />
}

const faceClass = (tool: RegisteredTool): string => (tool.icon === null ? 'view-tool view-tool-named' : 'view-tool')

/** A hold or a switch, which is pressed while it is active. */
function ToolButton({ target, tool }: { target: ToolTarget; tool: Shown[number] }) {
  const { def, key } = tool
  const { off } = sceneTools.standing(target, def.id)
  return (
    <button
      type="button"
      className={faceClass(tool)}
      data-tool={def.id}
      aria-label={def.name}
      aria-keyshortcuts={key}
      aria-pressed={sceneTools.get(target, def.id).active}
      aria-disabled={off !== null || undefined}
      aria-description={off ?? undefined}
      onClick={() => sceneTools.press(target, def.id)}
    >
      <Face tool={tool} />
      <ViewTip name={def.name} cap={key} {...(off === null ? {} : { does: off })} />
    </button>
  )
}

/** A choice: a button that says which option is taken, with a menu of them all. */
function ChoiceButton({ target, tool }: { target: ToolTarget; tool: Shown[number] }) {
  const { def, key } = tool
  const { shown, setShown, button, menu, close, onKeyDown } = useMenu()
  const { off, options } = sceneTools.standing(target, def.id)
  const taken = options!.find((one) => one.id === sceneTools.get(target, def.id).choice)!
  // Dimmed, it says why in place of the option, and opens no menu.
  const open = shown && off === null
  const says = off ?? taken.name
  return (
    <div className="scene-tool-choice">
      <button
        ref={button}
        type="button"
        className={faceClass(tool)}
        data-tool={def.id}
        aria-label={def.name}
        aria-keyshortcuts={key}
        aria-description={says}
        aria-disabled={off !== null || undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => off === null && setShown(!shown)}
      >
        <Face tool={tool} />
        {!open && <ViewTip name={def.name} cap={key} does={says} />}
      </button>
      {open && <Options options={options!} name={def.name} taken={taken.id} menu={menu} onKeyDown={onKeyDown} onTake={(choice) => (close(), sceneTools.set(target, def.id, { choice }))} />}
    </div>
  )
}

interface OptionsProps {
  options: Array<{ id: string; name: string }>
  name: string
  taken: string
  menu: ReturnType<typeof useMenu>['menu']
  onKeyDown: ReturnType<typeof useMenu>['onKeyDown']
  onTake: (option: string) => void
}

function Options({ options, name, taken, menu, onKeyDown, onTake }: OptionsProps) {
  return (
    <div ref={menu} className="view-menu scene-tool-menu" role="menu" aria-label={name} onKeyDown={onKeyDown}>
      {options.map((option) => (
        <button key={option.id} type="button" role="menuitem" aria-current={option.id === taken} onClick={() => onTake(option.id)}>
          {option.name}
        </button>
      ))}
    </div>
  )
}

export interface SceneToolsProps {
  /** Whose scene the tools are used on: `assembly`, or the item's id. */
  of: string
  /** The item they are for; null for none. */
  item: ItemState | null
}

/** The item's toolkit's tools, for the bar after the host's own. Their keys are heard while they are in it. */
export function SceneToolBar({ of, item }: SceneToolsProps) {
  useSceneTools(item)
  const tools = sceneToolsShown(of, item)
  const target = item && targetOf(item)
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      const now = item && targetOf(item)
      const tool = now ? toolOfPress(e, sceneToolsShown(of, item)) : null
      if (!now || tool === null) return
      // A dimmed tool's key does nothing, and is left to whatever else hears it.
      if (sceneTools.standing(now, tool).off !== null) return
      e.preventDefault()
      sceneTools.press(now, tool)
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [of, item])
  if (!target) return null
  return (
    <>
      {tools.map((tool) => {
        const Drawn = tool.def.type === 'choice' ? ChoiceButton : ToolButton
        return <Drawn key={`${target.item.id}/${tool.def.id}`} target={target} tool={tool} />
      })}
    </>
  )
}

/** One card, mounted as a panel is, and again only for what a panel is, or for a tool registered anew. */
function Card({ item, def }: { item: ItemState; def: SceneToolDef }) {
  const el = useRef<HTMLDivElement>(null)
  const { id, toolkit, kind, state, problem } = item
  useEffect(() => mountCard(el.current!, item, def.id, def.card!), [id, toolkit, kind, state, problem, def])
  return (
    <section className="scene-tool-card" aria-label={def.name} data-tool={def.id}>
      <div ref={el} className="selectable" />
    </section>
  )
}

/** The cards of the item's active tools, in the order of the tools. The host says their width and place, and scrolls them. */
export function SceneToolCards({ of, item, before }: SceneToolsProps & { before?: ReactNode }) {
  useSceneTools(item)
  const target = item && targetOf(item)
  // A choice is never active, so it has no card here.
  const cards = item && target ? sceneToolsShown(of, item).filter((tool) => tool.def.card && sceneTools.get(target, tool.def.id).active) : []
  if (cards.length === 0 && !before) return null
  return (
    <div className="scene-tool-cards">
      {before}
      {item && cards.map(({ def }) => <Card key={`${item.id}/${def.id}`} item={item} def={def} />)}
    </div>
  )
}
