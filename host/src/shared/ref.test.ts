import { describe, expect, test } from 'vitest'
import { ITEM_ID, itemIdProblem, MAX_REF, parseRef, RESERVED_IDS } from './ref'
import { linkIdProblem } from './links'

describe('parseRef', () => {
  test('reads an item and what follows it', () => {
    expect(parseRef('box/F12')).toEqual({ item: 'box', rest: 'F12' })
    expect(parseRef('box')).toEqual({ item: 'box', rest: null })
  })

  test('leaves the rest to the toolkit, slashes and all', () => {
    expect(parseRef('box-2/Lid/Face:3')).toEqual({ item: 'box-2', rest: 'Lid/Face:3' })
  })

  test.each(['', 'Box/F1', 'box/', 'box/a b', 'box/a\tb', 'box/a\n', 'box/a b', '/x', '2box', 'box /a', ' box'])(
    'takes %j for no ref', (ref) => {
      expect(parseRef(ref)).toBeNull()
    })

  test('takes a ref of 200 characters, and none of 201', () => {
    expect(MAX_REF).toBe(200)
    const longest = `box/${'a'.repeat(196)}`
    expect(parseRef(longest)).toEqual({ item: 'box', rest: 'a'.repeat(196) })
    expect(parseRef(`${longest}a`)).toBeNull()
  })

  test("takes an item's id of 40 characters, and none of 41", () => {
    expect(parseRef('a'.repeat(40))).not.toBeNull()
    expect(parseRef('a'.repeat(41))).toBeNull()
  })
})

describe('itemIdProblem', () => {
  test.each(['a', 'box', 'box-2', 'a'.repeat(40)])('has nothing to say of %j', (id) => {
    expect(ITEM_ID.test(id)).toBe(true)
    expect(itemIdProblem(id, ['lid'])).toBeNull()
  })

  test.each(['', 'Box', '2box', '-box', 'box_2', 'box 2', 'box/2', 'box\n', 'a'.repeat(41)])('says what an id is for %j', (id) => {
    expect(itemIdProblem(id, [])).toBe("An item's id is 1 to 40 small letters, digits and hyphens, a letter first.")
  })

  test.each(['map', 'assembly', 'scene', 'builds', 'export', 'exports', 'brief', 'shelf', 'project', 'history'])(
    'refuses %j to an item and to a link, in the same words', (id) => {
      const words = `"${id}" is a name MOLDA keeps, so no item or link can have it.`
      expect(itemIdProblem(id, [])).toBe(words)
      expect(linkIdProblem(id, [], [])).toBe(words)
    })

  test('keeps those ten and no more', () => {
    expect(RESERVED_IDS).toEqual(['map', 'assembly', 'scene', 'builds', 'export', 'exports', 'brief', 'shelf', 'project', 'history'])
  })

  test('says an id is taken', () => {
    expect(itemIdProblem('box', ['box'])).toBe('The id "box" is taken.')
  })

  test("says an id is a link's, since items and links share the ids", () => {
    expect(itemIdProblem('box-lid', ['box'], ['box-lid'])).toBe('"box-lid" is the id of a link.')
    expect(itemIdProblem('lid', ['box'], ['box-lid'])).toBeNull()
  })
})
