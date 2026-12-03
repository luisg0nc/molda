import { expect, test } from 'vitest'
import {
  cutBytes,
  DESCRIBE_TIMEOUT_MS,
  MAX_LIBRARY_ENTRY_ID,
  MAX_LIBRARY_NAME,
  MAX_LIBRARY_WORDS_BYTES,
  moreWords,
  MOST_LIBRARIES,
  MOST_LIBRARY_ENTRIES,
  MOST_SENTENCE,
  oneLine,
  SEARCH_TIMEOUT_MS,
  useSentence
} from './library'

test("the limits are the contract's", () => {
  expect([MOST_LIBRARIES, MOST_LIBRARY_ENTRIES, MAX_LIBRARY_WORDS_BYTES, SEARCH_TIMEOUT_MS, DESCRIBE_TIMEOUT_MS]).toEqual([8, 50, 4096, 5000, 10000])
})

test('more is worded as the room and the tool say it', () => {
  expect(moreWords(12)).toBe('12 more, narrow the search')
})

test('a text over its bytes is cut at a whole character, in the bytes', () => {
  expect(cutBytes('short', 4096)).toBe('short')
  const long = 'é'.repeat(5000)
  const cut = cutBytes(long, MAX_LIBRARY_WORDS_BYTES)
  expect(Buffer.byteLength(cut)).toBeLessThanOrEqual(MAX_LIBRARY_WORDS_BYTES)
  expect(cut.endsWith('…')).toBe(true)
  expect(cut).not.toContain('�')
  // A character of four bytes is not split.
  expect(Buffer.byteLength(cutBytes('😀'.repeat(2000), 4096))).toBeLessThanOrEqual(4096)
})

test('a line is one line', () => {
  expect(oneLine('  a\n\tb   c ')).toBe('a b c')
})

test("the sentence names the item, the entry, its library and toolkit, then the toolkit's own words", () => {
  const sentence = useSentence({ item: 'bracket', entry: { id: 'iso-4762', name: 'ISO 4762' }, library: 'Screws', toolkit: 'Alpha', use: 'Make an ISO 4762 screw at the size asked.\nThen place it.' })
  expect(sentence).toBe('In bracket, use "ISO 4762" (iso-4762) from the Screws library of Alpha. Make an ISO 4762 screw at the size asked.\nThen place it.')
})

test("the sentence never passes what the box takes: the toolkit's words are cut, the host's are not", () => {
  const sentence = useSentence({
    item: 'bracket',
    entry: { id: 'x'.repeat(MAX_LIBRARY_ENTRY_ID), name: 'n'.repeat(MAX_LIBRARY_NAME) },
    library: 'L'.repeat(500),
    toolkit: 'T'.repeat(500),
    use: 'word '.repeat(1000)
  })
  expect(sentence.length).toBeLessThanOrEqual(MOST_SENTENCE)
  expect(sentence.startsWith('In bracket, use "')).toBe(true)
  expect(sentence.endsWith('…')).toBe(true)
})
