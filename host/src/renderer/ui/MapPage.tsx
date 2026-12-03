// The Map: the line of your words for the whole project, then the board (`map/MapBoard.tsx`), with the items, each a tag
// on the pegboard, and the links, each a tag of its own with a cable into it from each of its two items. Items and links
// are made on the board itself. At the foot, outside the board as the head is, "Export all".

import type { EntryScope } from '@molda/sdk'
import { type ReactNode, useState } from 'react'
import type { Entry } from '../../shared/brief'
import type { BuildSummary } from '../../shared/compare'
import type { ItemSpec, ItemState, MakeableKind } from '../../shared/items'
import type { LinkState } from '../../shared/links'
import type { Builds } from '../state/builds'
import { isGone } from './brief/applies'
import { EntryDrawer } from './brief/EntryDrawer'
import { LinkRemove } from './map/LinkTag'
import { MapBoard, type MapBoardProps } from './map/MapBoard'
import { WordsLine } from './map/WordsLine'

export { STANDS } from './map/ItemCard'

/** The brief as the Map shows it, and what the person asks of main there. Each ask rejects, or answers, with why not. */
export interface MapBrief {
  /** All the project's, oldest first. */
  entries: Entry[]
  links: LinkState[]
  /** Why the brief is not written, if it is not. */
  refusal: string | null
  onAddLink: MapBoardProps['onAddLink']
  onEditLink: MapBoardProps['onEditLink']
}

export interface MapPageProps {
  projectId: string
  brief: MapBrief
  /** The version of each picture main has told of, by item id. An item with none has its toolkit's logo. */
  pictures?: Readonly<Record<string, string>>
  /** The items as main lists them; null until it has. */
  items: readonly ItemState[] | null
  /** The kinds a new item can be made of. */
  kinds: readonly MakeableKind[]
  making: boolean
  problem: string | null
  /** Of the items that are built. */
  builds: Builds
  onRebuild: (itemId: string) => void
  /** All that is kept of an item's builds, newest first. */
  loadBuilds: (itemId: string) => Promise<BuildSummary[]>
  /** The person picked two builds of an item to compare. */
  onCompare: (itemId: string, from: number, to: number) => void
  /** The link of an item's id, or of `assembly` or `brief`, which are no item's id, was followed. */
  onOpen: (view: string) => void
  /** The line's button for what waits was pressed: the Brief page, at it. */
  onWaiting: () => void
  /** The line's sentence was pressed, with no words yet: the Brief page, at its form for them. */
  onSay: () => void
  /** Answers whether it was made. */
  onCreate: (spec: ItemSpec) => Promise<boolean>
  /** "Export all", which the project's screen connects (`ExportRun`). */
  exportAll?: ReactNode
  /** The board's zoom kept for this project on this computer, and the person's change of it. */
  zoom?: number
  onZoom?: (zoom: number) => void
}

/** The kinds the person can make themself: those that are not left to Claude. */
const formMakes = (kinds: readonly MakeableKind[]): boolean => kinds.some((one) => one.how !== 'claude')

/** The open project: its words, and its items and their links on the board, where more are made. */
export function MapPage({ projectId, brief, pictures = {}, items, kinds, making, problem, builds, onRebuild, loadBuilds, onCompare, onOpen, onWaiting, onSay, onCreate, exportAll, zoom, onZoom }: MapPageProps) {
  const { entries, links, refusal } = brief
  /** Whose entries the drawer shows, while it is open. */
  const [reading, setReading] = useState<EntryScope | null>(null)
  /** There is a board once there is something on it: an item, a link, or the ghost card of a kind that can be made. */
  const boarded = items !== null && (items.length > 0 || links.length > 0 || kinds.length > 0)
  const ids = items === null ? null : new Set(items.map((item) => item.id))
  return (
    <>
      <section className="project-items" aria-label="Items">
        <h2 className="map-title">Items</h2>
        <div className="map-top">
          <WordsLine projectId={projectId} entries={entries} refusal={refusal} onBrief={() => onOpen('brief')} onWaiting={onWaiting} onSay={onSay} />
        </div>
        {items?.length === 0 && (
          <p className="map-empty">
            No items yet. Ask Claude in the chat to make what you need{formMakes(kinds) ? ', or add an item yourself' : ''}.
          </p>
        )}
        {boarded && (
          <MapBoard
            projectId={projectId}
            kinds={kinds}
            making={making}
            problem={problem}
            onCreate={onCreate}
            onAddLink={brief.onAddLink}
            onEditLink={brief.onEditLink}
            items={items}
            links={links}
            entries={entries}
            pictures={pictures}
            builds={builds}
            onOpen={onOpen}
            onEntries={setReading}
            onRebuild={onRebuild}
            loadBuilds={loadBuilds}
            onCompare={onCompare}
            zoom={zoom}
            onZoom={onZoom}
          />
        )}
        {exportAll !== undefined && <div className="map-tools">{exportAll}</div>}
        {/* The board says its own. */}
        {!boarded && problem !== null && (
          <p className="item-problem map-problem selectable" role="alert">
            {problem}
          </p>
        )}
      </section>
      {/* Beside the section, which may scroll: the drawer stands over the whole page. One of what has gone is not shown. */}
      {reading && !isGone(reading, ids, links) && (
        <EntryDrawer
          scope={reading}
          entries={entries}
          links={links}
          onClose={() => setReading(null)}
          foot={reading.on === 'link' ? <LinkRemove key={reading.link} projectId={projectId} link={links.find((one) => one.id === reading.link)!} onRemoved={() => setReading(null)} /> : undefined}
        />
      )}
    </>
  )
}
