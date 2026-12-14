// The shelf as it opens from the bar in a project: a drawer over the chat, with its own size, that scrolls inside
// itself. The shelf and each library are places apart. A row says which items hold a copy; the chosen entry opens as a
// leaf beside the drawer, to its left, over the page, with the project's items as buttons: one press each is the
// person's yes.

import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hint } from '../state/keys'
import type { LibraryRow, LibrarySection } from '../../shared/library'
import { lostChangesWords, type ShelfRow, type ShelfUseResult } from '../../shared/shelf'
import { useItems } from '../state/items'
import { useLibrarySearch, useLibrarySections } from '../state/library'
import { useShelf, useShelfUses } from '../state/shelf'
import { useToolkits } from '../state/toolkits'
import { Confirm } from './Confirm'
import { Tabs } from './kit/Tabs'
import { ToolkitLogo } from './ToolkitLogo'
import { FILTER, rowIn, shelfKey } from './shelf/keys'
import { ShelfLeaf } from './shelf/Leaf'
import { asked, LibraryLeaf, LibraryList, type LibraryPlace, listedBy, NEW_PLACE, useDescribed, UseItems, useInBox } from './shelf/libraries'
import { type Face, LibraryPicture, ShelfPicture } from './shelf/pictures'
import { chosenOf, entriesShown, heldIds, heldLine, NO_FILTER, offeredIn, placeAt, placeKey, placesOf, SHELF_PLACE } from './shelf/rules'
import { FilterField, NoMatch, ShelfFilter } from './shelf/words'

/** What the person is asked about: a copy that `shelf:use` did not write over because it has changes of its own. */
export interface ReplaceAsked {
  entry: string
  item: string
  folder: string
  version: number
  /** The row's button, which the question stands from. */
  anchor: HTMLElement | null
}

/** Uses the entry; where the copy has changes of its own, what to ask the person, and nothing is written. Other refusals throw. */
export async function useOrAsk(
  use: (entry: string, item: string, replace?: number) => Promise<ShelfUseResult>,
  entry: string,
  item: string,
  anchor: HTMLElement | null,
  /** The version the person's yes was to, after the question. */
  replace?: number
): Promise<ReplaceAsked | null> {
  const result = await (replace === undefined ? use(entry, item) : use(entry, item, replace))
  return result.used ? null : { entry, item, anchor, ...result.changes }
}

/** The question: says the copy's changes will be lost and what it becomes. Not replacing is the one Escape presses. */
export function ShelfReplaceQuestion({ asked, onAccept, onCancel }: { asked: ReplaceAsked; onAccept: () => void; onCancel: () => void }) {
  return (
    <Confirm label={`Replace ${asked.folder}?`} accept="Replace" cancel="Keep my changes" anchor={asked.anchor} onAccept={onAccept} onCancel={onCancel}>
      {lostChangesWords(asked.folder, asked.version)}
    </Confirm>
  )
}

