import { describe, expect, test, vi } from 'vitest'
import { apartIn, fileKey, otherSpelling, sameFile } from './fileNames'

/** `<code point>><key>`: the micro sign, the long s, the sharp s, Greek and Cyrillic variant letters and ligatures. */
const JOINED = [
    '00B5>03BC', '00DF>0073 0073', '0149>02BC 006E', '017F>0073', '0345>03B9', '03C2>03C3', '03D0>03B2', '03D1>03B8', '03D5>03C6', '03D6>03C0',
    '03F0>03BA', '03F1>03C1', '03F5>03B5', '0587>0565 0582', '1C80>0432', '1C81>0434', '1C82>043E', '1C83>0441', '1C84>0442', '1C85>0442', '1C86>044A',
    '1C87>0463', '1C88>A64B', '1E9A>0061 02BE', '1E9B>1E61', '1E9E>0073 0073', '1F80>1F00 03B9', '1F81>1F01 03B9', '1F82>1F02 03B9', '1F83>1F03 03B9',
    '1F84>1F04 03B9', '1F85>1F05 03B9', '1F86>1F06 03B9', '1F87>1F07 03B9', '1F88>1F00 03B9', '1F89>1F01 03B9', '1F8A>1F02 03B9', '1F8B>1F03 03B9',
    '1F8C>1F04 03B9', '1F8D>1F05 03B9', '1F8E>1F06 03B9', '1F8F>1F07 03B9', '1F90>1F20 03B9', '1F91>1F21 03B9', '1F92>1F22 03B9', '1F93>1F23 03B9',
    '1F94>1F24 03B9', '1F95>1F25 03B9', '1F96>1F26 03B9', '1F97>1F27 03B9', '1F98>1F20 03B9', '1F99>1F21 03B9', '1F9A>1F22 03B9', '1F9B>1F23 03B9',
    '1F9C>1F24 03B9', '1F9D>1F25 03B9', '1F9E>1F26 03B9', '1F9F>1F27 03B9', '1FA0>1F60 03B9', '1FA1>1F61 03B9', '1FA2>1F62 03B9', '1FA3>1F63 03B9',
    '1FA4>1F64 03B9', '1FA5>1F65 03B9', '1FA6>1F66 03B9', '1FA7>1F67 03B9', '1FA8>1F60 03B9', '1FA9>1F61 03B9', '1FAA>1F62 03B9', '1FAB>1F63 03B9',
    '1FAC>1F64 03B9', '1FAD>1F65 03B9', '1FAE>1F66 03B9', '1FAF>1F67 03B9', '1FB2>1F70 03B9', '1FB3>03B1 03B9', '1FB4>03AC 03B9', '1FB7>1FB6 03B9',
    '1FBC>03B1 03B9', '1FC2>1F74 03B9', '1FC3>03B7 03B9', '1FC4>03AE 03B9', '1FC7>1FC6 03B9', '1FCC>03B7 03B9', '1FF2>1F7C 03B9', '1FF3>03C9 03B9',
    '1FF4>03CE 03B9', '1FF7>1FF6 03B9', '1FFC>03C9 03B9', 'FB00>0066 0066', 'FB01>0066 0069', 'FB02>0066 006C', 'FB03>0066 0066 0069',
    'FB04>0066 0066 006C', 'FB05>0073 0074', 'FB06>0073 0074', 'FB13>0574 0576', 'FB14>0574 0565', 'FB15>0574 056B', 'FB16>057E 0576', 'FB17>0574 056D'
]

describe('two names that are one file', () => {
  test.each([
    ['the same name', 'case-lid.stl', 'case-lid.stl'],
    ['capitals alone', 'case-Lid.stl', 'case-lid.stl'],
    ['an accented letter stored two ways', 'caf\u00e9.stl', 'cafe\u0301.stl'],
    ['both', 'Caf\u00c9.stl', 'cafe\u0301.stl'],
    ['a folder on the way', 'Parts/a.stl', 'parts/a.stl'],
    ['the micro sign and the Greek mu', '10µF.stl', '10μF.stl'],
    ['the long s and the s', 'ſ.stl', 's.stl'],
    ['the capital sharp s and the small one', 'Groẞ.stl', 'groß.stl'],
    ['the sharp s and two of s', 'groß.stl', 'gross.stl'],
    ['the capital sharp s and two of S', 'GROẞ.stl', 'GROSS.stl']
  ])('%s', (_what, one, other) => {
    expect(sameFile(one, other)).toBe(true)
    expect(fileKey(one)).toBe(fileKey(other))
  })

  test('names that differ in more are two files', () => {
    expect(sameFile('lid.stl', 'lid-2.stl')).toBe(false)
    expect(sameFile('cafe.stl', 'caf\u00e9.stl')).toBe(false)
  })

  test('the dotless i of Turkish is no i, in either capitals', () => {
    expect(sameFile('kapı.stl', 'kapi.stl')).toBe(false)
    expect(sameFile('kapı.stl', 'KAPI.stl')).toBe(false)
    expect(sameFile('KAPı.stl', 'kapı.stl')).toBe(true)
  })

  // Folding joins names that lowercasing alone kept apart. Each such joining has to be one of Unicode's case folding
  // (CaseFolding.txt, status C and F), which is what macOS's disk goes by: a name joined with no cause there is refused
  // for nothing. This is all of them, by code points, so that a change of the fold that joins anything else fails here.
  test('the only names the fold joins that lowercase letters alone kept apart are those of this table', () => {
    const lowercased = (name: string): string => name.normalize('NFC').toLowerCase().normalize('NFC')
    const hex = (text: string): string => [...text].map((one) => one.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ')
    /** Each code point whose key, between `before` and `after`, is not its lowercase one, with that key. */
    const joined = (before: string, after: string): string[] => {
      const found: string[] = []
      for (let code = 0; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue
        const name = `${before}${String.fromCodePoint(code)}${after}`
        const key = fileKey(name)
        if (key !== lowercased(name)) found.push(`${hex(String.fromCodePoint(code))}>${hex(key.slice(before.length, key.length - after.length))}`)
      }
      return found
    }
    expect(joined('', '')).toEqual(JOINED)
    // At the end of a word a capital sigma is lowercased to the final one, so there the other sigma is joined with it.
    expect(joined('a', '').filter((one) => !JOINED.includes(one))).toEqual(['03C3>03C2'])
    expect(joined('a', 'a')).toEqual(JOINED)
  })

  test('a key is its own key, whatever the letter', () => {
    const changed: string[] = []
    for (let code = 0; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue
      const key = fileKey(`a${String.fromCodePoint(code)}a`)
      if (fileKey(key) !== key) changed.push(code.toString(16))
    }
    expect(changed).toEqual([])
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
