// The Map's board, on the pegboard: a card for each item, a tag for each link, the cables and lines between them, all
// where `ranks.ts` lays them, and the ghost card, "New item". In the page the cards are listed by column then down, then
// what is joined to nothing, the ghost card, and the tags by column then down, which is the order the Tab key takes.
//
// What is made and joined here: an item from the ghost card's form; a link by a drag from a card's handle to another
// card, or by "Link to…", which is made once its words are typed on the tag that hangs for it; a link's words, edited
// on its tag; and from a card's menu, "Remove item". What stands from a card or a tag is drawn after the board, which is
// transformed and clips.

import type { EntryScope } from '@molda/sdk'
import { type CSSProperties, Fragment, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { Entry } from '../../../shared/brief'
import type { BuildSummary } from '../../../shared/compare'
import type { ItemRemovalCounts } from '../../../shared/itemRemoval'
import type { ItemSpec, ItemState, MakeableKind } from '../../../shared/items'
import { hint } from '../../../shared/keys'
import type { LinkState } from '../../../shared/links'
import type { Builds } from '../../state/builds'
import { appliesOf, questionsOn } from '../brief/applies'
import { hang } from '../hang'
import { reason } from '../reason'
import { RemovalQuestion } from '../RemoveItem'
import { type BoardAt, boardKey } from './boardKeys'
import { type CardAct, CardMenu, type LinkAct, LinkMenu } from './CardMenu'
import { centre, type Point } from './geometry'
import { Dots } from './Dots'
import { ItemCard } from './ItemCard'
import { litBy, type Target } from './lighting'
import { LinkFinderCard } from './LinkFinder'
import { dragWords, livePath, worldPoint } from './linking'
import { LinkTag } from './LinkTag'
import { LinkWords } from './LinkWords'
import { type NewItemDraft, NewItemCard, NO_DRAFT } from './NewItemForm'
import { LOOSE_HEADING } from './ranks'
import { useLinkDrag } from './useLinkDrag'
import { useMapLayout } from './useMapLayout'
import { takesKeys, useSurface } from './useSurface'
import { FAR_UNDER, FARTHER_UNDER, pitchAt, type View } from './view'
import { Wires } from './Wires'

/** The card or tag an element is on. A tag's menu button is part of it. */
function targetOf(on: EventTarget | null): Target | null {
  const box = on instanceof Element ? on.closest<HTMLElement>('.map-item, .map-link, .map-link-menu') : null
  if (!box) return null
  return box.dataset.item !== undefined ? { item: box.dataset.item } : { link: box.dataset.link! }
}

/** What of the board an element is on, for the keys of making and joining; null for a field of a tag and for the rest. */
function placeOf(on: Element, board: Element | null): BoardAt | null {
  if (on === board) return 'board'
  if (on.closest('li.map-item, .map-ghost')) return 'card'
  return on.closest('button.map-link') ? 'tag' : null
}

/** The board's accessible name, which says its keys. */
export const BOARD_NAME = `The board. Plus and minus zoom, 1 fits all, 0 is 100 %, arrows move. ${hint('board.new')} makes an item; on a card, ${hint('board.link')} links it, ${hint('board.rebuild')} rebuilds it and ${hint('board.menu')} opens its menu; on a link, ${hint('board.words')} edits its words.`

/** A link the person is typing the words of, which is not made yet. */
interface Pending {
  /** One after another, whatever items they join. */
  n: number
  a: string
  b: string
  /** The id main gave it, once its words are written. */
  made?: string
  /** The focus goes to its tag then: a key made it. */
  focus?: boolean
}

/** It hangs on the board as a link would, so that its tag and its cables have a place. */
const hanging = ({ a, b }: Pending): LinkState =>({ id: `${a}-${b}:new`, a, b, says: '', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' })

export interface MapBoardProps {
  projectId: string
  items: readonly ItemState[]
  links: LinkState[]
  entries: Entry[]
  /** The version of each picture main has told of, by item id. */
  pictures: Readonly<Record<string, string>>
  /** Of the items that are built. */
  builds: Builds
  onOpen: (view: string) => void
  /** The person asked for the entries on an item or a link. */
  onEntries: (scope: EntryScope) => void
  onRebuild: (itemId: string) => void
  loadBuilds: (itemId: string) => Promise<BuildSummary[]>
  onCompare: (itemId: string, from: number, to: number) => void
  /** The kinds a new item can be made of. With none, there is no ghost card. */
  kinds: readonly MakeableKind[]
  making: boolean
  /** Why the last item was not made, or the list not read. */
  problem: string | null
  /** Answers whether it was made. */
  onCreate: (spec: ItemSpec) => Promise<boolean>
  /** It rejects with why. */
  onAddLink: (link: { a: string; b: string; says: string }) => Promise<LinkState>
  /** It rejects with why. */
  onEditLink: (linkId: string, says: string) => unknown
  /** The zoom kept for this project on this computer; undefined while none is. */
  zoom?: number
  /** The person changed the zoom. */
  onZoom?: (zoom: number) => void
}

/** What stands from a card or a tag: one thing at a time. */
type Open =
  | { what: 'menu' | 'finder'; item: string; anchor: HTMLElement }
  | { what: 'removal'; item: string; anchor: HTMLElement; counts: ItemRemovalCounts }
  | { what: 'tagMenu'; link: string; anchor: HTMLElement }
  | { what: 'new' }

export function MapBoard({ projectId, items, links, entries, pictures, builds, onOpen, onEntries, onRebuild, loadBuilds, onCompare, kinds, making, problem, onCreate, onAddLink, onEditLink, zoom, onZoom }: MapBoardProps) {
  const board = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLButtonElement>(null)
  /** Null until the board's room has been measured. */
  const [view, setView] = useState<View | null>(null)
  const scale = view?.zoom ?? zoom ?? 1
  const [pending, setPending] = useState<Pending | null>(null)
  const pendings = useRef(0)
  /** What main answered to the words of a pending link, by its number. */
  const answered = useRef<{ n: number; id: string } | null>(null)
  const has = (id: string): boolean => items.some((one) => one.id === id)
  /** The pending link while it hangs: both its items are here, and the link it became is not yet. */
  const trying = pending && has(pending.a) && has(pending.b) && !links.some((one) => one.id === pending.made) ? hanging(pending) : null
  /** What hangs on the board: the links, and the one being made. */
  const wired = trying ? [...links, trying] : links
  const { layout, short } = useMapLayout(world, projectId, { items, links: wired.map((link) => ({ ...link, joined: link.state === 'ok' })), ghost: kinds.length > 0, trying: trying !== null }, scale < FAR_UNDER)
  const first = layout.cards[layout.order.ranked[0] ?? layout.order.loose[0] ?? ''] ?? layout.ghost ?? undefined
  const surface = useSurface({ board, view, setView, bounds: layout.bounds, head: first && centre(first), kept: zoom, onZoom: (to) => onZoom?.(to) })
  const hung = items.length > 0
  /** The card or tag under the pointer, and the one the keys are on: the pointer's is lit while there is one. */
  const [pointed, setPointed] = useState<Target | null>(null)
  const [keyed, setKeyed] = useState<Target | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  /** The new item as it was chosen and typed, kept while its form is put away. */
  const [draft, setDraft] = useState<NewItemDraft>(NO_DRAFT)
  /** The link whose words are being edited on its tag. */
  const [editing, setEditing] = useState<string | null>(null)
  /** Why main did not remove an item. */
  const [refused, setRefused] = useState<string | null>(null)
  /** Where the focus goes once it is drawn: a link's tag, or an item's name where a link was dropped. */
  const [backTo, setBackTo] = useState<{ link: string } | { item: string } | null>(null)

  const cardOf = (id: string): HTMLElement | null => world.current?.querySelector<HTMLElement>(`li.map-item[data-item="${CSS.escape(id)}"]`) ?? null
  const nameOf = (id: string): HTMLElement | null => cardOf(id)?.querySelector<HTMLElement>('.item-open') ?? null

  const openForm = (): void => {
    // The keys go to the ghost card first, which brings it into sight, and back to it when the form goes.
    ghost.current?.focus()
    setRefused(null)
    setOpen({ what: 'new' })
  }
  const openFinder = (item: string): void => {
    const anchor = cardOf(item)
    setRefused(null)
    if (anchor && items.length > 1) setOpen({ what: 'finder', item, anchor })
  }
  const openMenu = (item: string, anchor: HTMLElement): void => {
    setRefused(null)
    setOpen({ what: 'menu', item, anchor })
  }
  /** A tag hangs for a link from one to the other, whose words make it. */
  const link = (a: string, b: string): void => {
    setRefused(null)
    setEditing(null)
    setPending({ n: ++pendings.current, a, b })
  }
  const openTagMenu = (linkId: string, anchor: HTMLElement): void => {
    setRefused(null)
    setOpen({ what: 'tagMenu', link: linkId, anchor })
  }
  const editWords = (linkId: string): void => {
    setOpen(null)
    setEditing(linkId)
  }
  const chosenOfLink = (linkId: string, act: LinkAct): void => {
    if (act === 'words') return editWords(linkId)
    setOpen(null)
    onEntries({ on: 'link', link: linkId })
  }
  /** The words of the pending link `n`, which make it. */
  const make = ({ n, a, b }: Pending, says: string): Promise<void> =>
    onAddLink({ a, b, says }).then((made) => {
      answered.current = { n, id: made.id }
    })
  /** The field of the pending link `n` is done with; one with nothing written takes its tag with it. */
  const ended = ({ n, a }: Pending, byKeys: boolean, kept: boolean): void => {
    const made = kept && answered.current?.n === n ? answered.current.id : undefined
    // One that another has taken the place of says nothing of the other.
    setPending((now) => (now?.n !== n ? now : made === undefined ? null : { ...now, made, focus: byKeys }))
    if (!kept && byKeys) setBackTo({ item: a })
  }
  const askRemoval = (item: string): void => {
    const anchor = cardOf(item)
    if (!anchor) return
    window.molda.items.removal(projectId, item).then(
      (counts) => setOpen({ what: 'removal', item, anchor, counts }),
      (e: unknown) => setRefused(reason(e))
    )
  }
  const remove = (item: string): void => {
    setOpen(null)
    window.molda.items.remove(projectId, item).then(
      () => board.current?.focus({ preventScroll: true }),
      (e: unknown) => setRefused(reason(e))
    )
  }
  const chosen = (item: string, act: CardAct): void => {
    setOpen(null)
    if (act === 'open') onOpen(item)
    else if (act === 'link') openFinder(item)
    else if (act === 'rebuild') onRebuild(item)
    else askRemoval(item)
  }

  const drag = useLinkDrag({ board, onDrop: link, onPress: openFinder })
  const dragged = drag.drag?.moved ? drag.drag : null

  // The link the words made has arrived: its own tag hangs now.
  useEffect(() => {
    if (pending?.made === undefined || !links.some((one) => one.id === pending.made)) return
    if (pending.focus) setBackTo({ link: pending.made })
    setPending(null)
  }, [pending, links])

  useEffect(() => {
    if (backTo === null) return
    const to = 'link' in backTo ? world.current?.querySelector<HTMLElement>(`button.map-link[data-link="${CSS.escape(backTo.link)}"]`) : nameOf(backTo.item)
    to?.focus()
    setBackTo(null)
  }, [backTo])

  /** The keys for making and joining; the rest are the surface's, for moving over the board. */
  const keys = (e: KeyboardEvent<HTMLDivElement>): void => {
    const target = e.target as Element
    const heard = !takesKeys(target) && e.currentTarget.contains(target)
    const ask = heard ? boardKey(e, placeOf(target, board.current)) : null
    // The card or the tag the focus is on: only what is in focus is acted on.
    const item = target.closest<HTMLElement>('li.map-item')?.dataset.item
    const tag = target.closest<HTMLElement>('button.map-link')
    if (ask === 'new' && kinds.length > 0) openForm()
    else if (ask === 'link' && item !== undefined) openFinder(item)
    else if (ask === 'rebuild' && item !== undefined && Object.hasOwn(builds, item)) onRebuild(item)
    else if (ask === 'menu' && item !== undefined) openMenu(item, cardOf(item)!.querySelector<HTMLElement>('.map-menu')!)
    else if (ask === 'menu' && tag) openTagMenu(tag.dataset.link!, tag)
    else if (ask === 'words' && tag) editWords(tag.dataset.link!)
    else return surface.keys(e)
    e.preventDefault()
  }

  const lit = litBy(pointed ?? keyed, wired, layout)
  // The tags arrive as they are first hung. One made after that is simply there.
  useEffect(() => {
    if (!world.current) return
    const run = hang(world.current, '.map-item')
    return () => {
      run?.revert()
    }
  }, [hung])
  /** What stands from a card that is on the board no more is not drawn. */
  const standing = open && open.what !== 'new' && open.what !== 'tagMenu' && has(open.item) ? open : null
  /** And from a tag that is. */
  const ofTag = open?.what === 'tagMenu' ? links.find((one) => one.id === open.link) : undefined
  const forming = open?.what === 'new' && kinds.length > 0
  const cards = (ids: readonly string[]) =>
    ids.map((id) => {
      const item = items.find((one) => one.id === id)!
      return (
        <ItemCard
          key={id}
          projectId={projectId}
          item={item}
          at={layout.cards[id]!}
          lit={lit?.of('item', id)}
          picture={Object.hasOwn(pictures, id) ? pictures[id] : undefined}
          build={Object.hasOwn(builds, id) ? builds[id]! : null}
          count={appliesOf(id, entries, links).count}
          questions={questionsOn(id, entries, links)}
          onOpen={() => onOpen(id)}
          onEntries={() => onEntries({ on: 'item', item: id })}
          onRebuild={() => onRebuild(id)}
          loadBuilds={loadBuilds}
          onCompare={onCompare}
          menuOpen={standing?.what === 'menu' && standing.item === id}
          onMenu={(button) => (standing?.what === 'menu' && standing.item === id ? setOpen(null) : openMenu(id, button))}
          handle={items.length > 1 ? drag.handle(id) : undefined}
          // The source from the press on, so that its handle stays while it holds the pointer.
          drop={drag.drag?.from === id ? 'source' : dragged?.over === id ? 'target' : undefined}
        />
      )
    })
  const { bounds, heading } = layout
  const pitch = pitchAt(scale)
  // The pegboard's dots go with the board: one is at each corner of its pitch from the board's own corner.
  const ground = view ? { backgroundSize: `${pitch}px ${pitch}px`, backgroundPosition: `${view.x - pitch / 2}px ${view.y - pitch / 2}px` } : {}
  const moved = view ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : `translate(${-bounds.x}px, ${-bounds.y}px)`
  /** Where the dragged cable leaves and where it has come to, in the board's own px. */
  let cable: { from: Point; to: Point } | null = null
  if (dragged && view && board.current) {
    const card = layout.cards[dragged.from]
    if (card) cable = { from: { x: card.x + card.width, y: card.y + card.height / 2 }, to: worldPoint(dragged.pointer, board.current.getBoundingClientRect(), view) }
  }
  /** Another whenever a card moves on the screen with no scroll: what stands from one goes with it. */
  const place = JSON.stringify([view, layout.ghost, standing && layout.cards[standing.item], ofTag && layout.tags[ofTag.id]])
  const said = refused ?? (forming ? null : problem)
  return (
    <>
      <div className="map-surface" onKeyDown={keys} onFocus={surface.focused}>
        <div
          ref={board}
          className="map-board molda-pegboard"
          role="group"
          aria-label={BOARD_NAME}
          tabIndex={0}
          data-far={short || undefined}
          data-farther={(short && scale < FARTHER_UNDER) || undefined}
          data-panning={surface.panning || undefined}
          data-linking={dragged ? true : undefined}
          style={{ ...ground, ...({ '--zoom': scale } as CSSProperties) }}
          onScroll={surface.scrolled}
          onPointerDown={surface.pointerDown}
          onPointerMove={surface.pointerMove}
          onPointerUp={surface.drop}
          onPointerCancel={surface.drop}
        >
          <div
            ref={world}
            className="map-world selectable"
            style={{ transform: moved }}
            data-lighting={lit && !dragged ? true : undefined}
            onPointerOver={(e) => setPointed(targetOf(e.target))}
            onPointerLeave={() => setPointed(null)}
            // By the keys alone: what a press of the pointer leaves the focus on is not lit when the pointer has gone.
            onFocus={(e) => setKeyed(e.target.matches(':focus-visible') ? targetOf(e.target) : null)}
            onBlur={() => setKeyed(null)}
            onContextMenu={(e) => {
              const tag = (e.target as Element).closest<HTMLElement>('button.map-link')
              if (!tag) return
              e.preventDefault()
              openTagMenu(tag.dataset.link!, tag)
            }}
          >
            {layout.order.ranked.length > 0 && <ul className="item-list">{cards(layout.order.ranked)}</ul>}
            {/* No heading where nothing is joined at all: there is nothing to set these apart from. */}
            {heading && (
              <h3 className="map-loose" style={{ left: heading.x, top: heading.y, width: heading.width, height: heading.height }}>
                {LOOSE_HEADING}
              </h3>
            )}
            {layout.order.loose.length > 0 && <ul className="item-list">{cards(layout.order.loose)}</ul>}
            {layout.ghost && (
              <button
                ref={ghost}
                type="button"
                className="map-ghost"
                aria-haspopup="dialog"
                aria-expanded={forming}
                style={{ left: layout.ghost.x, top: layout.ghost.y, width: layout.ghost.width, height: layout.ghost.height }}
                title={`New item (${hint('board.new')})`}
                onClick={() => (forming ? setOpen(null) : openForm())}
              >
                <span className="map-ghost-plus" aria-hidden="true">
                  +
                </span>
                New item
              </button>
            )}
            {layout.order.links.length > 0 && (
              <div className="map-links">
                {layout.order.links.map((id) => {
                  const one = wired.find((link) => link.id === id)!
                  const at = layout.tags[id]!
                  if (pending && one === trying) {
                    return <LinkWords key={`new ${pending.n}`} link={one} fresh at={at} onKeep={(says) => make(pending, says)} onDone={(byKeys, kept) => ended(pending, byKeys, kept)} />
                  }
                  if (editing === id) {
                    return (
                      <LinkWords
                        key={`edit ${id}`}
                        link={one}
                        at={at}
                        onKeep={(says) => onEditLink(id, says)}
                        onDone={(byKeys) => {
                          setEditing((now) => (now === id ? null : now))
                          if (byKeys) setBackTo({ link: id })
                        }}
                      />
                    )
                  }
                  const name = `${one.a} ${one.says} ${one.b}`
                  const menuOpen = ofTag?.id === id
                  return (
                    <Fragment key={id}>
                      <LinkTag link={one} entries={entries} at={at} lit={lit?.of('link', id)} onOpen={onEntries} />
                      {/* Beside the tag, which is a button itself. The Tab key passes it over: the menu key and F2 are the tag's. */}
                      <button
                        type="button"
                        className="map-menu map-link-menu"
                        tabIndex={-1}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-label={`Menu of ${name}`}
                        data-link={id}
                        style={{ left: at.x + at.width - 36, top: at.y + 6 }}
                        title={`Menu of ${name} (${hint('board.menu')})`}
                        onClick={(e) => (menuOpen ? setOpen(null) : openTagMenu(id, e.currentTarget))}
                      >
                        <Dots />
                      </button>
                    </Fragment>
                  )
                })}
              </div>
            )}
            <Wires layout={layout} links={wired} lit={dragged ? undefined : lit?.wires} />
            {cable && (
              <svg className="map-live" width="1" height="1" aria-hidden="true">
                <path className="map-live-line" d={livePath(cable.from, cable.to)} />
                <circle className="map-live-end" cx={cable.from.x} cy={cable.from.y} r="6" />
                <circle className="map-live-end" cx={cable.to.x} cy={cable.to.y} r="7" />
              </svg>
            )}
          </div>
        </div>
        {dragged && (
          <p className="map-drag-words" role="status">
            {dragWords(dragged.from, dragged.over)}
          </p>
        )}
        <div className="map-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" title={`Zoom out (${hint('board.out')})`} onClick={surface.zoomOut}>
            −
          </button>
          <output aria-live="polite">{`${Math.round(scale * 100)} %`}</output>
          <button type="button" aria-label="Zoom in" title={`Zoom in (${hint('board.in')})`} onClick={surface.zoomIn}>
            +
          </button>
          <button type="button" title={`Fit all (${hint('board.fit')})`} aria-pressed={surface.fitted} onClick={surface.fit}>
            Fit all
          </button>
          <button type="button" title={`100 % (${hint('board.full')})`} aria-pressed={scale === 1} onClick={surface.full}>
            100 %
          </button>
        </div>
      </div>
      {said !== null && (
        <p className="item-problem map-problem selectable" role="alert">
          {said}
        </p>
      )}
      {forming && (
        <NewItemCard
          anchor={ghost.current}
          moved={place}
          kinds={kinds}
          taken={{ items: items.map((one) => one.id), links: links.map((one) => one.id) }}
          draft={draft}
          onDraft={setDraft}
          making={making}
          problem={problem}
          onSubmit={(spec) =>
            void onCreate(spec).then((made) => {
              if (!made) return
              setDraft((held) => ({ ...held, id: '' }))
              setOpen((now) => (now?.what === 'new' ? null : now))
            })
          }
          onCancel={() => setOpen(null)}
        />
      )}
      {standing?.what === 'menu' && (
        <CardMenu
          key={standing.item}
          itemId={standing.item}
          anchor={standing.anchor}
          moved={place}
          built={Object.hasOwn(builds, standing.item)}
          canLink={items.length > 1}
          onChoose={(act) => chosen(standing.item, act)}
          onClose={() => setOpen((now) => (now?.what === 'menu' && now.item === standing.item ? null : now))}
        />
      )}
      {open?.what === 'tagMenu' && ofTag && (
        <LinkMenu
          key={ofTag.id}
          name={`${ofTag.a} ${ofTag.says} ${ofTag.b}`}
          anchor={open.anchor}
          moved={place}
          onChoose={(act) => chosenOfLink(ofTag.id, act)}
          onClose={() => setOpen((now) => (now?.what === 'tagMenu' && now.link === ofTag.id ? null : now))}
        />
      )}
      {standing?.what === 'finder' && (
        <LinkFinderCard
          key={standing.item}
          from={standing.item}
          items={items}
          anchor={standing.anchor}
          moved={place}
          onPick={(to) => {
            setOpen(null)
            link(standing.item, to)
          }}
          onClose={(byKeys) => {
            setOpen(null)
            if (byKeys) nameOf(standing.item)?.focus()
          }}
        />
      )}
      {standing?.what === 'removal' && (
        <RemovalQuestion itemId={standing.item} counts={standing.counts} anchor={standing.anchor} onNo={() => setOpen(null)} onYes={() => remove(standing.item)} />
      )}
    </>
  )
}
