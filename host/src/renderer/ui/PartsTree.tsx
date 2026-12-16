// The tree of a scene's parts, which is the app's own panel in the column beside the view (`PartsPanel.tsx`). Each
// part has the colour of its material, its name, which selects it (twice over, brings it into view), a slider for its
// opacity, a way to show it only and a switch that shows or hides it. A part with others within it is a group, which
// folds. What is hidden is asked of the scene controls (`SceneControls.hidden`); opacity and what is folded are the
// window's. In the Assembly each item is a group over its parts, with a switch that draws it there or leaves it out, and
// what stands on an item is under it.

import type { Ref, SceneControls } from '@molda/sdk'
import { type ReactNode, useCallback, useMemo, useSyncExternalStore } from 'react'
import type { ItemState } from '../../shared/items'
import { drawnInAssembly, placedFor, switchedOffBy } from '../../shared/place'
import { type Hidden, type HiddenOf, isShown, onlyPart, type PartNode, partTree, type ScenePart, showAllParts, showGroup } from '../scene/parts'
import { assemblySwitches } from '../state/assemblySwitches'
import { type Only, onlyShown } from '../state/onlyShown'
import { isPointed, pointed } from '../state/pointed'
import { LEAST_OPACITY, partsView, type PartsView } from '../state/partsView'
import { Chevron } from './Chevron'
import { Face, rowSwitches, targetOf, useSceneTools } from './SceneToolBar'
import { sceneTools } from '../state/sceneTools'
import { ViewIcon } from './ViewBar'

const EYE = 'M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8zM8 9.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5z'
const SHUT = `${EYE}M3 13 13 3`
const ONLY = 'M8 13.25a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5zM8 9.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5z'

export interface PartsTreeProps {
  projectId: string
  /** Whose scene it is: `assembly`, or an item's id. What is shown alone is of the scene it was pressed in. */
  scene: string
  /** Of every item of the scene, what is covered too (`Scene.parts`). */
  parts: ScenePart[]
  /** The scene controls of the items that have any, by item id. */
  controls: Readonly<Record<string, SceneControls>>
  /** The refs selected. */
  selected: readonly Ref[]
  onHidden: (hidden: Hidden) => void
  /** A row was pressed: a part's, or in the Assembly an item's, whose ref is its id. */
  onSelect: (what: Pick<ScenePart, 'ref' | 'item' | 'build'>) => void
  onFrame: (ref: Ref) => void
  /** Of the Assembly: every item of the project, those it does not draw too, and what the person switched there. */
  assembly?: Assembly
  /** Of an item's own view that draws an alternate of it, which has no parts: what is said in their place. */
  alternate?: { item: string; label: string; onBack: () => void }
}

export interface Assembly {
  items: ItemState[]
  switched: ReadonlyMap<string, boolean>
}

/** The items that have a row: each that is placed, and each that stands on another, whether that one is placed or not. */
export const inAssembly = (items: ItemState[]): ItemState[] => items.filter((item) => item.frame || item.placedWith)

/** A row's switch that shows or hides what it is of, drawn as an eye. */
export function Eye({ name, shown, disabled, onChange }: { name: string; shown: boolean; disabled?: boolean; onChange: (shown: boolean) => void }) {
  return (
    <span className="parts-eye" title={shown ? 'Hide' : 'Show'}>
      <input type="checkbox" role="switch" aria-label={name} checked={shown} disabled={disabled} onChange={(e) => onChange(e.currentTarget.checked)} />
      <ViewIcon d={shown ? EYE : SHUT} />
    </span>
  )
}

/**
 * The switches of an item's toolkit for it (`rowSwitches`), each on the item's row, so that one is turned for an item the
 * person is not on and has not selected. It draws no card: that is the item's own bar's.
 */
function RowSwitches({ item }: { item: ItemState }) {
  useSceneTools(item)
  const target = targetOf(item)
  if (!target) return null
  return (
    <>
      {rowSwitches(item).map((tool) => {
        const { def } = tool
        const { off } = sceneTools.standing(target, def.id)
        const name = `${def.name} ${item.id}`
        return (
          <button
            key={def.id}
            type="button"
            className="parts-icon parts-tool"
            data-tool={def.id}
            aria-label={name}
            aria-pressed={sceneTools.get(target, def.id).active}
            aria-disabled={off !== null || undefined}
            aria-description={off ?? undefined}
            title={off ?? def.name}
            onClick={() => sceneTools.press(target, def.id)}
          >
            <Face tool={tool} />
          </button>
        )
      })}
    </>
  )
}

