import { describe, expect, test } from 'vitest'
import type { ShelfRow } from '../../../shared/shelf'
import { chosenOf, entriesShown, facets, filtering, heldIds, heldLine, NO_FILTER, offeredIn, placeAt, placeKey, placesOf, SHELF_PLACE, stepChosen } from './rules'

const row = (id: string, over: Partial<ShelfRow> = {}): ShelfRow => ({
  id, name: id, toolkit: 'alpha', toolkitName: 'Alpha', kind: 'snippet', kindName: 'Snippet', version: 1, madeAt: '2026-01-01T00:00:00.000Z', line: '', problems: [], items: [], ...over
})

const ids = (entries: readonly ShelfRow[]): string[] => entries.map((one) => one.id)

describe("the shelf's filter", () => {
  const entries = [
    row('insert', { name: 'M3 insert', line: 'Four holes in a plate' }),
    row('motor', { name: 'NEMA 17', toolkit: 'beta', toolkitName: 'Beta', kind: 'part', kindName: 'Part', line: 'A stepper' }),
    row('clamp', { name: 'Desk clamp', kind: 'part', kindName: 'Part', line: 'Holds a plate' })
  ]

  test('asks every word of the id, the name, the line, the toolkit or the kind, whatever their case', () => {
    expect(ids(entriesShown(entries, { ...NO_FILTER, words: 'plate' }))).toEqual(['clamp', 'insert'])
    expect(ids(entriesShown(entries, { ...NO_FILTER, words: '  PLATE   m3 ' }))).toEqual(['insert'])
    expect(ids(entriesShown(entries, { ...NO_FILTER, words: 'beta stepper' }))).toEqual(['motor'])
    expect(ids(entriesShown(entries, { ...NO_FILTER, words: 'snippet' }))).toEqual(['insert'])
    expect(ids(entriesShown(entries, { ...NO_FILTER, words: 'plate stepper' }))).toEqual([])
  })

  test('narrows by toolkit and by kind beside the words, and lists by name', () => {
    expect(ids(entriesShown(entries, NO_FILTER))).toEqual(['clamp', 'insert', 'motor'])
    expect(ids(entriesShown(entries, { ...NO_FILTER, kind: 'Part' }))).toEqual(['clamp', 'motor'])
    expect(ids(entriesShown(entries, { words: '', toolkit: 'alpha', kind: 'Part' }))).toEqual(['clamp'])
  })

  test('puts first the entries that held a copy when it was opened', () => {
    expect(ids(entriesShown(entries, NO_FILTER, new Set(['motor'])))).toEqual(['motor', 'clamp', 'insert'])
  })

  test('offers each toolkit and kind there is, with how many of the words’ matches each has', () => {
    expect(facets(entries, 'plate')).toEqual({
      toolkits: [{ key: 'alpha', name: 'Alpha', count: 2 }, { key: 'beta', name: 'Beta', count: 0 }],
      kinds: [{ key: 'Part', name: 'Part', count: 1 }, { key: 'Snippet', name: 'Snippet', count: 1 }]
    })
  })

  test('says whether anything narrows the list', () => {
    expect(filtering(NO_FILTER)).toBe(false)
    expect(filtering({ ...NO_FILTER, words: '  ' })).toBe(true)
    expect(filtering({ ...NO_FILTER, toolkit: 'alpha' })).toBe(true)
  })
})

describe('a copy in the project', () => {
  const entry = row('insert', { version: 2, items: [{ item: 'a', has: 1 }, { item: 'b', has: null }, { item: 'c', has: 2 }] })

  test('is said in one line: who has an older one, and who has this one', () => {
    expect(heldLine(entry)).toEqual({ words: 'v2 on the shelf, a has v1; c has v2', older: true })
    expect(heldLine(row('x', { items: [{ item: 'c', has: 1 }] }))).toEqual({ words: 'c has v1', older: false })
    expect(heldLine(row('x', { items: [{ item: 'b', has: null }] }))).toBeNull()
  })

  test('is why a project lists an entry before the others, and only entries an item takes are offered at all', () => {
    const all = [entry, row('none'), row('free', { items: [{ item: 'a', has: null }] })]
    expect(ids(offeredIn(all))).toEqual(['insert', 'free'])
    expect([...heldIds(all)]).toEqual(['insert'])
  })
})

describe('the chosen entry', () => {
  test('is the one asked for while it is listed, and else the first', () => {
    expect(chosenOf(['a', 'b'], 'b')).toBe('b')
    expect(chosenOf(['a', 'b'], 'gone')).toBe('a')
    expect(chosenOf(['a', 'b'], null)).toBe('a')
    expect(chosenOf([], 'a')).toBeNull()
  })

  test('walks the list and stops at its ends; with none chosen the arrows start at an end', () => {
    expect(stepChosen(['a', 'b', 'c'], 'a', 1)).toBe('b')
    expect(stepChosen(['a', 'b', 'c'], 'c', 1)).toBe('c')
    expect(stepChosen(['a', 'b', 'c'], 'a', -1)).toBe('a')
    expect(stepChosen(['a', 'b'], null, 1)).toBe('a')
    expect(stepChosen(['a', 'b'], null, -1)).toBe('b')
    expect(stepChosen([], null, 1)).toBeNull()
  })
})

describe('the places', () => {
  const sections = [
    { toolkit: 'alpha', toolkitName: 'Alpha', id: 'screws', name: 'Screws', notReady: null },
    { toolkit: 'beta', toolkitName: 'Beta', id: 'screws', name: 'Screws', notReady: null }
  ]

  test('are the shelf and then each library', () => {
    expect(placesOf(sections)).toEqual([SHELF_PLACE, 'alpha/screws', 'beta/screws'])
    expect(placeKey(sections[1]!)).toBe('beta/screws')
  })

  test('a place that is gone is the shelf', () => {
    expect(placeAt(sections, 'beta/screws')).toBe(sections[1])
    expect(placeAt(sections, 'gone/screws')).toBeNull()
    expect(placeAt(sections, SHELF_PLACE)).toBeNull()
    expect(placeAt(null, 'beta/screws')).toBeNull()
  })
})
