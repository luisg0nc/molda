// The Shelf room: a rail with the shelf and each toolkit's library as places of their own, the entries of the place in
// compact rows, and a pane that stands beside them for the chosen one, where its whole line, where it is used and the
// two things the person does to it here are.

import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { pressed } from '../../shared/keys'
import type { LibraryRow, LibrarySection } from '../../shared/library'
import type { ShelfListing, ShelfRow, ShelfUses } from '../../shared/shelf'
import { shownAt } from '../state/home'
import { type Searching, useLibrarySearch, useLibrarySections } from '../state/library'
import { useShelf, useShelfUses } from '../state/shelf'
import { useToolkits } from '../state/toolkits'
import { Confirm } from './Confirm'
import { ToolkitLogo } from './ToolkitLogo'
import { FILTER, rowIn, shelfKey } from './shelf/keys'
import { asked, type How, LibraryList, LibraryPane, type LibraryPlace, listedBy, NEW_PLACE, useDescribed } from './shelf/libraries'
import { type Face, LibraryPicture, ShelfPicture } from './shelf/pictures'
import { chosenOf, entriesShown, type Filter, NO_FILTER, placeAt, placeKey, placesOf, SHELF_PLACE } from './shelf/rules'
import { FilterField, NoMatch, ShelfEntryWords, ShelfFilter, UsedIn } from './shelf/words'

export function ShelfEntryPane({ entry, uses, toolkits, asking, onAsk, onRemove }: {
  entry: ShelfRow | null
  /** Where each entry is used; null while main has not said. */
  uses: ShelfUses | null
  toolkits: readonly Face[]
  /** The person is being asked whether to remove it. */
  asking: boolean
  onAsk: (id: string | null) => void
  onRemove: (id: string) => void
}) {
  if (entry === null) return <p className="shelf-none">Nothing chosen.</p>
  const used = uses?.[entry.id]
  return (
    <div className="shelf-detail" key={entry.id}>
      <ShelfPicture entry={entry} face={toolkits.find((one) => one.id === entry.toolkit)} large />
      <h2 className="shelf-name">{entry.name}</h2>
      <ShelfEntryWords entry={entry} />
      {used && <UsedIn uses={used} version={entry.version} />}
      <button type="button" className="molda-button molda-button-quiet shelf-remove" onClick={() => onAsk(entry.id)}>
        Remove from the shelf
      </button>
      {asking && (
        <Confirm
          label={`Remove ${entry.name} from the shelf?`}
          accept="Remove"
          cancel="Keep it"
          onCancel={() => onAsk(null)}
          onAccept={() => {
            onAsk(null)
            onRemove(entry.id)
          }}
        >
          Copies in projects stay.
        </Confirm>
      )}
    </div>
  )
}

/** The places, one under another: Up and Down go from one to the next, and the focus with them. */
function Rail({ listing, sections, toolkits, place, busy, onPlace, onChangeFolder }: {
  listing: ShelfListing | null
  sections: readonly LibrarySection[]
  toolkits: readonly Face[]
  place: string
  busy: boolean
  onPlace: (place: string) => void
  onChangeFolder: () => void
}) {
  const places = placesOf(sections)
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const way = pressed(e, 'rail.next') ? 1 : pressed(e, 'rail.previous') ? -1 : 0
    if (way === 0) return
    e.preventDefault()
    e.stopPropagation()
    const at = (places.indexOf(place) + way + places.length) % places.length
    onPlace(places[at]!)
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[at]?.focus()
  }
  const tab = (key: string) => ({ type: 'button' as const, className: 'shelf-place', role: 'tab', 'aria-selected': key === place, tabIndex: key === place ? 0 : -1, onClick: () => onPlace(key) })
  return (
    <div className="shelf-rail">
      <div className="shelf-rail-head">
        <h1>Shelf</h1>
        <p>What you keep to use again, in any project.</p>
      </div>
      <div className="shelf-places" role="tablist" aria-label="Places of the shelf" aria-orientation="vertical" onKeyDown={onKeyDown}>
        <button {...tab(SHELF_PLACE)}>
          Shelf {listing && <span className="shelf-count num">{listing.entries.length}</span>}
        </button>
        {sections.length > 0 && (
          <p className="shelf-places-label" role="presentation">
            Libraries of the toolkits
          </p>
        )}
        {sections.map((section) => (
          <button key={placeKey(section)} {...tab(placeKey(section))} aria-label={`${section.name} of ${section.toolkitName}`}>
            <ToolkitLogo name={section.toolkitName} icon={toolkits.find((one) => one.id === section.toolkit)?.icon} size={20} />
            <span className="shelf-place-name">{section.name}</span>
          </button>
        ))}
      </div>
      <div className="shelf-rail-foot">
        <p className="shelf-none">The shelf's folder</p>
        {listing && <p className="shelf-folder num selectable">{shownAt(listing.dir)}</p>}
        <button type="button" className="molda-button" disabled={busy} onClick={onChangeFolder}>
          Change folder
        </button>
      </div>
    </div>
  )
}

