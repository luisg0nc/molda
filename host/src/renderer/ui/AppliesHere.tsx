// "Applies to <item>" (the code and the docs call it "Applies here"), the column of an item's page: the button that adds
// an entry, then the brief's entries on the item and on its links. Where the page has little room it is a rail of one
// icon for each entry, which any of them opens.

import type { EntryScope } from '@molda/sdk'
import { useStore as useZustand } from 'zustand'
import { type Entry, type KeptApart, KIND_WORDS } from '../../shared/brief'
import type { LinkState } from '../../shared/links'
import { workspaceRoom } from '../../shared/chatWidth'
import { appliesChoice, appliesFolded } from '../../shared/columns'
import { parseRef } from '../../shared/ref'
import { useBrief } from '../state/brief'
import { useChosenChatWidth } from '../state/chatWidth'
import { columnActions, useColumns } from '../state/columns'
import { markActions } from '../state/marks'
import { selectionStore } from '../state/selection'
import { useStore } from '../state/store'
import { appliesOf } from './brief/applies'
import { EntryCard } from './brief/EntryCard'
import { AddEntry, type NewEntryOfPerson } from './brief/EntryForm'
import { labelOf, type ListContext, useHeld } from './brief/held'
import { Kept } from './brief/Kept'
import { KindIcon } from './brief/KindIcon'
import { type MoveTarget, moveTargets } from './brief/scopes'
import { useWindowWidth } from './useWindowWidth'

/** The most icons the rail shows. The rest are counted. */
export const MOST_ICONS = 8

/** What an icon of the rail says without colour, and the tone it has with it. */
function railState({ kind, question, check, verdict }: Entry): { words: string; tone?: 'pass' | 'fail' | 'q-wait' } {
  if (question?.state === 'open') return { words: ', waiting for you', tone: 'q-wait' }
  if (kind !== 'requirement' || !check || verdict?.state === undefined || verdict.state === 'unchecked') return { words: '' }
  return verdict.state === 'passing' ? { words: ', passing', tone: 'pass' } : { words: ', failing', tone: 'fail' }
}

export interface AppliesViewProps extends ListContext {
  itemId: string
  /** A ref of this item that is selected, which a note can be pinned on. */
  selected?: string
  onPinHere?: (ref: string) => void
  /** All the project's, oldest first. */
  entries: Entry[]
  links: LinkState[]
  /** The ids of the project's items; null while they are not read. */
  items: ReadonlySet<string> | null
  /** Why the brief is not written, if it is not. */
  refusal: string | null
  kept: KeptApart
  /** Whether it is the rail. */
  folded: boolean
  onOpen: () => void
  onFold: () => void
  onAdd: (entry: NewEntryOfPerson) => unknown
  onFiles?: (scope: EntryScope, files: File[]) => unknown
}

/** What a new entry of the column can be about: the item, each of its links, and the whole project. */
export const aboutOf = (itemId: string, links: LinkState[]): MoveTarget[] => [
  { scope: { on: 'item', item: itemId }, label: itemId },
  ...moveTargets([], links.filter((link) => link.a === itemId || link.b === itemId)).slice(1),
  { scope: { on: 'project' }, label: 'The whole project' }
]

