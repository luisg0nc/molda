import { describe, expect, test, vi } from 'vitest'
import { apartIn, fileKey, otherSpelling, sameFile } from './fileNames'

describe('two names that are one file', () => {
  test.each([
    ['the same name', 'case-lid.stl', 'case-lid.stl'],
    ['capitals alone', 'case-Lid.stl', 'case-lid.stl'],
    ['an accented letter stored two ways', 'caf\u00e9.stl', 'cafe\u0301.stl'],
    ['both', 'Caf\u00c9.stl', 'cafe\u0301.stl'],
    ['a folder on the way', 'Parts/a.stl', 'parts/a.stl']
  ])('%s', (_what, one, other) => {
    expect(sameFile(one, other)).toBe(true)
    expect(fileKey(one)).toBe(fileKey(other))
  })

  test('names that differ in more are two files', () => {
    expect(sameFile('lid.stl', 'lid-2.stl')).toBe(false)
    expect(sameFile('cafe.stl', 'caf\u00e9.stl')).toBe(false)
  })

  test("the fold takes no locale: a Turkish computer's I is the same I", () => {
    const spy = vi.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(() => 'changed')
    expect(fileKey('LID')).toBe('lid')
    spy.mockRestore()
  })

  test('what sets two names apart is said', () => {
    expect(apartIn('Lid', 'lid')).toBe('in capital letters')
    expect(apartIn('caf\u00e9', 'cafe\u0301')).toBe('in how an accented letter is stored')
  })
})

test('the other spelling of a name among others: the one that is the same file and is not it', () => {
  expect(otherSpelling(['a', 'Todo', 'b'], 'todo')).toBe('Todo')
  expect(otherSpelling(['todo', 'TODO'], 'todo')).toBe('TODO')
  expect(otherSpelling(['todo', 'todos'], 'todo')).toBeNull()
  expect(otherSpelling([], 'todo')).toBeNull()
})