function ShelfRoomRow({ entry, face, chosen, onChoose }: { entry: ShelfRow; face: Face | undefined; chosen: boolean; onChoose: (id: string) => void }) {
  return (
    <li className="shelf-row" data-entry={entry.id} data-row={entry.id} role="option" aria-selected={chosen} tabIndex={chosen ? 0 : -1} onClick={() => onChoose(entry.id)}>
      <ShelfPicture entry={entry} face={face} />
      <span className="shelf-row-main">
        <span className="shelf-row-top">
          <b className="shelf-row-name">{entry.name}</b> <span className="shelf-row-id num">{entry.id}</span>
        </span>{' '}
        <span className="shelf-row-line">{entry.line}</span>
      </span>{' '}
      <span className="shelf-row-side">
        <span>
          {entry.kindName} of {entry.toolkitName}
        </span>{' '}
        <span className="num">v{entry.version}</span>
      </span>
    </li>
  )
}

function LibraryRoomRow({ section, entry, face, chosen, onChoose }: { section: LibrarySection; entry: LibraryRow; face: Face | undefined; chosen: boolean; onChoose: (id: string) => void }) {
  return (
    <li className="shelf-row" data-library-entry={entry.id} data-row={entry.id} role="option" aria-selected={chosen} tabIndex={chosen ? 0 : -1} onClick={() => onChoose(entry.id)}>
      <LibraryPicture section={section} entry={entry} face={face} />
      <span className="shelf-row-main">
        <span className="shelf-row-top">
          <b className="shelf-row-name">{entry.name}</b>
        </span>{' '}
        <span className="shelf-row-line">{entry.line}</span>
      </span>
    </li>
  )
}

/** What the room knows of the library on show. */
export interface LibraryShown {
  place: LibraryPlace
  found: Searching
  how: How
}

const UNSEARCHED: LibraryShown = { place: NEW_PLACE, found: { query: null, answer: null }, how: null }

export interface ShelfListProps {
  listing: ShelfListing | null
  toolkits?: readonly Face[]
  uses?: ShelfUses | null
  problem: string | null
  busy?: boolean
  /** Null until main has said. */
  sections: readonly LibrarySection[] | null
  /** The place on show. */
  place: string
  filter: Filter
  /** The entry of the shelf the person chose last. */
  chosen: string | null
  /** The entry the person is being asked about; null for none. */
  asking: string | null
  library?: LibraryShown
  onPlace: (place: string) => void
  onFilter: (filter: Filter) => void
  onChoose: (id: string) => void
  onAsk: (id: string | null) => void
  onRemove: (id: string) => void
  onChangeFolder: () => void
  onLibrary?: (change: Partial<LibraryPlace>) => void
}

export function ShelfList(props: ShelfListProps) {
  const { listing, toolkits = [], uses = null, problem, busy = false, filter, asking, library = UNSEARCHED } = props
  const sections = props.sections ?? []
  const section = placeAt(sections, props.place)
  const entries = listing?.entries ?? []
  const shown = entriesShown(entries, filter)
  const chosenId = chosenOf(shown.map((one) => one.id), props.chosen)
  const faceOf = (toolkit: string): Face | undefined => toolkits.find((one) => one.id === toolkit)
  const libraryEntry = listedBy(library.found).find((one) => one.id === library.place.chosen) ?? null
  return (
    <div className="shelf-room">
      <Rail
        listing={listing}
        sections={sections}
        toolkits={toolkits}
        place={section ? placeKey(section) : SHELF_PLACE}
        busy={busy}
        onPlace={props.onPlace}
        onChangeFolder={props.onChangeFolder}
      />
      <section
        className="shelf-middle"
        {...(section ? { 'aria-label': `Library ${section.name} of ${section.toolkitName}`, 'data-library': placeKey(section) } : { 'aria-label': 'Entries of the shelf' })}
      >
        <div className="shelf-tools">
          {section ? (
            <>
              {section.notReady === null && (
                <FilterField label={`Search ${section.name} of ${section.toolkitName}`} placeholder={`Search ${section.name}`} value={library.place.query} onChange={(query) => props.onLibrary?.({ query })} />
              )}
              <p className="shelf-none">Library of {section.toolkitName}. It comes with the toolkit; what you keep is on the shelf.</p>
            </>
          ) : (
            <ShelfFilter entries={entries} toolkits={toolkits} filter={filter} onFilter={props.onFilter} />
          )}
        </div>
        <div className="shelf-scroll">
          {problem !== null && (
            <p className="item-problem selectable" role="alert">
              {problem}
            </p>
          )}
          {section ? (
            <LibraryList
              section={section}
              place={library.place}
              found={library.found}
              onOpen={() => props.onLibrary?.({ opened: true })}
              row={(entry) => (
                <LibraryRoomRow key={entry.id} section={section} entry={entry} face={faceOf(section.toolkit)} chosen={entry.id === library.place.chosen} onChoose={(chosen) => props.onLibrary?.({ chosen })} />
              )}
            />
          ) : listing && entries.length === 0 ? (
            <p className="shelf-none shelf-nothing">Nothing is on the shelf yet. Ask Claude to put a folder of an item on it.</p>
          ) : listing && shown.length === 0 ? (
            <NoMatch filter={filter} onFilter={props.onFilter} />
          ) : (
            <ul className="shelf-rows" role="listbox" aria-label="Entries of the shelf">
              {shown.map((entry) => (
                <ShelfRoomRow key={entry.id} entry={entry} face={faceOf(entry.toolkit)} chosen={entry.id === chosenId} onChoose={props.onChoose} />
              ))}
            </ul>
          )}
        </div>
      </section>
      <aside className="shelf-pane" tabIndex={-1} aria-label="Chosen entry">
        {section ? (
          <LibraryPane section={section} entry={libraryEntry} face={faceOf(section.toolkit)} how={library.how} />
        ) : (
          <ShelfEntryPane
            entry={shown.find((one) => one.id === chosenId) ?? null}
            uses={uses}
            toolkits={toolkits}
            asking={asking !== null && asking === chosenId}
            onAsk={props.onAsk}
            onRemove={props.onRemove}
          />
        )}
      </aside>
    </div>
  )
}

