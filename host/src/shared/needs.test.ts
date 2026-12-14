import { describe, expect, it } from 'vitest'
import { MOST_NEEDS, MOST_NEEDS_KEPT, NEEDS_TIMEOUT_MS, readNeeds } from './needs'

const line = (over: Record<string, unknown> = {}) => ({ key: 'k', group: 'buy', count: 2, name: 'A thing', ...over })
const only = (over: Record<string, unknown>, lasting?: (rest: string) => boolean) => {
  const read = readNeeds([line(over)], 'a', lasting)
  expect(read?.leftOut).toBe(0)
  return read?.needs[0]
}

describe('readNeeds', () => {
  it('has its limits', () => {
    expect([MOST_NEEDS, NEEDS_TIMEOUT_MS, MOST_NEEDS_KEPT]).toEqual([500, 5_000, 500])
  })

  it('is null for what is no array, and empty for an empty one', () => {
    expect(readNeeds('x', 'a')).toBeNull()
    expect(readNeeds({ length: 0 }, 'a')).toBeNull()
    expect(readNeeds([], 'a')).toEqual({ needs: [], leftOut: 0 })
  })

  it('keeps a whole line with the contract fields alone', () => {
    const whole = {
      key: 'k1',
      same: 'example:bolt',
      ref: 'a/body',
      group: 'order',
      count: 3,
      unit: 'm',
      name: 'A bolt',
      words: 'More',
      supplier: { name: 'Shop', id: 'S1', url: 'https://x.test/p' }
    }
    expect(readNeeds([{ ...whole, price: 3 }], 'a', (r) => r === 'body')).toEqual({ needs: [whole], leftOut: 0 })
  })

  it.each([
    ['NaN', { count: NaN }],
    ['0', { count: 0 }],
    ['-1', { count: -1 }],
    ['Infinity', { count: Infinity }],
    ['over 1e9', { count: 1e9 + 1 }],
    ['a string', { count: '2' }],
    ['another group', { group: 'rent' }],
    ['a key with a space', { key: 'a b' }],
    ['an empty key', { key: '' }],
    ['a key of 101 characters', { key: 'k'.repeat(101) }],
    ['a key with a non-ASCII character', { key: 'é' }],
    ['a blank name', { name: '  \n ' }],
    ['no name', { name: undefined }]
  ])('leaves a line out and counts it: %s', (_, over) => {
    expect(readNeeds([line(over)], 'a')).toEqual({ needs: [], leftOut: 1 })
  })

  it('leaves out what is no object', () => {
    expect(readNeeds([null, 3, 'x', [], undefined], 'a')).toEqual({ needs: [], leftOut: 5 })
  })

  it('keeps a key of 100 characters', () => {
    expect(only({ key: 'k'.repeat(100) })?.key).toHaveLength(100)
  })

  it('keeps the first of a key seen twice', () => {
    const read = readNeeds([line({ name: 'first' }), line({ name: 'second' })], 'a')
    expect(read?.needs.map((n) => n.name)).toEqual(['first'])
    expect(read?.leftOut).toBe(1)
  })

  it('drops a same that breaks the key rule, and keeps the line', () => {
    expect(only({ same: 'a b' })).not.toHaveProperty('same')
    expect(only({ same: '' })).not.toHaveProperty('same')
    expect(only({ same: 7 })).not.toHaveProperty('same')
    expect(only({ same: 'ok:1' })?.same).toBe('ok:1')
  })

  it('keeps a ref the kind lasts, and drops any other', () => {
    const lasting = (rest: string) => rest === 'body'
    expect(only({ ref: 'a/body' }, lasting)?.ref).toBe('a/body')
    expect(only({ ref: 'a/face' }, lasting)).not.toHaveProperty('ref')
    expect(only({ ref: 'b/body' }, lasting)).not.toHaveProperty('ref')
    expect(only({ ref: 'a' }, lasting)).not.toHaveProperty('ref')
    expect(only({ ref: 'a/body' })).not.toHaveProperty('ref')
    expect(only({ ref: 3 }, lasting)).not.toHaveProperty('ref')
  })

  it('makes a name one line and cuts it', () => {
    expect(only({ name: 'two\n  lines' })?.name).toBe('two lines')
    const cut = only({ name: 'x'.repeat(500) })?.name
    expect(cut).toHaveLength(120)
    expect(cut?.endsWith('…')).toBe(true)
  })

  it('cuts words and unit', () => {
    expect(only({ words: 'w'.repeat(3000) })?.words).toHaveLength(2000)
    expect(only({ unit: 'u'.repeat(50) })?.unit).toHaveLength(20)
    expect(only({ unit: ' \n ' })).not.toHaveProperty('unit')
    expect(only({ words: '' })).not.toHaveProperty('words')
  })

  it('holds a supplier to its rules', () => {
    expect(only({ supplier: { name: 'Shop', url: 'javascript:alert(1)' } })?.supplier).toEqual({ name: 'Shop' })
    expect(only({ supplier: { name: 'Shop', url: 'https://x.test/p' } })?.supplier).toEqual({ name: 'Shop', url: 'https://x.test/p' })
    expect(only({ supplier: { name: 'Shop', url: 'http://x.test/p' } })?.supplier?.url).toBe('http://x.test/p')
    expect(only({ supplier: { name: 'Shop', url: 'https://x.test/' + 'p'.repeat(2000) } })?.supplier).toEqual({ name: 'Shop' })
    expect(only({ supplier: { name: 'Shop', url: 'not a url' } })?.supplier).toEqual({ name: 'Shop' })
    expect(only({ supplier: { name: '  ' } })).not.toHaveProperty('supplier')
    expect(only({ supplier: { id: 'x' } })).not.toHaveProperty('supplier')
    expect(only({ supplier: 'Shop' })).not.toHaveProperty('supplier')
    expect(only({ supplier: { name: 'S\n  hop', id: 'i'.repeat(300) } })?.supplier).toEqual({ name: 'S hop', id: `${'i'.repeat(119)}…` })
  })

  it('keeps 500 lines and counts the rest', () => {
    const lines = Array.from({ length: 600 }, (_, i) => line({ key: `k${i}` }))
    const read = readNeeds(lines, 'a')
    expect(read?.needs).toHaveLength(500)
    expect(read?.leftOut).toBe(100)
    expect(read?.needs[499]?.key).toBe('k499')
  })

  it('reads junk quickly', () => {
    const junk = Array.from({ length: 10_000 }, (_, i) => (i % 2 ? { key: 'a b' } : i))
    const start = performance.now()
    expect(readNeeds(junk, 'a')).toEqual({ needs: [], leftOut: 10_000 })
    expect(performance.now() - start).toBeLessThan(200)
  })
})
