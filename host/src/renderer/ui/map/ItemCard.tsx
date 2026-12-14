// An item's card on the Map: its picture, its name and kind, its facts, its builds and how it stands.

import type { BuildState } from '../../../shared/builds'
import type { BuildSummary } from '../../../shared/compare'
import type { ItemState } from '../../../shared/items'
import { hint } from '../../state/keys'
import { ItemBuild } from '../BuildLine'
import { BuildList } from '../BuildList'
import { Chip } from '../kit/Chip'
import { Tag } from '../kit/Tag'
import { ToolkitLogo } from '../ToolkitLogo'
import type { Rect } from './geometry'
import { Dots } from './Dots'
import { ItemPicture } from './ItemPicture'
import type { HandleProps } from './useLinkDrag'

/** How an item stands, in words. The bar says the same (`ProjectNav`). */
export const STANDS: Record<ItemState['state'], string> = {
  ready: 'Ready',
  'toolkit-missing': 'Toolkit missing',
  'toolkit-failed': 'Toolkit did not load',
  'toolkit-off': 'Toolkit off',
  'folder-missing': 'Folder missing'
}

/** The colour of the mark beside those words, which say it too. */
const TONES: Record<ItemState['state'], 'ok' | 'warn' | 'fail' | 'off'> = {
  ready: 'ok',
  'toolkit-missing': 'warn',
  'toolkit-failed': 'fail',
  'toolkit-off': 'off',
  'folder-missing': 'warn'
}

export interface ItemCardProps {
  projectId: string
  item: ItemState
  /** Where it stands on the board. */
  at: Rect
  /** The version of its picture, once main has told of one. */
  picture: string | undefined
  /** How it is built; null for one that is not. */
  build: BuildState | null
  /** How many entries apply to it, and how many questions wait on it. */
  count: number
  questions: number
  /** Lit with what is pointed at, and whether it is what is pointed at. */
  lit?: 'lit' | 'source'
  onOpen: () => void
  onEntries: () => void
  onRebuild: () => void
  loadBuilds: (itemId: string) => Promise<BuildSummary[]>
  onCompare: (itemId: string, from: number, to: number) => void
  /** Its menu is open. */
  menuOpen: boolean
  /** The person asked for its menu: by its "…" button, or by a right press on the card. */
  onMenu: (button: HTMLElement) => void
  /** What its handle listens to, where there is another item to link it to. */
  handle?: HandleProps
  /** While a link is dragged: the card it leaves, or the one a release would link it to. */
  drop?: 'source' | 'target'
}

export function ItemCard({ projectId, item, at, picture, build, count, questions, lit, onOpen, onEntries, onRebuild, loadBuilds, onCompare, menuOpen, onMenu, handle, drop }: ItemCardProps) {
  return (
    <Tag
      as="li"
      className="map-item"
      tone={build?.status === 'failed' ? 'failed' : 'plain'}
      data-item={item.id}
      data-state={item.state}
      data-lit={lit}
      data-drop={drop}
      style={{ left: at.x, top: at.y, width: at.width, height: at.height }}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.currentTarget.querySelector<HTMLElement>('.map-menu')!)
      }}
    >
      <div className="map-item-body">
        <ItemPicture projectId={projectId} item={item.id} version={picture} card={build?.card} owner={item.owner ?? { name: item.toolkit }} />
        <div className="map-item-head">
          <h3 className="map-item-name">
            <button type="button" className="item-open" title={item.id} onClick={onOpen}>
              {item.id}
            </button>
          </h3>{' '}
          <Chip>
            <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={16} named />
            {item.kindName}
          </Chip>
          {item.reference && (
            <>
              {' '}
              <Chip className="molda-chip-reference" title="A reference: it exists and is not made here">
                Reference
              </Chip>
            </>
          )}
        </div>
        <div className="map-facts">
          {build && <ItemBuild toolkit={item.owner?.name ?? item.toolkit} state={build} onRebuild={onRebuild} />}
          <p className="map-fact">
            <span className="item-build-label">Entries</span>{' '}
            <button type="button" className="map-fact-entries num" aria-label={`${count} ${count === 1 ? 'entry applies' : 'entries apply'} to ${item.id}`} title={`The entries on ${item.id}`} onClick={onEntries}>
              {count}
            </button>
          </p>
          {item.cardLine !== undefined && (
            <p className="map-fact map-card-line">
              <Chip>{item.cardLine}</Chip>
            </p>
          )}
          {build && <BuildList projectId={projectId} toolkit={item.owner?.name ?? item.toolkit} state={build} load={loadBuilds} onCompare={onCompare} />}
        </div>
        <div className="map-item-stands">
          <div className="map-item-line">
            {(questions === 0 || item.state !== 'ready') && (
              <span className="map-state" data-tone={TONES[item.state]}>
                {STANDS[item.state]}
              </span>
            )}
            {questions > 0 && (
              <>
                <span className="map-state" data-tone="wait">{`${questions} ${questions === 1 ? 'question' : 'questions'}`}</span>{' '}
                <small className="map-item-wait">Waiting for you</small>
              </>
            )}
          </div>
          {item.problem !== undefined && <p className="item-problem">{item.problem}</p>}
        </div>
      </div>
      {/* Beside the body, which is what the card is measured by. The Tab key passes both over: Shift+F10 and L are theirs. */}
      <button
        type="button"
        className="map-menu"
        tabIndex={-1}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Menu of ${item.id}`}
        title={`Menu of ${item.id} (${hint('board.menu')})`}
        onClick={(e) => onMenu(e.currentTarget)}
      >
        <Dots />
      </button>
      {handle && <button type="button" className="map-handle" tabIndex={-1} aria-label={`Link ${item.id} to another item`} title={`Drag onto an item in sight to link ${item.id} to it. ${hint('board.link')} lists them all.`} {...handle} />}
    </Tag>
  )
}