export function ShelfRoom() {
  const { listing, problem, busy, ask } = useShelf(null)
  const toolkits = useToolkits((s) => s.list) ?? []
  const uses = useShelfUses(listing)
  const sections = useLibrarySections()
  const [place, setPlace] = useState(SHELF_PLACE)
  const [filter, setFilter] = useState(NO_FILTER)
  const [chosen, setChosen] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [libraries, setLibraries] = useState<Record<string, LibraryPlace>>({})

  const section = placeAt(sections, place)
  const here = section ? (libraries[place] ?? NEW_PLACE) : NEW_PLACE
  const found = useLibrarySearch(section?.toolkit ?? '', section?.id ?? '', section ? asked(section, here) : null)
  const listed = listedBy(found)
  const how = useDescribed(section?.toolkit ?? '', section?.id ?? '', section && listed.some((one) => one.id === here.chosen) ? here.chosen : null)

  const goTo = (to: string): void => {
    setPlace(to)
    setAsking(null)
  }
  const choose = (id: string): void => {
    setChosen(id)
    setAsking(null)
  }
  const inLibrary = (change: Partial<LibraryPlace>): void => setLibraries((all) => ({ ...all, [place]: { ...(all[place] ?? NEW_PLACE), ...change } }))

  const drawn = useRef<HTMLDivElement>(null)
  const shownIds = section ? listed.map((one) => one.id) : entriesShown(listing?.entries ?? [], filter).map((one) => one.id)
  const chosenId = section ? (shownIds.includes(here.chosen ?? '') ? here.chosen : null) : chosenOf(shownIds, chosen)
  // The room's keys are heard on the window: it is the page, and the focus may be on nothing in it.
  const hear = useRef<(e: globalThis.KeyboardEvent) => void>(() => {})
  hear.current = (e) => {
    const root = drawn.current
    if (!root || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return
    const spent = shelfKey(e, root, {
      places: placesOf(sections),
      onPlace: goTo,
      ids: shownIds,
      chosen: chosenId,
      onChoose: section ? (id) => inLibrary({ chosen: id }) : choose,
      enter: () => root.querySelector<HTMLElement>('.shelf-pane')?.focus(),
      ...(section ? {} : { remove: setAsking }),
      back: () => {
        if (!(e.target instanceof Node) || (e.target !== document.body && !root.contains(e.target))) return false
        const words = section ? here.query : filter.words
        if (words !== '') {
          if (section) inLibrary({ query: '' })
          else setFilter({ ...filter, words: '' })
          return true
        }
        const row = chosenId === null ? null : rowIn(root, chosenId)
        row?.focus()
        return row !== null
      }
    })
    if (spent) e.preventDefault()
  }
  useEffect(() => {
    const press = (e: globalThis.KeyboardEvent): void => hear.current(e)
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])

  return (
    <div ref={drawn} className="shelf-room-frame">
      <ShelfList
        listing={listing}
        toolkits={toolkits}
        uses={uses}
        problem={problem}
        busy={busy}
        sections={sections}
        place={place}
        filter={filter}
        chosen={chosen}
        asking={asking}
        library={{ place: here, found, how }}
        onPlace={goTo}
        onFilter={(next) => {
          setFilter(next)
          setAsking(null)
        }}
        onChoose={choose}
        onAsk={setAsking}
        onRemove={(id) => {
          // Its row and its button go with it.
          drawn.current?.querySelector<HTMLElement>(FILTER)?.focus()
          ask(() => window.molda.shelf.remove(id))
        }}
        onChangeFolder={() => ask(() => window.molda.shelf.changeFolder())}
        onLibrary={inLibrary}
      />
    </div>
  )
}
