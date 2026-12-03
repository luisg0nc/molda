// The Brief page: every entry of the project's brief as a card, in a grid under the heading of what it is on (the
// project, an item, a link, and what has left the project), with filters by kind and by state that stay in view, and
// the button that adds one. With the keys, `brief.next` and `brief.previous` go from card to card.

import type { EntryScope } from '@molda/sdk'
import { useEffect, useRef, useState } from 'react'
import { type Entry, KIND_WORDS, type KeptApart } from '../../../shared/brief'
import { pressed } from '../../../shared/keys'
import type { ItemState } from '../../../shared/items'
import type { LinkState } from '../../../shared/links'
import { useBrief } from '../../state/brief'
import { useItems } from '../../state/items'
import { navActions, navStore } from '../../state/nav'
import { useStore } from '../../state/store'
import { ToolkitLogo } from '../ToolkitLogo'
import { viewHears } from '../viewKeys'
import { arrivalFilters, briefCounts, briefNote, type Filters, groupsOf, NO_FILTERS, noneWords, pickFilter, type StateFilter } from './briefList'
import { EntryCard } from './EntryCard'
import { AddEntry, type NewEntryOfPerson } from './EntryForm'
import { type ListContext, useHeld } from './held'
import { Kept } from './Kept'
import { moveTargets } from './scopes'

export interface BriefViewProps extends ListContext {
  /** All the project's, oldest first. */
  entries: Entry[]
  links: LinkState[]
  /** The items of the project, in its order; null while they are not read. */
  items: readonly ItemState[] | null
  /** Why the brief is not written, if it is not. */
  refusal: string | null
  kept: KeptApart
  filters: Filters
  onFilters: (filters: Filters) => void
  onAdd: (entry: NewEntryOfPerson) => unknown
  /** The page was come to for saying what is being made: its form stands open for your words, about the project. */
  saying?: boolean
  onFiles?: (scope: EntryScope, files: File[]) => unknown
}

const STATES: ReadonlyArray<{ id: StateFilter; name: string; count?: 'open' | 'failing' | 'unchecked'; wants?: boolean }> = [
  { id: 'any', name: 'Any' },
  { id: 'open', name: 'Open questions', count: 'open', wants: true },
  { id: 'failing', name: 'Failing', count: 'failing', wants: true },
  { id: 'unchecked', name: 'Not checked', count: 'unchecked' }
]

function Filter({ name, count, pressed: on, wants, onPress }: { name: string; count?: number; pressed: boolean; /** Its count is what wants the person. */ wants?: boolean; onPress: () => void }) {
  return (
    <button type="button" className="brief-filter" aria-pressed={on} data-wants={(wants === true && (count ?? 0) > 0) || undefined} onClick={onPress}>
      {name}{' '}
      {count !== undefined && <span className="brief-filter-count num">{count}</span>}
    </button>
  )
}

