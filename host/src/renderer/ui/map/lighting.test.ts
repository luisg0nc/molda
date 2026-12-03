import { describe, expect, test } from 'vitest'
import { litBy } from './lighting'
import { layoutMap } from './ranks'

const links = [
  { id: 'one', a: 'lid', b: 'box' },
  { id: 'two', a: 'lamp', b: 'lid' },
  { id: 'gone', a: 'box', b: 'missing' }
]
const items = ['box', 'lid', 'lamp', 'study', 'alone'].map((id) => ({ id, placedWith: null, reads: id === 'study' ? ['box'] : [] }))
const laid = layoutMap({ items, links: links.map((one) => ({ ...one, joined: one.b !== 'missing' })) })
const lit = (target: Parameters<typeof litBy>[0]) => {
  const of = litBy(target, links, laid)
  return of && { items: [...of.items].sort(), links: [...of.links].sort(), wires: [...of.wires].sort() }
}

describe('what is lit with what is pointed at', () => {
  test('with an item: its links with both their cables, what it reads and what reads it, and what all those reach', () => {
    expect(lit({ item: 'box' })).toEqual({ items: ['box', 'lid', 'study'], links: ['gone', 'one'], wires: ['one a', 'one b', 'read study box'] })
  })

  test('with a link’s tag: its two cables and its two items, and no more', () => {
    expect(lit({ link: 'two' })).toEqual({ items: ['lamp', 'lid'], links: ['two'], wires: ['two a', 'two b'] })
  })

  test('with an item joined to nothing, itself alone; with nothing, nothing', () => {
    expect(lit({ item: 'alone' })).toEqual({ items: ['alone'], links: [], wires: [] })
    expect(lit(null)).toBeNull()
  })

  test('says what is pointed at itself, and nothing of what has gone', () => {
    expect(litBy({ item: 'box' }, links, laid)!.of('item', 'box')).toBe('source')
    expect(litBy({ item: 'box' }, links, laid)!.of('item', 'lid')).toBe('lit')
    expect(litBy({ item: 'box' }, links, laid)!.of('link', 'two')).toBeUndefined()
    expect(lit({ link: 'removed' })).toBeNull()
    expect(lit({ item: 'removed' })).toBeNull()
  })
})
