import { ORIGIN, type EntryScope } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { type Entry, NONE_KEPT } from '../../../shared/brief'
import type { ItemState } from '../../../shared/items'
import type { LinkState } from '../../../shared/links'
import { drive, elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { BriefView, type BriefViewProps, stepCard } from './BriefPage'
import { arrivalFilters, NO_FILTERS } from './briefList'
import { ADD_WORDS } from './EntryForm'

const item = (id: string): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [] })
const entry = (n: number, scope: EntryScope = { on: 'project' }, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'decision', scope, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...over })
const LINK: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
const ASKED = entry(4, { on: 'item', item: 'a' }, { kind: 'question', by: 'agent', question: { options: ['Yes', 'No'], multi: false, state: 'open' } })
const ENTRIES = [entry(1), entry(2, { on: 'link', link: 'a-b' }), entry(3, { on: 'item', item: 'box' }), ASKED]

const props = (over: Partial<BriefViewProps> = {}): BriefViewProps => ({
  entries: ENTRIES, links: [LINK], items: [item('a'), item('b')], refusal: null, kept: NONE_KEPT, filters: NO_FILTERS, onFilters: () => {}, onAdd: () => {}, ...over
})
const draw = (over: Partial<BriefViewProps> = {}): string => renderToStaticMarkup(<BriefView {...props(over)} />)
const read = (html: string): string => plainText(html.replace(/<\/(h2|h3|p|span|button|article|small|b)>/g, ' ')).replace(/\s+/g, ' ').trim()
const shown = (html: string): string[] => [...html.matchAll(/data-entry="(E\d+)"/g)].map((m) => m[1]!)
const heads = (html: string): string[] => [...html.matchAll(/<section class="brief-group" aria-label="([^"]*)"/g)].map((m) => m[1]!)

describe('the Brief page', () => {
  test('has its name, what it lists, the button that adds, and the entries in their groups', () => {
    const html = draw()
    expect(read(html)).toContain('Brief 4 entries on the project, its 2 items and 1 link. Questions from Claude wait here and in the chat; one answer settles them.')
    expect(read(html)).toContain(ADD_WORDS)
    // Review Focus 1: what is on something that is gone is listed, saying so.
    expect(heads(html)).toEqual(['The project', 'a', 'a sits in b', 'box (gone)'])
    expect(shown(html)).toEqual(['E1', 'E4', 'E2', 'E3'])
    // A card under a heading says nothing of where it is.
    expect(html).not.toContain('molda-chip')
  })

  test('counts each filter, and marks the ones pressed', () => {
    const words = read(draw())
    expect(words).toContain('Kind All 4 Your words 0 Requirement 0 Decision 3 Question 1 Reference 0')
    expect(words).toContain('State Any Open questions 1 Failing 0 Not checked 0')
    const html = draw({ filters: { kind: 'question', state: 'open' } })
    expect(shown(html)).toEqual(['E4'])
    expect([...html.matchAll(/aria-pressed="true"[^>]*>([^<]*)</g)].map((m) => m[1]!.trim())).toEqual(['Question', 'Open questions'])
    // A group says how many of its own are shown only where some are not.
    expect(read(html)).toContain('a 1 entry')
    expect(read(draw({ entries: [...ENTRIES, entry(5, { on: 'item', item: 'a' })], filters: { kind: 'question', state: 'any' } }))).toContain('a 1 of 2')
  })

  test('says what no entry is where the filters leave none, with a way back to all', () => {
    const onFilters = vi.fn()
    const html = draw({ filters: { kind: 'any', state: 'failing' } })
    expect(read(html)).toContain('No entry is failing. Show everything')
    drive(BriefView, props({ filters: { kind: 'any', state: 'failing' }, onFilters }), [
      (tree) => find(tree, (one) => one.type === 'button' && one.props.children === 'Show everything').props.onClick()
    ])
    expect(onFilters).toHaveBeenCalledWith(NO_FILTERS)
  })

  test('of a brief with nothing in it says what to write, with no filters', () => {
    const html = draw({ entries: [] })
    expect(read(html)).toContain('Nothing is written yet.')
    expect(html).not.toContain('brief-filter')
    expect(read(html)).toContain(ADD_WORDS)
  })

  test('of a brief that is not written says why, and offers no new entry', () => {
    const html = draw({ refusal: 'brief.json was written by a newer MOLDA (format 2).' })
    expect(read(html)).toContain('brief.json was written by a newer MOLDA (format 2).')
    expect(html).not.toContain('class="entry-add"')
  })

  test('says how many entries are kept and not shown', () => {
    expect(read(draw({ kept: { ...NONE_KEPT, newer: 2 } }))).toContain('2 entries of a newer MOLDA are kept, not shown.')
  })

  test('offers a new entry about the project, an item or a link', () => {
    let about: string[] = []
    drive(BriefView, props(), [(tree) => void (about = elements(tree).find((one) => Array.isArray(one.props.about))!.props.about.map((one: { label: string }) => one.label))])
    expect(about).toEqual(['The whole project', 'a', 'b', 'a sits in b'])
  })
})

describe('arriving for what waits', () => {
  test('presses the filter for open questions and no other, so that what waits is what is shown', () => {
    expect(arrivalFilters(true)).toEqual({ kind: 'any', state: 'open' })
    expect(shown(draw({ filters: arrivalFilters(true) }))).toEqual(['E4'])
  })

  test('and any other way shows everything', () => {
    expect(arrivalFilters(false)).toEqual(NO_FILTERS)
  })
})

describe('arriving to say what is being made', () => {
  test('has the form open for your words about the whole project, the focus in its text', () => {
    const html = draw({ entries: [], saying: true })
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="words"|<input[^>]*value="words"[^>]*checked=""/)
    expect(html).toMatch(/<textarea[^>]*autofocus=""/)
    expect(html).toMatch(/<option value="0" selected="">The whole project<\/option>/)
  })

  test('and any other way the form is a button', () => {
    expect(draw({ entries: [] })).not.toContain('<form')
  })
})

describe('the keys of the page', () => {
  test('step from card to card, stop at the ends, and begin at the near end', () => {
    expect([stepCard(-1, 3, 1), stepCard(-1, 3, -1)]).toEqual([0, 2])
    expect([stepCard(0, 3, 1), stepCard(2, 3, 1), stepCard(0, 3, -1)]).toEqual([1, 2, 0])
  })
})