/** What a shelf entry's leaf offers: each item it goes into, one press each, with what the press would do there. */
export function PutButtons({ entry, busy, onUse }: { entry: ShelfRow; busy: boolean; onUse: (item: string, button: HTMLElement) => void }) {
  return (
    <div className="shelf-put" role="group" aria-label={`Put ${entry.name} into`}>
      <span className="shelf-put-label" aria-hidden="true">
        Put into
      </span>
      {entry.items.map(({ item, has }) => {
        const held = has !== null && has >= entry.version
        const update = has !== null && has < entry.version
        const label = has === null ? `Put into ${item}` : update ? `Update ${item}` : `${item} has v${has} already`
        return (
          <button
            key={item}
            type="button"
            className="molda-button shelf-put-item"
            data-put-item={item}
            data-update={update ? '' : undefined}
            data-has={held ? '' : undefined}
            aria-label={label}
            disabled={busy || held}
            onClick={(e) => onUse(item, e.currentTarget)}
          >
            {has === null ? (
              <>
                <b>Put into</b> <span className="num">{item}</span>
              </>
            ) : update ? (
              <>
                <b>Update</b> <span className="num">{item}</span> <span className="num shelf-put-from">v{has} to v{entry.version}</span>
              </>
            ) : (
              <>
                <span className="num">{item}</span> has v{has}
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** The id of the leaf's section, which the chosen row's button points at. */
const LEAF = 'shelf-leaf'

export function DrawerRows({ entries, chosen, open, toolkits, onChoose }: {
  entries: readonly ShelfRow[]
  chosen: string | null
  /** The chosen entry's leaf is open. */
  open: boolean
  toolkits: readonly Face[]
  onChoose: (id: string) => void
}) {
  return (
    <ul className="shelf-rows" aria-label="Entries of the shelf">
      {entries.map((entry) => {
        const here = entry.id === chosen
        const held = heldLine(entry)
        const face = toolkits.find((one) => one.id === entry.toolkit)
        return (
          <li key={entry.id} className="shelf-row shelf-row-drawer" data-entry={entry.id} data-chosen={here ? '' : undefined}>
            <button type="button" className="shelf-row-choose" data-row={entry.id} aria-expanded={here && open} aria-controls={here && open ? LEAF : undefined} onClick={() => onChoose(entry.id)}>
              <ShelfPicture entry={entry} face={face} />
              <span className="shelf-row-main">
                <span className="shelf-row-top">
                  <b className="shelf-row-name">{entry.name}</b> <span className="num">v{entry.version}</span>
                </span>{' '}
                {held ? (
                  <span className="shelf-row-line shelf-held" data-older={held.older ? '' : undefined}>
                    {held.words}
                  </span>
                ) : (
                  <span className="shelf-row-line">
                    <span className="num">{entry.id}</span> {entry.line}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function DrawerLibraryRow({ section, entry, face, chosen, open, onChoose }: {
  section: LibrarySection
  entry: LibraryRow
  face: Face | undefined
  chosen: boolean
  open: boolean
  onChoose: () => void
}) {
  return (
    <li className="shelf-row shelf-row-drawer" data-library-entry={entry.id} data-chosen={chosen ? '' : undefined}>
      <button type="button" className="shelf-row-choose" data-row={entry.id} aria-expanded={chosen && open} aria-controls={chosen && open ? LEAF : undefined} onClick={onChoose}>
        <LibraryPicture section={section} entry={entry} face={face} />
        <span className="shelf-row-main">
          <span className="shelf-row-top">
            <b className="shelf-row-name">{entry.name}</b>
          </span>{' '}
          <span className="shelf-row-line">{entry.line}</span>
        </span>
      </button>
    </li>
  )
}

export function ShelfOverlay({ projectId, anchor, onClose }: { projectId: string; anchor: HTMLElement | null; onClose: () => void }) {
  const { listing, problem, busy, ask } = useShelf(projectId)
  const uses = useShelfUses(listing)
  const toolkits = useToolkits((s) => s.list) ?? []
  const items = useItems((s) => s.list)
  const sections = useLibrarySections()
  const [place, setPlace] = useState(SHELF_PLACE)
  const [filter, setFilter] = useState(NO_FILTER)
  const [wanted, setWanted] = useState<string | null>(null)
  const [libraries, setLibraries] = useState<Record<string, LibraryPlace>>({})
  // The chosen entry's leaf is put away, until another entry is chosen.
  const [folded, setFolded] = useState(false)
  const [replace, setReplace] = useState<ReplaceAsked | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [useProblem, setUseProblem] = useState<string | null>(null)
  const drawn = useRef<HTMLDivElement>(null)
  // The button of a put, which keeps the focus in the leaf while it can be pressed.
  const kept = useRef<HTMLElement | null>(null)

  const offered = offeredIn(listing?.entries ?? [])
  // What the project held a copy of when the shelf was opened comes first, and stays where it is after a put.
  const first = useRef<Set<string> | null>(null)
  if (listing && !first.current) first.current = heldIds(offered)
  const shown = entriesShown(offered, filter, first.current ?? new Set())

  const section = placeAt(sections, place)
  const here = section ? (libraries[place] ?? NEW_PLACE) : NEW_PLACE
  const found = useLibrarySearch(section?.toolkit ?? '', section?.id ?? '', section ? asked(section, here) : null)
  const listed = listedBy(found)
  const ids = section ? listed.map((one) => one.id) : shown.map((one) => one.id)
  const chosen = section ? (ids.includes(here.chosen ?? '') ? here.chosen : null) : chosenOf(ids, wanted)
  const how = useDescribed(section?.toolkit ?? '', section?.id ?? '', section ? chosen : null)
  const libraryEntry = section ? (listed.find((one) => one.id === chosen) ?? null) : null
  const shelfEntry = section ? null : (shown.find((one) => one.id === chosen) ?? null)
  const open = !folded && (libraryEntry !== null || shelfEntry !== null)

  const inLibrary = (change: Partial<LibraryPlace>): void => setLibraries((all) => ({ ...all, [place]: { ...(all[place] ?? NEW_PLACE), ...change } }))
  const goTo = (to: string): void => {
    setPlace(to)
    setSaid(null)
    setUseProblem(null)
  }
  const choose = (id: string): void => {
    if (id !== chosen) setUseProblem(null)
    setFolded(false)
    if (section) inLibrary({ chosen: id })
    else setWanted(id)
  }
  const leaf = (): HTMLElement | null => drawn.current?.querySelector<HTMLElement>(`#${LEAF}`) ?? null
  /** Puts the leaf away, and the focus on the row it stood for. */
  const fold = (): void => {
    if (chosen !== null && drawn.current) rowIn(drawn.current, chosen)?.focus({ preventScroll: true })
    setFolded(true)
  }
  const put = (entry: string, version: number, item: string, button: HTMLElement | null, replaced?: number): void => {
    setSaid(null)
    // Busy, every button is off, the pressed one too: the leaf holds the focus until the button can be pressed again.
    leaf()?.focus({ preventScroll: true })
    kept.current = button
    ask(async () => {
      const question = await useOrAsk((...args) => window.molda.shelf.use(projectId, ...args), entry, item, button, replaced)
      setReplace(question)
      if (!question) setSaid(`Put ${entry} v${version} into ${item}.`)
    })
  }
  const useIn = (of: LibrarySection, entry: LibraryRow, item: string): void => {
    if (how === null || how === 'asking' || !how.ok) return
    // In the press itself: the box takes it only while the person presses.
    const refused = useInBox({ item, entry, library: of.name, toolkit: of.toolkitName, use: how.use })
    setUseProblem(refused)
    // It wrote into the chat's box, which the drawer covers.
    if (refused === null) onClose()
  }

  // After a put the focus stays in the leaf: on the button while it can still be pressed, else on the leaf. Busy, every
  // button is off and the focus is lost for a while; a question has the focus itself.
  useEffect(() => {
    const button = kept.current
    if (!button || busy || replace) return
    const active = document.activeElement
    const off = button instanceof HTMLButtonElement && button.disabled
    if (button.isConnected && !off) {
      if (active === null || active === document.body || active === leaf()) button.focus({ preventScroll: true })
      else if (active !== button) kept.current = null
      return
    }
    kept.current = null
    if (active === null || active === document.body || active === button) leaf()?.focus({ preventScroll: true })
  })

  // The focus comes into the filter as it opens, and goes back to the button that opened it if it was still in here.
  useEffect(() => {
    const self = drawn.current!
    self.querySelector<HTMLElement>(FILTER)?.focus()
    return () => {
      const now = document.activeElement
      if ((now === null || now === document.body || self.contains(now)) && anchor?.isConnected) anchor.focus({ preventScroll: true })
    }
  }, [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented) return
    const spent = shelfKey(e, drawn.current!, {
      places: placesOf(sections),
      onPlace: goTo,
      ids,
      chosen,
      onChoose: choose,
      enter: () => {
        // The press has chosen it, and with it the leaf is there: the first button that can be pressed has the focus.
        const there = leaf()
        ;(there?.querySelector<HTMLElement>('.shelf-leaf-act button:not(:disabled)') ?? there)?.focus({ preventScroll: true })
      },
      back: () => {
        const words = section ? here.query : filter.words
        if (chosen !== null && leaf()?.contains(document.activeElement)) rowIn(drawn.current!, chosen)?.focus({ preventScroll: true })
        else if (words !== '') {
          if (section) inLibrary({ query: '' })
          else setFilter({ ...filter, words: '' })
          drawn.current?.querySelector<HTMLElement>(FILTER)?.focus()
        } else onClose()
        return true
      }
    })
    if (!spent) return
    // Its Escape is its own: not the chat's stop, nor a view's leave.
    e.preventDefault()
    e.stopPropagation()
  }

  const tabs = [
    {
      id: SHELF_PLACE,
      name: (
        <>
          Shelf <span className="shelf-count num">{offered.length}</span>
        </>
      )
    },
    ...(sections ?? []).map((one) => ({
      id: placeKey(one),
      name: (
        <>
          <ToolkitLogo name={one.toolkitName} icon={toolkits.find((face) => face.id === one.toolkit)?.icon} size={16} />
          {one.name}
          <span className="shelf-spoken"> of {one.toolkitName}</span>
        </>
      )
    }))
  ]

  return createPortal(
    <div
      ref={drawn}
      className="shelf-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Shelf"
      tabIndex={-1}
      data-leaf={open ? '' : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={() => (kept.current = null)}
    >
      <header className="shelf-drawer-head">
        <Tabs className="shelf-drawer-tabs" label="Places of the shelf" tabs={tabs} current={section ? place : SHELF_PLACE} onSelect={goTo} />
        <button type="button" className="molda-button molda-button-quiet" title={`Close (${hint('shelf.open')})`} onClick={onClose}>
          Close
        </button>
      </header>
      <section
        className="shelf-middle"
        {...(section ? { 'aria-label': `Library ${section.name} of ${section.toolkitName}`, 'data-library': placeKey(section) } : { 'aria-label': 'On the shelf' })}
      >
        <div className="shelf-tools">
          {section ? (
            <>
              {section.notReady === null && (
                <FilterField label={`Search ${section.name} of ${section.toolkitName}`} placeholder={`Search ${section.name}`} value={here.query} onChange={(query) => inLibrary({ query })} />
              )}
              <p className="shelf-none">Library of {section.toolkitName}</p>
            </>
          ) : (
            <ShelfFilter entries={offered} toolkits={toolkits} filter={filter} onFilter={setFilter} />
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
              options={false}
              section={section}
              place={here}
              found={found}
              onOpen={() => inLibrary({ opened: true })}
              row={(entry) => (
                <DrawerLibraryRow
                  key={entry.id}
                  section={section}
                  entry={entry}
                  face={toolkits.find((one) => one.id === section.toolkit)}
                  chosen={entry.id === chosen}
                  open={open}
                  onChoose={() => choose(entry.id)}
                />
              )}
            />
          ) : listing && offered.length === 0 ? (
            <p className="shelf-none shelf-nothing">Nothing on the shelf goes into an item of this project.</p>
          ) : listing && shown.length === 0 ? (
            <NoMatch filter={filter} onFilter={setFilter} />
          ) : (
            <DrawerRows entries={shown} chosen={chosen} open={open} toolkits={toolkits} onChoose={choose} />
          )}
        </div>
      </section>
      {open && section && libraryEntry && (
        <LibraryLeaf
          key={libraryEntry.id}
          domId={LEAF}
          section={section}
          entry={libraryEntry}
          face={toolkits.find((one) => one.id === section.toolkit)}
          how={how}
          onFold={fold}
          actions={<UseItems name={libraryEntry.name} how={how} items={(items ?? []).filter((item) => item.toolkit === section.toolkit)} problem={useProblem} onUse={(item) => useIn(section, libraryEntry, item)} />}
        />
      )}
      {open && !section && shelfEntry && (
        <ShelfLeaf
          key={shelfEntry.id}
          domId={LEAF}
          entry={shelfEntry}
          face={toolkits.find((one) => one.id === shelfEntry.toolkit)}
          uses={uses}
          onFold={fold}
          actions={<PutButtons entry={shelfEntry} busy={busy} onUse={(item, button) => put(shelfEntry.id, shelfEntry.version, item, button)} />}
        />
      )}
      <footer className="shelf-status">
        <span aria-live="polite">{said ?? (section ? `Library of ${section.toolkitName}` : 'Entries with a copy in this project come first')}</span>
        {!section && listing && (
          <span className="num">
            {shown.length} of {offered.length} entries
          </span>
        )}
      </footer>
      {replace && (
        <ShelfReplaceQuestion
          key={`${replace.entry} ${replace.item}`}
          asked={replace}
          onAccept={() => {
            setReplace(null)
            put(replace.entry, replace.version, replace.item, replace.anchor, replace.version)
          }}
          onCancel={() => {
            setReplace(null)
            setSaid('Nothing was written.')
          }}
        />
      )}
    </div>,
    document.body
  )
}