/** "Show only this", a toggle: pressed again, what was shown before comes back. */
export function OnlyButton({ name, on, onClick }: { name: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="parts-icon parts-only" aria-label={name} aria-pressed={on} title={on ? 'Show what was shown before' : 'Show only this'} onClick={onClick}>
      <ViewIcon d={ONLY} />
    </button>
  )
}

/** A group's chevron, or the room it takes in a row with none, so that the names stand in one line. */
export function Fold({ name, folded, onFold }: { name: string; folded: boolean; onFold?: (folded: boolean) => void }) {
  if (!onFold) return <span className="parts-gap" />
  return (
    <button type="button" className="parts-icon parts-fold" aria-label={`${folded ? 'Unfold' : 'Fold'} ${name}`} aria-expanded={!folded} onClick={() => onFold(!folded)}>
      <Chevron />
    </button>
  )
}

/** Whether a row is lit: its ref is selected, or one below it, as a face or an edge of a part is. */
export const isLit = (ref: Ref, selected: readonly Ref[]): boolean => selected.some((one) => one === ref || one.startsWith(`${ref}/`))

interface RowsProps extends Pick<PartsTreeProps, 'projectId' | 'scene' | 'parts' | 'selected' | 'onHidden' | 'onSelect' | 'onFrame'> {
  nodes: PartNode[]
  /** By a part's ref, those it is within. */
  above: Readonly<Record<string, Ref[]>>
  view: PartsView
  hiddenOf: HiddenOf
  /** What is shown alone in the project, if anything. */
  only: Only | null
  /** Each part is named by its ref, since two items may have a part of one name. */
  byRef: boolean
}

/** The rows of these parts, each with those within it under it. */
export function PartRows(props: RowsProps) {
  const { nodes, view, hiddenOf, only, byRef, projectId, scene, parts, selected, onHidden, onSelect, onFrame, above } = props
  return (
    <ul>
      {nodes.map(({ part, children }) => {
        const { ref } = part
        const name = byRef ? ref : part.name
        const group = children.length > 0
        const folded = view.folded.has(ref)
        const shown = isShown(part, hiddenOf(part.item))
        const opacity = view.opacity[ref] ?? 1
        return (
          <li key={ref}>
            <RowBox projectId={projectId} scene={scene} of={ref} by="ref" folded={folded} above={above} hidden={!shown} selected={isLit(ref, selected)}>
              <Fold name={name} folded={folded} onFold={group ? (next) => partsView.setFolded(projectId, ref, next) : undefined} />
              {part.colour !== undefined && <span className="parts-swatch" style={{ background: part.colour }} aria-hidden="true" />}
              <button
                type="button"
                className="parts-name num"
                aria-label={`Select ${name}`}
                aria-pressed={selected.includes(ref)}
                title={`${ref}. Press to select it, twice to bring it into view`}
                onClick={() => onSelect(part)}
                onDoubleClick={() => onFrame(ref)}
              >
                {part.name}
              </button>
              {!group && (
                <input
                  type="range"
                  className="parts-opacity"
                  aria-label={`Opacity of ${name}`}
                  title={`Opacity ${Math.round(opacity * 100)} %`}
                  data-set={opacity < 1 ? true : undefined}
                  min={LEAST_OPACITY}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => partsView.setOpacity(projectId, ref, Number(e.currentTarget.value))}
                />
              )}
              <OnlyButton
                name={`Show only ${name}`}
                on={isOnly(only, scene, ref)}
                onClick={() => onlyShown.toggle(projectId, { scene, ref, name }, () => onHidden(onlyPart(parts, hiddenOf, ref)))}
              />
              <Eye name={`Show ${name}`} shown={shown} onChange={(next) => onHidden(showGroup(parts, hiddenOf, ref, next))} />
            </RowBox>
            {group && !folded && <PartRows {...props} nodes={children} />}
          </li>
        )
      })}
    </ul>
  )
}

/** Those that stand on another, in their order, under the id of the item each stands on. */
function standingOn(items: ItemState[]): Map<string, ItemState[]> {
  const under = new Map<string, ItemState[]>()
  for (const item of items) {
    if (!item.placedWith) continue
    const others = under.get(item.placedWith)
    if (others) others.push(item)
    else under.set(item.placedWith, [item])
  }
  return under
}

