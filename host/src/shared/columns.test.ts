import { parseManifest } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { workspaceRoom } from './chatWidth'
import {
  appliesChoice, appliesFolded, defaultPanelsWidth, FOLD_ROOM, greatestPanelsWidth, isPanelKey, isPanelsWidth,
  ITEMS_FOLD_KEY, PANELS_LEAST, PANELS_MOST, panelKey, panelsWidthShown, partsFoldKey
} from './columns'

describe("the width of an item's panel column", () => {
  test('is narrower by default in a narrow window', () => {
    expect([defaultPanelsWidth(1280), defaultPanelsWidth(1340), defaultPanelsWidth(1341), defaultPanelsWidth(Infinity)]).toEqual([208, 208, 236, 236])
  })

  test('leaves the view its room, beside what applies as it stands, folded or not', () => {
    expect(greatestPanelsWidth(950, 1280, true)).toBe(PANELS_MOST)
    expect(greatestPanelsWidth(950, 1280, false)).toBe(950 - 248 - 360)
    expect(greatestPanelsWidth(1500, 1920, false)).toBe(PANELS_MOST)
    expect(greatestPanelsWidth(800, 1440, false)).toBe(236)
  })

  test('on a page with nothing about what applies, as the Assembly is, leaves the view its room alone', () => {
    expect(greatestPanelsWidth(800, 1440, null)).toBe(800 - 360)
    expect(greatestPanelsWidth(950, 1280, null)).toBe(PANELS_MOST)
    expect(panelsWidthShown(480, 800, 1440, null)).toBe(440)
  })

  test('is never under the default as its greatest, however little the room', () => {
    expect(greatestPanelsWidth(640, 1280, false)).toBe(208)
  })

  test("draws the person's width within the least and the greatest, and the default as it is", () => {
    expect(panelsWidthShown(null, 640, 1280, false)).toBe(208)
    expect(panelsWidthShown(300, 950, 1280, true)).toBe(300)
    expect(panelsWidthShown(12, 950, 1280, true)).toBe(PANELS_LEAST)
    expect(panelsWidthShown(5000, 950, 1280, true)).toBe(PANELS_MOST)
    expect(panelsWidthShown(480, 950, 1280, false)).toBe(342)
    expect(panelsWidthShown(300.6, 950, 1280, true)).toBe(301)
  })

  test('is kept only as a whole number within the least and the greatest of all', () => {
    expect([PANELS_LEAST, 300, PANELS_MOST].every(isPanelsWidth)).toBe(true)
    expect([PANELS_LEAST - 1, PANELS_MOST + 1, 300.5, '300', null].some(isPanelsWidth)).toBe(false)
  })
})

describe("what names the host's own panel as folded", () => {
  const note = { toolkit: 'example', kind: 'note' }

  test("is kept as a panel's is: for every item of a kind, and for the Assembly", () => {
    expect([partsFoldKey(note), ITEMS_FOLD_KEY].every(isPanelKey)).toBe(true)
    expect(partsFoldKey(note)).not.toBe(partsFoldKey({ toolkit: 'example', kind: 'list' }))
  })

  test("is no key a toolkit's panel can have, one called parts too: it starts with the app's id, which no toolkit has", () => {
    for (const key of [partsFoldKey(note), ITEMS_FOLD_KEY]) expect(key.startsWith('molda/')).toBe(true)
    expect(panelKey(note, 'parts')).not.toBe(partsFoldKey(note))
    const read = parseManifest({ id: 'molda', name: 'Mine', version: '1.0.0', sdk: '^1.0.0', description: 'x', items: [], dependsOn: [], main: 'main.js' })
    expect(read.ok ? '' : read.problems.join(' ')).toMatch(/^id must be .*not "molda"/)
  })
})

describe('what names a folded panel', () => {
  test('is its toolkit, its kind and its id, so that it is folded for every item of the kind', () => {
    expect(panelKey({ toolkit: 'example', kind: 'note' }, 'lines')).toBe('example/note/lines')
    expect(isPanelKey('example/note/lines')).toBe(true)
    for (const not of ['', 'a/b', 'a//c', `a/b/${'c'.repeat(200)}`, 3, null]) expect(isPanelKey(not)).toBe(false)
  })
})

describe('whether "Applies here" is folded to its rail', () => {
  test.each([
    [FOLD_ROOM, null, true],
    [FOLD_ROOM, 'open', false],
    [FOLD_ROOM, 'folded', true],
    [FOLD_ROOM + 1, null, false],
    [FOLD_ROOM + 1, 'folded', true],
    [FOLD_ROOM + 1, 'open', false]
  ] as const)('where the page has %i px beside the chat, the person having chosen %s: %j', (room, chosen, folded) => {
    expect(appliesFolded(room, chosen)).toBe(folded)
  })

  test.each([
    ['at 1280 with the chat at its default', null, 1280, true],
    ['at 1280 with the chat at its least', 300, 1280, false],
    ['at 1440 with the chat at its default', null, 1440, false],
    ['at 1440 with a wide chat', 520, 1440, true],
    ['at 1920 with the chat at its greatest', 720, 1920, false],
    ['just past the narrow windows, where the default chat is wider', null, 1341, false]
  ])('%s: %j px in %i px, %j', (_when, chosen, window, folded) => {
    expect(appliesFolded(workspaceRoom(chosen, window), null)).toBe(folded)
  })

  test('a press that asks for what the room would do anyway is no choice, so that the room decides again', () => {
    expect(appliesChoice(FOLD_ROOM, false)).toBe('open')
    expect(appliesChoice(FOLD_ROOM, true)).toBeNull()
    expect(appliesChoice(FOLD_ROOM + 1, true)).toBe('folded')
    expect(appliesChoice(FOLD_ROOM + 1, false)).toBeNull()
  })
})
