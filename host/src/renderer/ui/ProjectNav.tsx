// The open project's pages, in the bar: the Brief, the Map, the Assembly, Export and the items there is room for, the
// one on show marked. The row never scrolls: the other items are behind a button at its end.

import { type RefObject, useEffect, useRef, useState } from 'react'
import { readCompareView } from '../../shared/compare'
import { hint } from '../state/keys'
import type { ItemState } from '../../shared/items'
import type { ViewName } from '../../shared/views'
import { type Builds, lastBuildWords } from '../state/builds'
import { ItemPicker } from './ItemPicker'
import { STANDS } from './MapPage'
import { NavLink } from './NavLink'
import { asksForPicker, PICKER } from './pickerList'
import { ToolkitLogo } from './ToolkitLogo'
import { useRowFit } from './useRowFit'

/**
 * Which of the bar's pages the view on show is in: `brief`, `map`, `assembly`, `export`, or an item's id (for its views
 * and for Compare). What the page cannot show is the Map, as `ProjectScreen` has it.
 */
export function barCurrent(view: ViewName, items: readonly ItemState[] | null): string {
  if (view === 'brief') return view
  if (view === 'assembly' || view === 'export') return items !== null && items.length > 0 ? view : 'map'
  const of = readCompareView(view)?.item ?? view.split('/')[0]!
  return items?.some((one) => one.id === of) ? of : 'map'
}

/** What the dot beside an item says by its shape, and by its colour too (`frame.css`). */
type Tone = 'plain' | 'running' | 'failed' | 'off' | 'waiting'

/** An item as the bar draws it. */
interface BarItem {
  item: ItemState
  tone: Tone
  words: string
}

/** How an item stands: the dot's tone, and the same in words, which the link is described by. */
function stands(item: ItemState, builds: Builds): { tone: Tone; words: string } {
  const said = (tone: Tone, words: string) => ({ tone, words: `${item.kindName}, ${words}` })
  if (item.state !== 'ready') return said(item.state === 'toolkit-off' ? 'off' : 'failed', STANDS[item.state])
  const build = Object.hasOwn(builds, item.id) ? builds[item.id] : undefined
  if (!build) return { tone: 'plain', words: item.kindName }
  if (build.blocked !== undefined) return said('off', lastBuildWords(build))
  if (build.waitsFor || build.waitsAway) return said('running', lastBuildWords(build))
  if (build.status === 'building' || build.status === 'cancelled') return said('running', lastBuildWords(build))
  const wrong = build.status === 'failed' || (build.counts?.error ?? 0) > 0
  return said(wrong ? 'failed' : 'plain', lastBuildWords(build))
}

/** What the dot and the words are with questions waiting too. A dot that says something is wrong, or going on, stays. */
function waitingToo(said: { tone: Tone; words: string }, questions: number): { tone: Tone; words: string } {
  if (questions === 0) return said
  return { tone: said.tone === 'plain' ? 'waiting' : said.tone, words: `${said.words}, ${questions} ${questions === 1 ? 'question' : 'questions'} waiting for you` }
}

export function ProjectNav({ view, items, builds, waiting = {}, onGo }: { view: ViewName; items: readonly ItemState[] | null; builds: Builds; /** How many questions wait on each item, by its id. */ waiting?: Readonly<Record<string, number>>; onGo: (view: ViewName) => void }) {
  const current = barCurrent(view, items)
  const all: BarItem[] = (items ?? []).map((item) => ({ item, ...waitingToo(stands(item, builds), Object.hasOwn(waiting, item.id) ? waiting[item.id]! : 0) }))
  const { room, nav, ruler, held } = useRowFit(all.findIndex(({ item }) => item.id === current))
  // Until the row is measured, which is before the window draws it, it has all of them.
  const row = held ? held.flatMap((at) => all[at] ?? []) : all
  const behind = all.filter((one) => !row.includes(one))
  const some = all.length > 0
  const picker = usePicker(some)
  const more = useRef<HTMLButtonElement>(null)
  return (
    <div ref={room} className="bar-pages-room">
      <nav ref={nav} className="bar-pages" aria-label="Project">
        <NavLink className="bar-page" current={current === 'brief'} onFollow={() => onGo('brief')}>
          Brief
        </NavLink>
        <NavLink className="bar-page" current={current === 'map'} onFollow={() => onGo('map')}>
          Map
        </NavLink>
        {some && (
          <>
            <NavLink className="bar-page" current={current === 'assembly'} onFollow={() => onGo('assembly')}>
              Assembly
            </NavLink>
            <NavLink className="bar-page" current={current === 'export'} onFollow={() => onGo('export')}>
              Export
            </NavLink>
            <span className="bar-pages-rule" aria-hidden="true" />
            {row.map(({ item, tone, words }) => (
              <NavLink key={item.id} className="bar-page bar-page-item" current={current === item.id} title={words} onFollow={() => onGo(item.id)}>
                <span className="bar-dot" data-tone={tone} aria-hidden="true" />
                <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={16} named />
                <span className="num">{item.id}</span>
              </NavLink>
            ))}
            {behind.length > 0 && <MoreButton refTo={more} behind={behind} open={picker.open} onPress={() => picker.show(!picker.open)} />}
          </>
        )}
      </nav>
      {some && <Ruler items={all} refTo={ruler} />}
      {some && picker.open && (
        <ItemPicker
          items={all.map(({ item, tone, words }) => ({ item, tone, words, last: words.slice(item.kindName.length + 2) }))}
          behind={new Set(behind.map(({ item }) => item.id))}
          current={current}
          anchor={more.current ?? nav.current}
          onGo={onGo}
          onClose={() => picker.show(false)}
        />
      )}
    </div>
  )
}

