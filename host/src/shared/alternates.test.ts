import { describe, expect, test } from 'vitest'
import { alternateNames, alternatesProblem, MOST_ALTERNATES } from './alternates'

const content = { glb: '/out/a.glb', version: '1' }
const one = (name: string, label = 'As printed') => ({ name, label, content })

describe("the rules of a build's alternates", () => {
  test('takes none, and up to eight of their own names', () => {
    expect(MOST_ALTERNATES).toBe(8)
    expect(alternatesProblem([])).toBeNull()
    expect(alternatesProblem(['a', 'b-2', 'c', 'printables'].map((name) => one(name)))).toBeNull()
  })

  test('takes eight and refuses a ninth', () => {
    expect(alternatesProblem(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name) => one(name)))).toBeNull()
    expect(alternatesProblem(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name) => one(name)))).toBe('answered 9 alternates; a build has at most 8')
  })

  test('refuses two of one name', () => {
    expect(alternatesProblem([one('flat'), one('flat', 'Another')])).toBe('answered two alternates named "flat"')
  })

  test.each(['As printed', 'Flat', '2d', '-a', 'a_b', '', 'scene'])('refuses the name %j, which is no panel id', (name) => {
    expect(alternatesProblem([one(name)])).toBe(
      `answered an alternate whose name is not written as a panel's id (small letters, digits or hyphens, a letter first, and not "scene"): ${JSON.stringify(name)}`
    )
  })

  test.each(['', '   ', 'x'.repeat(41), 'two\nlines'])('refuses the label %j', (label) => {
    expect(alternatesProblem([one('flat', label)])).toBe('answered the alternate "flat" with a label that is not 1 to 40 characters on one line')
  })

  test('takes a label of 40 characters', () => {
    expect(alternatesProblem([one('flat', 'x'.repeat(40))])).toBeNull()
  })

  test.each(['refs', 'covers'])('refuses a content with %s, which an alternate has none of', (field) => {
    expect(alternatesProblem([{ ...one('flat'), content: { ...content, [field]: field === 'covers' ? true : '/out/refs.json' } }])).toBe(
      `answered the alternate "flat" with a content that has ${field}, which an alternate has none of`
    )
  })

  test('takes a space the host knows, and no other', () => {
    expect(alternatesProblem([{ ...one('flat'), content: { ...content, space: 'gltf' } }])).toBeNull()
    expect(alternatesProblem([{ ...one('flat'), content: { ...content, space: 'cm' } }])).toBe(
      `answered the alternate "flat" with a space that is neither 'mm-z-up' nor 'gltf'`
    )
  })

  test.each([null, 'flat', {}, [null], [{ name: 'flat', label: 'Flat' }], [{ name: 'flat', label: 'Flat', content: { glb: 'a' } }]])(
    'refuses %j, which is no list of alternates',
    (given) => {
      expect(alternatesProblem(given)).not.toBeNull()
    }
  )

  test('says the names and labels of those of a record, in order, and none for a record with none', () => {
    expect(alternateNames({ alternates: [one('flat', 'Flat'), one('open', 'Open')] })).toEqual([{ name: 'flat', label: 'Flat' }, { name: 'open', label: 'Open' }])
    expect(alternateNames({})).toEqual([])
    expect(alternateNames(undefined)).toEqual([])
  })
})
