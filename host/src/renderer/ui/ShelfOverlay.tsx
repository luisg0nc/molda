// The shelf as it opens from the bar in a project: a drawer over the chat, with its own size, that scrolls inside
// itself. The shelf and each library are places apart. A row of the shelf has one "Put into…", which opens the items it
// goes into, and says which items hold a copy; a library's row has "Use in…". The chosen row opens in place. The
// person's press is their yes.

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hint } from '../../shared/keys'
import type { LibraryRow, LibrarySection } from '../../shared/library'
import { lostChangesWords, type ShelfRow, type ShelfUseResult, type ShelfUses } from '../../shared/shelf'
import { useItems } from '../state/items'
import { useLibrarySearch, useLibrarySections } from '../state/library'
import { useShelf, useShelfUses } from '../state/shelf'
import { useToolkits } from '../state/toolkits'
import { Confirm } from './Confirm'
import { Tabs } from './kit/Tabs'
import { Popover } from './Popover'
import { ToolkitLogo } from './ToolkitLogo'
import { useMenu } from './useMenu'
import { FILTER, shelfKey } from './shelf/keys'
import { asked, type How, LibraryEntryWords, LibraryList, type LibraryPlace, listedBy, NEW_PLACE, useDescribed, UseItems, useInBox } from './shelf/libraries'
import { type Face, LibraryPicture, ShelfPicture } from './shelf/pictures'
import { chosenOf, entriesShown, heldIds, heldLine, NO_FILTER, offeredIn, placeAt, placeKey, placesOf, SHELF_PLACE } from './shelf/rules'
import { FilterField, NoMatch, ShelfEntryWords, ShelfFilter, UsedIn } from './shelf/words'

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

/** What "Put into…" of a row opens: each item the entry goes into, with what a press would do there. */
export function PutItems({ entry, busy, onUse }: { entry: ShelfRow; busy: boolean; onUse: (item: string) => void }) {
  return (
    <>
      {entry.items.map(({ item, has }) => {
        const label = has === null ? `Put into ${item}` : has < entry.version ? `Update ${item}` : `${item} has v${has} already`
        return (
          <button
            key={item}
            type="button"
            className="menu-item shelf-menu-item"
            role="menuitem"
            aria-label={label}
            disabled={busy || (has !== null && has >= entry.version)}
            onClick={() => onUse(item)}
          >
            {has === null ? (
              <span>
                <b>Put into</b> {item}
              </span>
            ) : has < entry.version ? (
              <>
                <span>
                  <b>Update</b> {item}
                </span>
                <span className="shelf-older num">
                  v{has} to v{entry.version}
                </span>
              </>
            ) : (
              <>
                <span>{item}</span>
                <span>has v{has} already</span>
              </>
            )}
          </button>
        )
      })}
    </>
  )
}

/** What stands from a row's button: a menu, put away by Escape, Tab and a press beside it. */
function RowMenu({ label, anchor, ready, onClose, children }: { label: string; anchor: HTMLElement | null; /** Changes as what can be chosen does. */ ready: unknown; onClose: () => void; children: ReactNode }) {
  const { shown, button, menu, onKeyDown } = useMenu(ready, true)
  button.current = anchor as HTMLButtonElement | null
  // Not in the menu's own first draw: the popover is still hidden then, to be placed, where nothing takes the focus.
  useEffect(() => menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true }), [ready])
  useEffect(() => {
    if (!shown) onClose()
  }, [shown])
  return (
    <Popover className="shelf-menu" role="presentation" anchor={anchor} width={300} onClose={onClose}>
      <div ref={menu} className="shelf-menu-list" role="menu" aria-label={label} onKeyDown={onKeyDown}>
        {children}
      </div>
    </Popover>
  )
}

const putButtonOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-put="${CSS.escape(id)}"]`)

/** The button of a row that opens its menu. */
function PutButton({ id, name, words, open, onPress }: { id: string; name: string; words: string; open: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      className="molda-button shelf-put"
      data-put={id}
      aria-description={name}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation()
        onPress()
      }}
    >
      {words}
    </button>
  )
}

export function DrawerRows({ entries, chosen, toolkits, uses, menu, busy = false, onChoose, onPut, onShut = onPut, onUse = () => {} }: {
  entries: readonly ShelfRow[]
  chosen: string | null
  toolkits: readonly Face[]
  uses: ShelfUses | null
  /** The entry whose "Put into…" is open. */
  menu: string | null
  busy?: boolean
  onChoose: (id: string) => void
  /** Opens or shuts an entry's menu. */
  onPut: (id: string) => void
  /** The menu of an entry put itself away. */
  onShut?: (id: string) => void
  onUse?: (entry: ShelfRow, item: string) => void
}) {
  return (
    <ul className="shelf-rows" aria-label="Entries of the shelf">
      {entries.map((entry) => {
        const open = entry.id === chosen
        const held = heldLine(entry)
        const face = toolkits.find((one) => one.id === entry.toolkit)
        const used = uses?.[entry.id]
        return (
          <li key={entry.id} className="shelf-row shelf-row-drawer" data-entry={entry.id} data-chosen={open ? '' : undefined}>
            <button type="button" className="shelf-row-choose" data-row={entry.id} aria-expanded={open} onClick={() => onChoose(entry.id)}>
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
            <PutButton id={entry.id} name={entry.name} words="Put into…" open={menu === entry.id} onPress={() => onPut(entry.id)} />
            {open && (
              <div className="shelf-open">
                <ShelfPicture entry={entry} face={face} large />
                <ShelfEntryWords entry={entry} />
                {used && <UsedIn uses={used} version={entry.version} />}
              </div>
            )}
            {menu === entry.id && (
              <RowMenu label={`Put ${entry.name} into`} anchor={putButtonOf(entry.id)} ready={busy} onClose={() => onShut(entry.id)}>
                <PutItems entry={entry} busy={busy} onUse={(item) => onUse(entry, item)} />
              </RowMenu>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function DrawerLibraryRow({ section, entry, face, chosen, menu, how, items, problem, onChoose, onMenu, onShut, onUse }: {
  section: LibrarySection
  entry: LibraryRow
  face: Face | undefined
  chosen: boolean
  menu: boolean
  how: How
  items: ReadonlyArray<{ id: string }>
  problem: string | null
  onChoose: () => void
  onMenu: () => void
  onShut: () => void
  onUse: (item: string) => void
}) {
  return (
    <li className="shelf-row shelf-row-drawer" data-library-entry={entry.id} data-chosen={chosen ? '' : undefined}>
      <button type="button" className="shelf-row-choose" data-row={entry.id} aria-expanded={chosen} onClick={onChoose}>
        <LibraryPicture section={section} entry={entry} face={face} />
        <span className="shelf-row-main">
          <span className="shelf-row-top">
            <b className="shelf-row-name">{entry.name}</b>
          </span>{' '}
          <span className="shelf-row-line">{entry.line}</span>
        </span>
      </button>
      <PutButton id={entry.id} name={entry.name} words="Use in…" open={menu} onPress={onMenu} />
      {chosen && (
        <div className="shelf-open">
          <LibraryPicture section={section} entry={entry} face={face} large />
          <LibraryEntryWords entry={entry} how={how} />
        </div>
      )}
      {menu && (
        <RowMenu label={`Use ${entry.name} in`} anchor={putButtonOf(entry.id)} ready={how === null || how === 'asking' ? 'asking' : how.ok} onClose={onShut}>
          <UseItems how={how} items={items} problem={problem} onUse={onUse} />
        </RowMenu>
      )}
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
  const [menu, setMenu] = useState<string | null>(null)
  const [replace, setReplace] = useState<ReplaceAsked | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [useProblem, setUseProblem] = useState<string | null>(null)
  const drawn = useRef<HTMLDivElement>(null)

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

  const inLibrary = (change: Partial<LibraryPlace>): void => setLibraries((all) => ({ ...all, [place]: { ...(all[place] ?? NEW_PLACE), ...change } }))
  const goTo = (to: string): void => {
    setPlace(to)
    setMenu(null)
    setSaid(null)
  }
  const choose = (id: string): void => {
    if (id !== chosen) {
      setMenu(null)
      setUseProblem(null)
    }
    if (section) inLibrary({ chosen: id })
    else setWanted(id)
  }
  const openMenu = (id: string): void => {
    setUseProblem(null)
    setMenu((was) => (was === id ? null : id))
    if (section) inLibrary({ chosen: id })
    else setWanted(id)
  }
  const shut = (id: string): void => setMenu((was) => (was === id ? null : was))
  const put = (entry: string, version: number, item: string, replaced?: number): void => {
    const from = putButtonOf(entry)
    setMenu(null)
    setSaid(null)
    from?.focus({ preventScroll: true })
    ask(async () => {
      const question = await useOrAsk((...args) => window.molda.shelf.use(projectId, ...args), entry, item, from, replaced)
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
      enter: openMenu,
      back: () => {
        const words = section ? here.query : filter.words
        if (menu !== null) setMenu(null)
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
    <div ref={drawn} className="shelf-drawer" role="dialog" aria-modal="true" aria-label="Shelf" tabIndex={-1} onKeyDown={onKeyDown}>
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
                  menu={menu === entry.id}
                  how={entry.id === chosen ? how : null}
                  items={(items ?? []).filter((item) => item.toolkit === section.toolkit)}
                  problem={useProblem}
                  onChoose={() => choose(entry.id)}
                  onMenu={() => openMenu(entry.id)}
                  onShut={() => shut(entry.id)}
                  onUse={(item) => useIn(section, entry, item)}
                />
              )}
            />
          ) : listing && offered.length === 0 ? (
            <p className="shelf-none shelf-nothing">Nothing on the shelf goes into an item of this project.</p>
          ) : listing && shown.length === 0 ? (
            <NoMatch filter={filter} onFilter={setFilter} />
          ) : (
            <DrawerRows entries={shown} chosen={chosen} toolkits={toolkits} uses={uses} menu={menu} busy={busy} onChoose={choose} onPut={openMenu} onShut={shut} onUse={(entry, item) => put(entry.id, entry.version, item)} />
          )}
        </div>
      </section>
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
            put(replace.entry, replace.version, replace.item, replace.version)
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