/** Whether the item picker is up. Its key brings it up and puts it away, in a project that has items. */
function usePicker(some: boolean): { open: boolean; show: (open: boolean) => void } {
  const [open, show] = useState(false)
  useEffect(() => {
    if (!some) return
    const keyed = (e: KeyboardEvent): void => {
      // Not over a question that takes the whole window.
      if (!asksForPicker(e) || document.querySelector(`[aria-modal="true"]:not(${PICKER})`)) return
      e.preventDefault()
      show((was) => !was)
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [some])
  return { open, show }
}

const moreWords = (count: number): string => `${count} more`

/** The tones the button's dot may take, the worst first, each with what is said of the items that way. */
const WORST: ReadonlyArray<readonly [Tone, string]> = [
  ['failed', 'failed'],
  ['running', 'building'],
  ['waiting', 'waiting for you'],
  ['off', 'off']
]

/** The worst way an item behind the button stands, with how many do; null where all of them are well. */
export function behindSaid(tones: readonly Tone[]): { tone: Tone; words: string } | null {
  for (const [tone, words] of WORST) {
    const count = tones.filter((one) => one === tone).length
    if (count > 0) return { tone, words: `${count} ${words}` }
  }
  return null
}

/** The button at the row's end. Its one dot keeps what is wrong behind it in sight, and its name says it. */
function MoreButton({ refTo, behind, open, onPress }: { refTo: RefObject<HTMLButtonElement | null>; behind: readonly BarItem[]; open: boolean; onPress: () => void }) {
  const said = behindSaid(behind.map((one) => one.tone))
  const name = said ? `${moreWords(behind.length)}, ${said.words}` : moreWords(behind.length)
  return (
    <button ref={refTo} type="button" className="bar-page bar-more" aria-label={name} title={`${name} (${hint('picker.open')})`} aria-haspopup="dialog" aria-expanded={open} onClick={onPress}>
      {said && <span className="bar-dot" data-tone={said.tone} aria-hidden="true" />}
      <span className="num">{moreWords(behind.length)}</span>
    </button>
  )
}

/**
 * Every item and the button, unseen, as wide as the row would draw them, for `useRowFit`. Its words are the sheet's to
 * draw (`attr`), so that none of them is a text of the page for a reader or a spec to find.
 */
function Ruler({ items, refTo }: { items: readonly BarItem[]; refTo: RefObject<HTMLDivElement | null> }) {
  return (
    <div className="bar-ruler" aria-hidden="true">
      <div ref={refTo} className="bar-ruler-line">
        {items.map(({ item, tone }) => (
          <span key={item.id} className="bar-page bar-ruler-page" data-ruler="item">
            <span className="bar-dot" data-tone={tone} />
            <span className="bar-ruler-logo" />
            <span className="bar-ruler-words num" data-words={item.id} />
          </span>
        ))}
        {/* The widest the button gets. */}
        <span className="bar-page bar-ruler-page" data-ruler="more">
          <span className="bar-dot" data-tone="waiting" />
          <span className="bar-ruler-words num" data-words={moreWords(items.length)} />
        </span>
      </div>
    </div>
  )
}
