import type { EntryScope } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { Entry } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { briefCounts, briefNote, groupsOf, matches, NO_FILTERS, noneWords, pickFilter, toneOf } from './briefList'

const CHECK = { test: 'lines-up' as const, a: 'a/slot', b: 'b/tab', mm: 0.3 }
const verdict = (state: 'passing' | 'failing' | 'unchecked') => ({ state, words: state, checkedAt: '2026-03-01T10:00:00.000Z' })
const OPEN = { options: ['Yes', 'No'], multi: false, state: 'open' as const }
const entry = (n: number, scope: EntryScope = { on: 'project' }, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'decision', scope, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...over })
const asked = (n: number, scope?: EntryScope, state: 'open' | 'answered' = 'open'): Entry => entry(n, scope, { kind: 'question', question: { ...OPEN, state } })
const required = (n: number, scope: EntryScope | undefined, state?: 'passing' | 'failing' | 'unchecked'): Entry => entry(n, scope, { kind: 'requirement', check: CHECK, ...(state ? { verdict: verdict(state) } : {}) })
const A: EntryScope = { on: 'item', item: 'a' }
const B: EntryScope = { on: 'item', item: 'b' }
const AB: EntryScope = { on: 'link', link: 'a-b' }
const LINK: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }

describe('the state of an entry, which its spine says', () => {
  test('is the question that waits, the verdict of its check, or none of them', () => {
    expect(toneOf(asked(1))).toBe('open')
    expect(toneOf(asked(2, A, 'answered'))).toBe('plain')
    expect(toneOf(required(3, A, 'passing'))).toBe('pass')
    expect(toneOf(required(4, A, 'failing'))).toBe('fail')
    expect(toneOf(required(5, A, 'unchecked'))).toBe('none')
    // A check that has no verdict yet is not checked.
    expect(toneOf(required(6, A))).toBe('none')
    expect(toneOf(entry(7))).toBe('plain')
  })
})

describe("the Brief page's filters", () => {
  const all = [asked(1), asked(2, A, 'answered'), required(3, A, 'failing'), required(4, B), required(5, AB, 'passing'), entry(6, A, { kind: 'words' })]

  test('count every entry by kind and by state', () => {
    expect(briefCounts(all)).toEqual({ all: 6, kinds: { words: 1, requirement: 3, decision: 0, question: 2, reference: 0 }, open: 1, failing: 1, unchecked: 1 })
  })

  test('hold both a kind and a state', () => {
    const shown = (filters: Parameters<typeof matches>[1]): string[] => all.filter((one) => matches(one, filters)).map((one) => one.id)
    expect(shown(NO_FILTERS)).toHaveLength(6)
    expect(shown({ kind: 'requirement', state: 'any' })).toEqual(['E3', 'E4', 'E5'])
    expect(shown({ kind: 'any', state: 'open' })).toEqual(['E1'])
    expect(shown({ kind: 'any', state: 'failing' })).toEqual(['E3'])
    expect(shown({ kind: 'any', state: 'unchecked' })).toEqual(['E4'])
    expect(shown({ kind: 'question', state: 'failing' })).toEqual([])
  })

  test('go back to all of it when the one that is pressed is pressed again', () => {
    expect(pickFilter(NO_FILTERS, { kind: 'question' })).toEqual({ kind: 'question', state: 'any' })
    expect(pickFilter({ kind: 'question', state: 'open' }, { kind: 'question' })).toEqual({ kind: 'any', state: 'open' })
    expect(pickFilter({ kind: 'question', state: 'open' }, { state: 'open' })).toEqual({ kind: 'question', state: 'any' })
    expect(pickFilter({ kind: 'question', state: 'open' }, { state: 'failing' })).toEqual({ kind: 'question', state: 'failing' })
  })

  test('say in words what none of the entries is', () => {
    expect(noneWords({ kind: 'any', state: 'open' })).toBe('No entry is an open question.')
    expect(noneWords({ kind: 'any', state: 'failing' })).toBe('No entry is failing.')
    expect(noneWords({ kind: 'decision', state: 'unchecked' })).toBe('No entry of this kind is not checked.')
    expect(noneWords({ kind: 'reference', state: 'any' })).toBe('No entry is of this kind.')
  })
})

describe("the Brief page's groups", () => {
  const links = [LINK]
  const all = [entry(1, AB), entry(2, B), entry(3), entry(4, A), entry(5, { on: 'item', item: 'box' }), entry(6, { on: 'link', link: 'old' }), entry(7)]
  const said = (groups: ReturnType<typeof groupsOf>) => groups.map((group) => [group.name, group.entries.map((one) => one.id), group.total])

  test('are the project, the items in their order, the links, and what is gone, each oldest first and none empty', () => {
    expect(said(groupsOf(all, ['a', 'b', 'c'], links, NO_FILTERS))).toEqual([
      ['The project', ['E3', 'E7'], 2],
      ['a', ['E4'], 1],
      ['b', ['E2'], 1],
      ['a sits in b', ['E1'], 1],
      ['box (gone)', ['E5'], 1],
      ['old (gone)', ['E6'], 1]
    ])
  })

  test('say of the items which are one, so that its toolkit can be drawn', () => {
    expect(groupsOf(all, ['a', 'b'], links, NO_FILTERS).map((group) => group.item)).toEqual([undefined, 'a', 'b', undefined, undefined, undefined])
  })

  test('count what a filter leaves of all that is there, and leave out a group with nothing left', () => {
    const some = [...all, entry(8, A, { kind: 'words' })]
    expect(said(groupsOf(some, ['a', 'b'], links, { kind: 'words', state: 'any' }))).toEqual([['a', ['E8'], 2]])
  })

  test('call nothing gone while the items are not read', () => {
    expect(groupsOf([entry(1, A)], null, [], NO_FILTERS).map((group) => group.name)).toEqual(['a'])
  })
})

describe("the Brief page's head", () => {
  test('counts the entries, the items and the links, one or more', () => {
    expect(briefNote(16, 8, 2)).toBe('16 entries on the project, its 8 items and 2 links.')
    expect(briefNote(1, 1, 1)).toBe('1 entry on the project, its 1 item and 1 link.')
    expect(briefNote(3, 2, 0)).toBe('3 entries on the project and its 2 items.')
    expect(briefNote(0, 0, 0)).toBe('0 entries on the project.')
  })
})
