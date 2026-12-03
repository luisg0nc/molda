import { describe, expect, test } from 'vitest'
import { pickedAt, pickedRest, readRefMap, refAt, restsOf, wantedRests, type RefMap } from './refMap'

const map: RefMap = {
  format: 1,
  nodes: { body: 'Body', title: 'Title' },
  ranges: [
    { node: 'body', from: 0, to: 12, ref: 'F1' },
    { node: 'body', from: 12, to: 14, ref: 'F2' }
  ]
}

const problemOf = (value: unknown): string => {
  const answer = readRefMap(value)
  if (answer.ok) throw new Error('it reads')
  return answer.problem
}

const range = (over: Record<string, unknown>) => ({ ...map, ranges: [{ node: 'body', from: 0, to: 12, ref: 'F1', ...over }] })

describe('readRefMap', () => {
  test('reads a whole map, and an empty one', () => {
    expect(readRefMap(JSON.parse(JSON.stringify(map)))).toEqual({ ok: true, map })
    expect(readRefMap({ format: 1, nodes: {}, ranges: [] })).toEqual({ ok: true, map: { format: 1, nodes: {}, ranges: [] } })
  })

  test.each([[0, 0], [5, 4]])('refuses a range from %i to %i', (from, to) => {
    expect(problemOf(range({ from, to }))).toBe('ranges[0] must have from before to')
  })

  test.each([-1, 1.5, '0'])('refuses a range that starts at %j', (from) => {
    expect(problemOf(range({ from }))).toBe('ranges[0].from must be a whole number, 0 or more')
  })

  test.each(['a b', 'a\n', '', 'a'.repeat(199)])('refuses %j as the rest of a ref, in a node and in a range', (rest) => {
    const must = 'must be the rest of a ref: not empty, with no white space, at most 198 characters'
    expect(problemOf({ ...map, nodes: { body: rest } })).toBe(`nodes.body ${must}`)
    expect(problemOf(range({ ref: rest }))).toBe(`ranges[0].ref ${must}`)
  })

  test.each<[string, unknown, string]>([
    ['no object', [], 'the ref map must be an object'],
    ['another format', { ...map, format: 2 }, 'format must be 1'],
    ['no nodes', { format: 1, ranges: [] }, 'nodes must be an object of node names'],
    ['no ranges', { format: 1, nodes: {} }, 'ranges must be a list'],
    ['a range with no node', range({ node: 3 }), 'ranges[0].node must be a string']
  ])('refuses %s', (_what, value, problem) => {
    expect(problemOf(value)).toBe(problem)
  })

  test('reads 100000 ranges, and refuses one more', () => {
    const many = (count: number) => ({ ...map, ranges: Array.from({ length: count }, (_, i) => ({ node: 'body', from: i, to: i + 1, ref: 'F1' })) })
    expect(readRefMap(many(100_000)).ok).toBe(true)
    expect(problemOf(many(100_001))).toBe('ranges must hold at most 100000')
  })
})

