// An item's page: its views as tabs and the one on show, before it a column of panels, and after it the column of
// what applies to it. The views and the panels are the toolkit's, but for the app's own 3D view and its tree of parts,
// the column's first panel.

import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef } from 'react'
import { workspaceRoom } from '../../shared/chatWidth'
import { appliesFolded, greatestPanelsWidth, PANELS_LEAST, panelKey, panelsWidthShown } from '../../shared/columns'
import type { ItemState } from '../../shared/items'
import { animate } from '../motion'
import { buildActions, useBuilds } from '../state/builds'
import { useChosenChatWidth } from '../state/chatWidth'
import { columnActions, useColumns } from '../state/columns'
import { useStore } from '../state/store'
import { type Compared, mountPanel, mountView } from '../toolkits/views'
import { AppliesHere } from './AppliesHere'
import { BuiltWithHead } from './BuildLine'
import { BuildStrip } from './BuildStrip'
import { ColumnResizer } from './columnResize'
import { Chip } from './kit/Chip'
import { Pegboard } from './kit/Pegboard'
import { Tabs } from './kit/Tabs'
import { PanelTag } from './PanelTag'
import { RemoveItem } from './RemoveItem'
import { ItemParts, useHasParts } from './PartsPanel'
import { SceneToolBar, SceneToolCards } from './SceneToolBar'
import { SceneView } from './SceneView'
import { useWindowWidth } from './useWindowWidth'
import { ViewStage } from './ViewBar'

/**
 * The element a view is mounted into. It is mounted again only when what is drawn, or how the item stands, is another.
 * `compared` makes it a side of Compare: one object for as long as that side is the same.
 */
export function Mounted({ item, viewId, compared }: { item: ItemState; viewId: string; compared?: Compared }) {
  const el = useRef<HTMLDivElement>(null)
  const { id, toolkit, kind, state, problem } = item
  // The list of items is read anew with each change: its objects are new, and what a view is told of them may not be.
  useEffect(() => mountView(el.current!, item, viewId, compared), [id, toolkit, kind, state, problem, viewId, compared])
  return <div ref={el} className="item-view selectable" role="tabpanel" data-view={viewId} />
}

/**
 * A panel on its own tag, under its name, which a press folds and opens. It is mounted again only as a view is; folded,
 * it is only not shown, and its view is told nothing of it.
 */
export function Panel({ item, panel, compared }: { item: ItemState; panel: NonNullable<ItemState['panels']>[number]; compared?: Compared }) {
  const el = useRef<HTMLDivElement>(null)
  const { id, toolkit, kind, state, problem } = item
  useEffect(() => mountPanel(el.current!, item, panel.id, compared), [id, toolkit, kind, state, problem, panel.id, compared])
  return <PanelTag foldKey={panelKey(item, panel.id)} id={panel.id} name={panel.name} bodyRef={el} selectable />
}

interface PanelsProps {
  /** Whose panels they are; none in the Assembly. */
  item?: ItemState
  compared?: Compared
  width?: number
  handle?: ReactNode
  /** The app's own panel, of parts, which is the first. */
  parts?: ReactNode
}

/**
 * The column of panels, on the pegboard: the app's own of parts, where it is given one, and under it the item's. The
 * tags it comes with drop onto their pins one after another.
 */
export function Panels({ item, compared, width, handle, parts }: PanelsProps) {
  const column = useRef<HTMLElement>(null)
  useEffect(() => {
    const tags = column.current!.querySelectorAll<HTMLElement>('.item-panel')
    animate({ targets: tags, translateY: [-10, 0], opacity: [0, 1], duration: 500, delay: (_: unknown, i?: number) => (i ?? 0) * 70, ease: 'outQuart' })
  }, [])
  return (
    <aside ref={column} className="item-panels" aria-label="Panels" style={width === undefined ? undefined : ({ '--panels-width': `${width}px` } as CSSProperties)}>
      <Pegboard className="item-panels-board">
        {parts}
        {item &&
          hasPanels(item) &&
          item.panels!.map((panel) => <Panel key={`${item.id}/${panel.id}`} item={item} panel={panel} compared={compared} />)}
      </Pegboard>
      {handle}
    </aside>
  )
}

/**
 * The column of an item's own page or of the Assembly: as wide as the person chose, one width for both, with the handle
 * that chooses it on its inner edge.
 */