export function AppliesView({ itemId, selected, onPinHere, entries, links, items, refusal, kept, folded, onOpen, onFold, onAdd, onFiles, actionsOf, numberOf }: AppliesViewProps) {
  const { groups, count } = appliesOf(itemId, entries, links)
  const shown = groups.flatMap((group) => group.entries)
  // Named with its item, so that it is not read as of what is selected in the view.
  const name = `Applies to ${itemId}`
  const open = `Open what applies to ${itemId}`
  if (folded) {
    return (
      <aside className="applies" aria-label={name} data-folded>
        <div className="applies-rail">
          {shown.slice(0, MOST_ICONS).map((entry) => {
            const { words, tone } = railState(entry)
            const title = `${KIND_WORDS[entry.kind]}${words}: ${entry.text}`
            return (
              <button key={entry.id} type="button" className="applies-icon" data-tone={tone} aria-label={`${title}. ${open}`} title={title} onClick={onOpen}>
                <KindIcon kind={entry.kind} size={17} />
              </button>
            )
          })}
          {count === 0 && (
            <button type="button" className="applies-icon" aria-label={open} title={`${name}: nothing yet`} onClick={onOpen}>
              <KindIcon kind="words" size={17} />
            </button>
          )}
          {count > MOST_ICONS && (
            <button type="button" className="applies-more num" aria-label={`${count - MOST_ICONS} more. ${open}`} title={`${count - MOST_ICONS} more`} onClick={onOpen}>
              {`+${count - MOST_ICONS}`}
            </button>
          )}
          <span className="applies-rail-name" aria-hidden="true">
            {name}
          </span>
        </div>
      </aside>
    )
  }
  return (
    <aside className="applies" aria-label={name}>
      <div className="applies-head">
        <h3 className="applies-name">
          <span className="applies-of">
            Applies to <span className="num">{itemId}</span>
          </span>{' '}
          {count > 0 && <small className="applies-count">{`${count} ${count === 1 ? 'entry' : 'entries'}`}</small>}
        </h3>
        <button type="button" className="applies-fold" aria-label={`Fold what applies to ${itemId}`} title={`Fold what applies to ${itemId}`} onClick={onFold}>
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </button>
      </div>
      {/* What the person may add: an entry, and with a part selected a note pinned on it, which is a mark, not an entry. */}
      {(refusal === null || selected !== undefined) && (
        <div className="applies-actions">
          {refusal === null && <AddEntry scope={{ on: 'item', item: itemId }} about={aboutOf(itemId, links)} links={links} onAdd={onAdd} onFiles={onFiles} />}
          {selected !== undefined && (
            <button type="button" className="molda-button applies-pin" title={`Pin a note on ${selected}`} onClick={() => onPinHere?.(selected)}>
              Pin a note here
            </button>
          )}
        </div>
      )}
      {refusal !== null && <p className="brief-refusal selectable">{refusal}</p>}
      {count === 0 && (
        <p className="brief-empty">
          <b>
            Nothing applies to <span className="num">{itemId}</span> yet.
          </b>
          Add a requirement it has to meet, your words or a reference file. Claude is told of what you add, and writes questions here when it needs you.
        </p>
      )}
      {groups.map((group) => (
        <div key={group.kind} className="entry-list" data-group={group.kind}>
          {group.entries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              // The item's own say nothing of where they are: they are here. A link's say the link.
              scopeLabel={entry.scope.on === 'link' ? labelOf(entry.scope, links, items) : undefined}
              promptNumber={numberOf?.(entry)}
              {...actionsOf?.(entry)}
            />
          ))}
          {group.more > 0 && <p className="entry-list-more">{`${group.more} more`}</p>}
        </div>
      ))}
      <Kept kept={kept} />
    </aside>
  )
}

export function AppliesHere({ itemId }: { itemId: string }) {
  const room = workspaceRoom(useChosenChatWidth(), useWindowWidth())
  const chosen = useColumns((columns) => columns.applies)
  const open = (next: boolean): void => columnActions.setApplies(appliesChoice(room, !next))
  const projectId = useStore((s) => s.project?.id ?? '')
  const { entries, links } = useBrief(projectId)
  const { items, refusal, kept, actionsOf, numberOf, add, addFiles } = useHeld(links)
  const selected = useZustand(selectionStore, (s) => s.selection.refs.find((ref) => parseRef(ref)?.item === itemId))
  return (
    <AppliesView
      itemId={itemId}
      selected={selected}
      onPinHere={(ref) => void markActions.pinOnRef(ref)}
      entries={entries}
      links={links}
      items={items}
      refusal={refusal}
      kept={kept}
      folded={appliesFolded(room, chosen)}
      onOpen={() => open(true)}
      onFold={() => open(false)}
      onAdd={add}
      onFiles={addFiles}
      actionsOf={actionsOf}
      numberOf={numberOf}
    />
  )
}