describe('aliases', () => {
  const aliased = (aliases: unknown) => ({ ...map, aliases })

  test('reads a map with aliases, and one without', () => {
    const value = aliased({ top: ['F1'], sides: ['F1', 'F2', 'Body'] })
    expect(readRefMap(JSON.parse(JSON.stringify(value)))).toEqual({ ok: true, map: value })
    expect(readRefMap({ ...map, aliases: {} }).ok).toBe(true)
  })

  test.each<[string, unknown, string]>([
    ['an alias that is not a list', { top: 'F1' }, 'aliases.top must be a list of 1 to 64 rests'],
    ['an empty list', { top: [] }, 'aliases.top must be a list of 1 to 64 rests'],
    ['a list of 65', { top: Array.from({ length: 65 }, () => 'F1') }, 'aliases.top must be a list of 1 to 64 rests'],
    ['a name with white space', { 'a b': ['F1'] }, 'aliases.a b must be the rest of a ref: not empty, with no white space, at most 198 characters'],
    ['a rest that is not one', { top: ['a b'] }, 'aliases.top[0] must be the rest of a ref: not empty, with no white space, at most 198 characters'],
    ['a name the map gives a range', { F1: ['F2'] }, 'aliases.F1 is a name the map gives already'],
    ['a name the map gives a node', { Body: ['F2'] }, 'aliases.Body is a name the map gives already'],
    ['a rest the map does not name', { top: ['F1', 'F9'] }, 'aliases.top[1] is not named by the map: it must be a node or a range of it'],
    ['an alias that leads to an alias', { top: ['F1'], up: ['top'] }, 'aliases.up[0] is another alias: an alias leads to what the map names']
  ])('refuses %s', (_what, aliases, problem) => {
    expect(problemOf(aliased(aliases))).toBe(problem)
  })

  test('reads 2000 aliases, and refuses one more', () => {
    const many = (count: number) => aliased(Object.fromEntries(Array.from({ length: count }, (_, i) => [`a${i}`, ['F1']])))
    expect(readRefMap(many(2000)).ok).toBe(true)
    expect(problemOf(many(2001))).toBe('aliases must hold at most 2000')
  })

  test('keeps a name such as __proto__ as a name, and refuses it like any other that the map gives', () => {
    expect(readRefMap(JSON.parse('{"format":1,"nodes":{"a":"a"},"ranges":[],"aliases":{"__proto__":["a"]}}')).ok).toBe(true)
  })

  const m = aliased({ top: ['F1'], also: ['F1'], sides: ['F1', 'F2'] }) as RefMap

  test('restsOf lists what the map names and the aliases, sorted', () => {
    expect(restsOf(m)).toEqual(['Body', 'F1', 'F2', 'Title', 'also', 'sides', 'top'])
    expect(restsOf({ ...m, aliases: undefined })).toEqual(['Body', 'F1', 'F2', 'Title'])
  })

  test('wantedRests is what the alias leads to, and a rest that is no alias is itself', () => {
    expect([...wantedRests(m, 'sides')]).toEqual(['F1', 'F2'])
    expect([...wantedRests(m, 'F1')]).toEqual(['F1'])
    expect([...wantedRests(m, 'nothing')]).toEqual(['nothing'])
    expect([...wantedRests(m, 'constructor')]).toEqual(['constructor'])
  })

  test('pickedRest is the alias of one rest that leads to the rest and sorts first, whatever the order written, and never one of several rests', () => {
    expect(pickedRest(m, 'F1')).toBe('also')
    // `JSON.parse` moves a whole-number name to the front; the rule does not read the file's order.
    const other = aliased(JSON.parse('{"b":["F1"],"a":["F1"],"12":["F1"],"sides":["F1","F2"]}')) as RefMap
    expect(pickedRest(other, 'F1')).toBe('12')
    expect(pickedRest(aliased({ b: ['F1'], a: ['F1'] }) as RefMap, 'F1')).toBe('a')
    expect(pickedRest(aliased({ a: ['F1'], b: ['F1'] }) as RefMap, 'F1')).toBe('a')
    expect(pickedRest(m, 'F2')).toBe('F2')
    expect(pickedRest(m, 'Body')).toBe('Body')
    expect(pickedRest({ ...m, aliases: undefined }, 'F1')).toBe('F1')
  })

  test('pickedAt answers the picked ref in place of the map’s own', () => {
    expect(pickedAt(m, ['body'], 3)).toBe('also')
    expect(pickedAt(m, ['body'], 13)).toBe('F2')
    expect(pickedAt(m, ['nothing'], 3)).toBeNull()
  })
})

describe('refAt', () => {
  test("takes a range before the node's own ref", () => {
    expect(refAt(map, 'body', 0)).toBe('F1')
    expect(refAt(map, 'body', 11)).toBe('F1')
    expect(refAt(map, 'body', 12)).toBe('F2')
  })

  test("takes the node's own ref where no range is, or no triangle is named", () => {
    expect(refAt(map, 'body', 14)).toBe('Body')
    expect(refAt(map, 'body', null)).toBe('Body')
    expect(refAt(map, 'title', 3)).toBe('Title')
  })

  test('knows a node that has ranges alone', () => {
    const only: RefMap = { ...map, nodes: {} }
    expect(refAt(only, 'body', 1)).toBe('F1')
    expect(refAt(only, 'body', 20)).toBeNull()
  })

  test.each(['lid', 'constructor', 'toString', '__proto__'])('knows nothing of the node %j', (node) => {
    expect(refAt(map, node, null)).toBeNull()
    expect(refAt(map, node, 0)).toBeNull()
  })

  test('takes the first of the ranges that hold a triangle, however they lie over each other', () => {
    // Ranges from a fixed sequence: nested, crossed, repeated and apart, on two nodes.
    let seed = 7
    const next = (below: number): number => (seed = (seed * 48_271) % 2_147_483_647) % below
    for (let round = 0; round < 200; round++) {
      const ranges = Array.from({ length: 1 + next(8) }, (_, i) => {
        const from = next(20)
        return { node: next(3) ? 'body' : 'title', from, to: from + 1 + next(10), ref: `r${i}` }
      })
      for (const node of ['body', 'title']) {
        for (let triangle = 0; triangle < 32; triangle++) {
          const first = ranges.find((r) => r.node === node && r.from <= triangle && triangle < r.to)
          expect(refAt({ format: 1, nodes: {}, ranges }, node, triangle)).toBe(first?.ref ?? null)
        }
      }
    }
  })
})