interface ItemRowsProps extends Omit<RowsProps, 'nodes' | 'byRef' | 'parts'> {
  assembly: Assembly
  /** Of what is read and not covered, which is what has rows. */
  parts: ScenePart[]
  /** Every part of the scene, which "show only" goes by. */
  every: ScenePart[]
  under: Map<string, ItemState[]>
  item: ItemState
}

/** What stands on an item, under a line that says on what. */
function Followers({ on, ...props }: Omit<ItemRowsProps, 'item'> & { on: string }) {
  return (
    <div className="parts-on">
      <h4>
        On <span className="num">{on}</span>
      </h4>
      <ul>
        {props.under.get(on)!.map((item) => (
          <ItemRows key={item.id} {...props} item={item} />
        ))}
      </ul>
    </div>
  )
}

/** An item of the Assembly: its row, and unless it is folded its parts and what stands on it. */
function ItemRows(props: ItemRowsProps) {
  const { item, assembly, parts, every, under, view, only, projectId, scene, selected, onSelect, onFrame, above } = props
  const { id, kindName, frame } = item
  const drawn = frame !== null && drawnInAssembly(item, assembly.switched)
  const own = parts.filter((part) => part.item === id)
  const group = own.length > 0 || under.has(id)
  const folded = view.folded.has(id)
  /** Folded, it stands for what is under it. */
  const lit = selected.includes(id) || (folded && isLit(id, selected))
  return (
    <li data-item={id}>
      <RowBox projectId={projectId} scene={scene} of={id} by="item" folded={folded} above={above} hidden={!drawn} selected={lit}>
        <Fold name={id} folded={folded} onFold={group ? (next) => partsView.setFolded(projectId, id, next) : undefined} />
        <button
          type="button"
          className="parts-name num"
          aria-label={`Select ${id}`}
          aria-pressed={selected.includes(id)}
          title={`${id}, ${kindName}. Press to select it, twice to bring it into view`}
          onClick={() => onSelect({ ref: id, item: id, build: own[0]?.build })}
          // One that is not drawn has nothing to come to.
          onDoubleClick={drawn ? () => onFrame(id) : undefined}
        >
          {id} <span className="parts-kind">{kindName}</span>
        </button>
        {frame && (
          <OnlyButton
            name={`Draw ${id} only`}
            on={isOnly(only, scene, id)}
            onClick={() =>
              onlyShown.toggle(projectId, { scene, ref: id, name: id }, () =>
                assemblySwitches.only(projectId, id, assembly.items.flatMap((one) => (one.frame ? [one.id] : [])))
              )
            }
          />
        )}
        <RowSwitches item={item} />
        <Eye name={`Draw ${id}`} shown={drawn} disabled={!frame} onChange={(next) => assemblySwitches.set(projectId, id, next)} />
      </RowBox>
      {!frame && <p className="parts-why">{placedFor(assembly.items, item).id} is not placed</p>}
      {group && !folded && (
        <>
          {own.length > 0 && <PartRows {...props} parts={every} nodes={partTree(own)} byRef />}
          {under.has(id) && <Followers {...props} on={id} />}
        </>
      )}
    </li>
  )
}

/** A row points at its part, or its item, while the pointer is over it or the keys' focus is in it. */
function pointsAt(projectId: string, scene: string, ref: Ref) {
  const on = (): void => pointed.set({ projectId, scene, ref, from: 'list' })
  const off = (): void => {
    const now = pointed.get()
    if (now?.from === 'list' && now.projectId === projectId && now.scene === scene && now.ref === ref) pointed.set(null)
  }
  return { onPointerEnter: on, onPointerLeave: off, onFocus: on, onBlur: off }
}

interface RowBoxProps {
  projectId: string
  scene: string
  /** The part's ref, or the item's id. */
  of: Ref
  by: 'ref' | 'item'
  folded: boolean
  above: Readonly<Record<string, readonly Ref[]>>
  hidden: boolean
  selected: boolean
  children: ReactNode
}

/**
 * A row's box, which reads by itself whether it is pointed at (`pointed.watchRow`): a move of the pointer draws the
 * rows it leaves and reaches, and no other, not the tree.
 */
