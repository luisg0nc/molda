import { describe, expect, test } from 'vitest'
import { foldsParts } from '../viewKeys'
import { type BoardAt, boardKey } from './boardKeys'

const press = (key: string, over: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean; repeat: boolean; defaultPrevented: boolean }> = {}) => ({ key, ...over })
const PLACES: Array<BoardAt | null> = ['board', 'card', 'tag', null]
/** Where on the board a key is heard. */
const heard = (e: ReturnType<typeof press>): Array<BoardAt | null> => PLACES.filter((at) => boardKey(e, at) !== null)

describe('the keys of the Map for making and joining', () => {
  test.each([
    ['n', 'new', ['board', 'card']],
    ['l', 'link', ['card']],
    ['r', 'rebuild', ['card']]
  ])('%s asks for %s, with the focus on %j alone', (key, ask, places) => {
    expect(heard(press(key))).toEqual(places)
    expect(boardKey(press(key), places.at(-1) as BoardAt)).toBe(ask)
  })

  test('the menu key and Shift+F10 ask for the menu of a card or of a link’s tag, and F10 alone for nothing', () => {
    for (const e of [press('ContextMenu'), press('F10', { shiftKey: true })]) {
      expect(heard(e)).toEqual(['card', 'tag'])
      expect(boardKey(e, 'tag')).toBe('menu')
    }
    expect(heard(press('F10'))).toEqual([])
  })

  test('F2 edits a link’s words, on its tag alone', () => {
    expect(heard(press('F2'))).toEqual(['tag'])
    expect(boardKey(press('F2'), 'tag')).toBe('words')
  })

  test('a chord, a key held down, one another has taken and any other key ask for nothing', () => {
    for (const over of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { repeat: true }, { defaultPrevented: true }]) expect(heard(press('n', over))).toEqual([])
    for (const key of ['x', 'Enter', 'Escape', '1']) expect(heard(press(key))).toEqual([])
  })

  // L is "Link to…" on the Map and the fold of the tree of parts in a view.
  test('"Link to…" and the fold of the parts never both hear one press: whichever takes it, the other does not', () => {
    const e = { key: 'l', target: null, defaultPrevented: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false }
    expect(foldsParts(e as unknown as KeyboardEvent)).toBe(true)
    expect(boardKey(e, 'card')).toBe('link')
    const taken = { ...e, defaultPrevented: true }
    expect(foldsParts(taken as unknown as KeyboardEvent)).toBe(false)
    expect(boardKey(taken, 'card')).toBeNull()
  })
})