export function SizedPanels({ item, parts }: Pick<PanelsProps, 'item' | 'parts'>) {
  const windowWidth = useWindowWidth()
  const room = workspaceRoom(useChosenChatWidth(), windowWidth)
  const applies = appliesFolded(room, useColumns((columns) => columns.applies))
  /** Only an item's page has "Applies here" after its view. */
  const folded = item ? applies : null
  const shown = (asked: number | null): number => panelsWidthShown(asked, room, windowWidth, folded)
  const width = shown(useColumns((columns) => columns.panelsWidth))
  return (
    <Panels
      item={item}
      parts={parts}
      width={width}
      handle={
        <ColumnResizer
          label="Panels width"
          title="Drag to resize the panels. Double click for the default"
          className="column-resizer panels-resizer"
          width={width}
          least={PANELS_LEAST}
          most={greatestPanelsWidth(room, windowWidth, folded)}
          grows={1}
          held={shown}
          onShow={columnActions.showPanelsWidth}
          onKeep={columnActions.keepPanelsWidth}
        />
      }
    />
  )
}

/** The panels there are to draw: of an item that is not ready, the view says why, once. */
export const hasPanels = (item: ItemState): boolean => item.state === 'ready' && (item.panels?.length ?? 0) > 0

/** The way from a page of the project back to its Map, at the head of each. */
export function BackToMap({ onMap }: { onMap: () => void }) {
  return (
    <button type="button" className="molda-button item-back" onClick={onMap}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 3.5 5.5 8l4.5 4.5" />
      </svg>
      Back to the map
    </button>
  )
}

function Alone({ item }: { item: ItemState }) {
  // The same list until the item is another, so that its content is not asked for at every drawing of the window.
  const items = useMemo(() => [item], [item])
  return <SceneView label={`item ${item.id}`} of={item.id} items={items} tools />
}

/** The view an item's page shows when asked for this one: that one while the item has it, else the first. */
export const viewShown = (item: ItemState, asked: string | null): ItemState['views'][number] | undefined =>
  item.views.find((one) => one.id === asked) ?? item.views[0]

/** At the head of an item's page, where an older toolkit made its newest good build: the words, and a Rebuild. */
function BuiltWith({ projectId, item }: { projectId: string; item: ItemState }) {
  const state = useBuilds((all) => all[item.id])
  return <BuiltWithHead toolkit={item.owner?.name ?? item.toolkit} state={state} onRebuild={() => void buildActions.rebuild(projectId, item.id)} />
}

export interface ItemPageProps {
  item: ItemState
  /** The id of the view asked for; null for the first. */
  view: string | null
  /** A tab was pressed. */
  onView: (viewId: string) => void
  onMap: () => void
  /** "Export", which the project's screen connects (`ExportRun`). */
  exportButton?: ReactNode
}

export function ItemPage({ item, view: asked, onView, onMap, exportButton }: ItemPageProps) {
  const view = viewShown(item, asked)
  const projectId = useStore((s) => s.project?.id ?? '')
  // The tree is of the app's own 3D view, so it is there while that view is, and its scene has a part to list.
  const parts = useHasParts(item.id) && view?.id === 'scene' && item.state === 'ready'
  return (
    <section className="item-page" aria-label={`Item ${item.id}`}>
      <div className="item-page-head">
        <BackToMap onMap={onMap} />
        <h2 className="item-page-title num" title={item.id}>
          {item.id}
        </h2>
        <Chip>{item.kindName}</Chip>
        {view && <Tabs label="Views" className="item-tabs" tabs={item.views} current={view.id} onSelect={onView} />}
        <span className="spacer" />
        <BuiltWith projectId={projectId} item={item} />
        {exportButton}
        <RemoveItem projectId={projectId} itemId={item.id} onRemoved={onMap} />
      </div>
      <div className="item-page-body">
        {(hasPanels(item) || parts) && <SizedPanels key={item.id} item={item} parts={parts && <ItemParts item={item} />} />}
        {!view ? (
          <p className="item-view item-note">{item.problem ?? 'This item has no views.'}</p>
        ) : (
          // The toolkit's tools are for the app's own scene, and not for a view the toolkit draws itself.
          <ViewStage
            // Nothing of an item that draws nothing can be picked or pinned.
            bare={item.drawsNothing}
            // Section, Measure and Explode are of the app's own scene.
            tools={view.id === 'scene' ? { projectId, scene: item.id } : undefined}
            toolkitTools={view.id === 'scene' && <SceneToolBar of={item.id} item={item} />}
            cards={view.id === 'scene' && <SceneToolCards of={item.id} item={item} />}
          >
            {view.id === 'scene' ? (
              // The app's own view: a scene of this item alone.
              <div className="item-view item-scene" role="tabpanel" data-view="scene">
                <Alone item={item} />
              </div>
            ) : (
              <Mounted item={item} viewId={view.id} />
            )}
          </ViewStage>
        )}
        <AppliesHere itemId={item.id} />
      </div>
      <BuildStrip projectId={projectId} item={item} />
    </section>
  )
}