export function BriefView({ entries, links, items, refusal, kept, filters, onFilters, onAdd, saying, onFiles, actionsOf, numberOf }: BriefViewProps) {
  const ids = items === null ? null : items.map((item) => item.id)
  const counts = briefCounts(entries)
  const groups = groupsOf(entries, ids, links, filters)
  const press = (one: Partial<Filters>) => (): void => onFilters(pickFilter(filters, one))
  const about = moveTargets(ids ?? [], links)
  return (
    <section className="brief-page" aria-label="Brief">
      <div className="brief-scroll">
        <header className="brief-head">
          <h2 className="brief-name">Brief</h2>
          <p className="brief-note">
            {briefNote(counts.all, ids?.length ?? 0, links.length)} Questions from Claude wait here and in the chat; one answer settles them.
          </p>
          {refusal === null && (
            <div className="brief-add">
              <AddEntry scope={{ on: 'project' }} about={about} links={links} onAdd={onAdd} onFiles={onFiles} startAt={saying ? 'words' : undefined} />
            </div>
          )}
        </header>
        {refusal !== null && <p className="brief-refusal selectable">{refusal}</p>}
        <Kept kept={kept} />
        {counts.all === 0 ? (
          <p className="brief-empty">
            <b>Nothing is written yet.</b>
            Add a requirement the work has to meet, your words or a reference file. Claude is told of what you add, and its questions to you wait here.
          </p>
        ) : (
          <>
            <div className="brief-filters">
              <div className="brief-filter-row" role="group" aria-label="Kind">
                <span aria-hidden="true">Kind</span>
                <Filter name="All" count={counts.all} pressed={filters.kind === 'any'} onPress={() => onFilters({ ...filters, kind: 'any' })} />
                {(Object.keys(KIND_WORDS) as Array<keyof typeof KIND_WORDS>).map((kind) => (
                  <Filter key={kind} name={KIND_WORDS[kind]} count={counts.kinds[kind]} pressed={filters.kind === kind} onPress={press({ kind })} />
                ))}
              </div>
              <div className="brief-filter-row" role="group" aria-label="State">
                <span aria-hidden="true">State</span>
                {STATES.map((one) => (
                  <Filter key={one.id} name={one.name} count={one.count && counts[one.count]} wants={one.wants} pressed={filters.state === one.id} onPress={one.id === 'any' ? () => onFilters({ ...filters, state: 'any' }) : press({ state: one.id })} />
                ))}
              </div>
            </div>
            {groups.map((group) => {
              const item = group.item === undefined ? undefined : items?.find((one) => one.id === group.item)
              return (
                <section key={group.key} className="brief-group" aria-label={group.name}>
                  <h3 className="brief-group-name">
                    {item && <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={20} named />}
                    <span className={item ? 'num' : undefined}>{group.name}</span>
                    <small>{group.entries.length === group.total ? `${group.total} ${group.total === 1 ? 'entry' : 'entries'}` : `${group.entries.length} of ${group.total}`}</small>
                  </h3>
                  <div className="brief-cards">
                    {group.entries.map((entry) => (
                      <EntryCard key={entry.id} entry={entry} promptNumber={numberOf?.(entry)} {...actionsOf?.(entry)} />
                    ))}
                  </div>
                </section>
              )
            })}
            {groups.length === 0 && (
              <p className="brief-nothing">
                {noneWords(filters)}{' '}
                <button type="button" className="molda-button molda-button-quiet" onClick={() => onFilters(NO_FILTERS)}>
                  Show everything
                </button>
              </p>
            )}
          </>
        )}
      </div>
    </section>
  )
}

/** The card one step from the one the focus is in, or the first or the last where it is in none. */
export const stepCard = (at: number, count: number, by: 1 | -1): number => (at < 0 ? (by > 0 ? 0 : count - 1) : Math.min(count - 1, Math.max(0, at + by)))

/** The Brief page of the open project. Its filters are the window's, for as long as the page is up. */
export function BriefPage() {
  const projectId = useStore((s) => s.project?.id ?? '')
  const { entries, links } = useBrief(projectId)
  const items = useItems((s) => s.list)
  const { refusal, kept, actionsOf, numberOf, add, addFiles } = useHeld(links)
  const [filters, setFilters] = useState<Filters>(() => arrivalFilters(navStore.getState().waiting))
  const page = useRef<HTMLDivElement>(null)
  // Come to say what is being made (the Map's line with no words): the form opens for it, once.
  const [saying] = useState(() => navStore.getState().saying)
  useEffect(() => {
    if (saying) navActions.sayingShown()
  }, [saying])
  // Come for what waits (the Map's "N waiting for you"): the first card that waits takes the focus, once.
  useEffect(() => {
    if (!navStore.getState().waiting) return
    navActions.waitingShown()
    page.current?.querySelector<HTMLElement>('.brief-cards .entry[data-state="open"]')?.focus()
  }, [])
  useEffect(() => {
    const keyed = (e: KeyboardEvent): void => {
      const by = pressed(e, 'brief.next') ? 1 : pressed(e, 'brief.previous') ? -1 : null
      if (by === null || !viewHears(e)) return
      const cards = Array.from(page.current?.querySelectorAll<HTMLElement>('.brief-cards .entry') ?? [])
      if (!cards.length) return
      e.preventDefault()
      const next = cards[stepCard(cards.findIndex((card) => card.contains(document.activeElement)), cards.length, by)]!
      next.focus({ preventScroll: true })
      next.scrollIntoView({ block: 'nearest' })
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [])
  return (
    <div ref={page} className="brief-room">
      <BriefView
        entries={entries}
        links={links}
        items={items}
        refusal={refusal}
        kept={kept}
        filters={filters}
        onFilters={setFilters}
        onAdd={add}
        saying={saying}
        onFiles={addFiles}
        actionsOf={actionsOf}
        numberOf={numberOf}
      />
    </div>
  )
}