function RowBox({ projectId, scene, of, by, folded, above, hidden, selected, children }: RowBoxProps) {
  const subscribe = useCallback((fn: () => void) => pointed.watchRow({ projectId, scene, ref: of, folded, above }, fn), [projectId, scene, of, folded, above])
  const read = (): boolean => isPointed(pointed.get(), projectId, scene, of, folded, above)
  const lit = useSyncExternalStore(subscribe, read, read)
  return (
    <div
      className="parts-row"
      {...{ [`data-${by}`]: of }}
      data-hidden={hidden ? true : undefined}
      data-selected={selected ? true : undefined}
      data-pointed={lit ? true : undefined}
      {...pointsAt(projectId, scene, of)}
    >
      {children}
    </div>
  )
}

/** Whether a row's Only is on: it is what is shown alone, in this scene. */
const isOnly = (only: Only | null, scene: string, ref: string): boolean => only !== null && only.scene === scene && only.ref === ref

/**
 * What "Show all" does, in the tree and on the chip of what is shown alone: in the Assembly every item as it begins, where
 * one that stands by itself is switched off, and every part of the scene shown.
 */
export function showAll(projectId: string, parts: readonly ScenePart[], hiddenOf: HiddenOf, assembly: Assembly | undefined, onHidden: (hidden: Hidden) => void): void {
  if (assembly && inAssembly(assembly.items).some((item) => switchedOffBy(item, assembly.switched))) assemblySwitches.showAll(projectId)
  if (parts.some((part) => !isShown(part, hiddenOf(part.item)))) onHidden(showAllParts(parts, hiddenOf))
  // A change of either ended it already. Where it left nothing out there was none, and it ends here.
  onlyShown.end(projectId)
}

export function PartsTree(props: PartsTreeProps) {
  const { projectId, parts, controls, onHidden, assembly, alternate } = props
  const read = (): PartsView => partsView.of(projectId)
  const view = useSyncExternalStore(partsView.subscribe, read, read)
  const readOnly = (): Only | null => onlyShown.of(projectId)
  const only = useSyncExternalStore(onlyShown.subscribe, readOnly, readOnly)
  const above = useMemo(() => Object.fromEntries(parts.map((part) => [part.ref, part.above])), [parts])
  const hiddenOf: HiddenOf = (item) => (Object.hasOwn(controls, item) ? controls[item]!.hidden : [])
  const drawn = parts.filter((part) => !part.covered)
  const rows = assembly ? inAssembly(assembly.items) : []
  if (!alternate && (assembly ? rows.length === 0 : drawn.length === 0)) return null
  const items = [...new Set(drawn.map((part) => part.item))]
  const many = items.length > 1
  /** In the Assembly: an item that stands by itself, and is no reference, is not drawn as the Assembly begins. */
  const switchedOff = rows.some((item) => switchedOffBy(item, assembly!.switched))
  const someHidden = parts.some((part) => !isShown(part, hiddenOf(part.item)))
  const allButton = (switchedOff || someHidden) && (
    <button
      type="button"
      className="parts-all"
      onClick={() => showAll(projectId, parts, hiddenOf, assembly, onHidden)}
    >
      Show all
    </button>
  )
  const tree = (): ReactNode => {
    const under = standingOn(rows)
    const shared = { ...props, assembly: assembly!, parts: drawn, every: parts, under, view, hiddenOf, only, above }
    /** What is stood on and has no row of its own, such as an item that is not placed yet. */
    const elsewhere = [...under.keys()].filter((id) => !rows.some((item) => item.id === id))
    return (
      <section aria-label="What is drawn">
        <ul>
          {rows
            .filter((item) => !item.placedWith)
            .map((item) => (
              <ItemRows key={item.id} {...shared} item={item} />
            ))}
        </ul>
        {elsewhere.map((id) => (
          <Followers key={id} {...shared} on={id} />
        ))}
        {allButton}
      </section>
    )
  }
  return (
    <div className="parts-list">
      {alternate ? (
        <p className="parts-alternate">
          Showing {alternate.label}:{' '}
          <button type="button" className="parts-all" onClick={alternate.onBack}>
            back to {alternate.item}
          </button>
        </p>
      ) : assembly ? (
        tree()
      ) : (
        <>
          {items.map((item) => (
            <div key={item}>
              {many && <h4 className="num">{item}</h4>}
              <PartRows
                {...props}
                nodes={partTree(drawn.filter((part) => part.item === item))}
                view={view}
                hiddenOf={hiddenOf}
                only={only}
                byRef={many}
                above={above}
              />
            </div>
          ))}
          {allButton}
        </>
      )}
    </div>
  )
}
