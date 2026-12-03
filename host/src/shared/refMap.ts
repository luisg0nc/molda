// The ref map: the JSON beside an item's scene content that says which node of the glTF file, or which triangles of
// one, are which ref. It holds the rest of a ref, since the content does not know the id of the item it is drawn for.

import { z } from 'zod'
import { isRest, MAX_REST } from './ref'

export interface RefMap {
  format: 1
  /** A glTF node's name to the rest of a ref. */
  nodes: Record<string, string>
  /** The triangles `[from, to)` of a node's mesh, and the rest of their ref. */
  ranges: Array<{ node: string; from: number; to: number; ref: string }>
  /** Another name for what the map already names: each leads to 1 to 64 rests the map names by a node or a range. */
  aliases?: Record<string, string[]>
}

const REST_MUST = `must be the rest of a ref: not empty, with no white space, at most ${MAX_REST} characters`
const rest = z.string({ error: REST_MUST }).refine(isRest, { error: REST_MUST })

const COUNT_MUST = 'must be a whole number, 0 or more'
const count = z.int({ error: COUNT_MUST }).min(0, { error: COUNT_MUST })

const range = z
  .object(
    { node: z.string({ error: 'must be a string' }), from: count, to: count, ref: rest },
    { error: 'must be an object with a node, from, to and a ref' }
  )
  .refine((r) => r.from < r.to, { error: 'must have from before to' })

/** The most ranges a map may have: it is a toolkit's word, and main and the window both work through it. */
const MOST_RANGES = 100_000

/** The most aliases a map may have, and the most rests one leads to. */
const MOST_ALIASES = 2000
const MOST_LEAD = 64

const LEAD_MUST = `must be a list of 1 to ${MOST_LEAD} rests`

const schema: z.ZodType<RefMap> = z
  .object(
    {
      format: z.literal(1, { error: 'must be 1' }),
      nodes: z.record(z.string(), rest, { error: 'must be an object of node names' }),
      ranges: z.array(range, { error: 'must be a list' }).max(MOST_RANGES, { error: `must hold at most ${MOST_RANGES}` }),
      aliases: z
        .record(z.string(), z.array(z.string({ error: REST_MUST }), { error: LEAD_MUST }).min(1, { error: LEAD_MUST }).max(MOST_LEAD, { error: LEAD_MUST }), {
          error: 'must be an object of names to lists of rests'
        })
        .optional()
    },
    { error: 'the ref map must be an object' }
  )
  .superRefine((map, ctx) => {
    if (!map.aliases) return
    const names = Object.keys(map.aliases)
    if (names.length > MOST_ALIASES) {
      ctx.addIssue({ code: 'custom', path: ['aliases'], message: `must hold at most ${MOST_ALIASES}` })
      return
    }
    const named = new Set([...Object.values(map.nodes), ...map.ranges.map((r) => r.ref)])
    for (const name of names) {
      if (!isRest(name)) ctx.addIssue({ code: 'custom', path: ['aliases', name], message: REST_MUST })
      else if (named.has(name)) ctx.addIssue({ code: 'custom', path: ['aliases', name], message: 'is a name the map gives already' })
      map.aliases[name].forEach((lead, i) => {
        const path = ['aliases', name, i]
        if (!isRest(lead)) ctx.addIssue({ code: 'custom', path, message: REST_MUST })
        else if (Object.hasOwn(map.aliases!, lead)) ctx.addIssue({ code: 'custom', path, message: 'is another alias: an alias leads to what the map names' })
        else if (!named.has(lead)) ctx.addIssue({ code: 'custom', path, message: 'is not named by the map: it must be a node or a range of it' })
      })
    }
  })

/** `['ranges', 0, 'to']` as `ranges[0].to`. */
const where = (path: PropertyKey[]): string =>
  path.map((key, i) => (typeof key === 'number' ? `[${key}]` : `${i ? '.' : ''}${String(key)}`)).join('')

/** Reads the parsed JSON of a ref map. It never throws; `problem` is one line, the first thing wrong. */
export function readRefMap(value: unknown): { ok: true; map: RefMap } | { ok: false; problem: string } {
  const read = schema.safeParse(value)
  if (read.success) return { ok: true, map: read.data }
  const [issue] = read.error.issues
  return { ok: false, problem: issue.path.length ? `${where(issue.path)} ${issue.message}` : issue.message }
}

/** The ranges of one node, made ready to be looked up. */
interface NodeRanges {
  /** Where any of them begins or ends, in order. */
  bounds: number[]
  /** `held[i]` is the ref of the triangles from `bounds[i]` to the next bound; none where no range is. */
  held: Array<string | undefined>
}

/** The place of the first of these sorted numbers that is over `value`. */
function firstOver(sorted: number[], value: number): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (sorted[middle] > value) high = middle
    else low = middle + 1
  }
  return low
}

/** Each stretch between bounds takes the first range of the list that holds it. */
function readyRanges(ranges: RefMap['ranges']): NodeRanges {
  const bounds = [...new Set(ranges.flatMap((r) => [r.from, r.to]))].sort((a, b) => a - b)
  const placeOf = new Map(bounds.map((bound, i) => [bound, i]))
  const held = new Array<string | undefined>(bounds.length)
  // `after[i]` leads to the first stretch from `i` on that no range has yet, so that none is passed over twice.
  const after = bounds.map((_, i) => i)
  const free = (from: number): number => {
    let at = from
    while (after[at] !== at) at = after[at] = after[after[at]]
    return at
  }
  for (const { from, to, ref } of ranges) {
    const end = placeOf.get(to)!
    for (let at = free(placeOf.get(from)!); at < end; at = free(at + 1)) {
      held[at] = ref
      after[at] = at + 1
    }
  }
  return { bounds, held }
}

/** By a map's list of ranges, which is not changed once the map is read: its ranges by node, made ready once. */
const indexes = new WeakMap<RefMap['ranges'], Map<string, NodeRanges>>()

function rangesOf(map: RefMap, node: string): NodeRanges | undefined {
  let index = indexes.get(map.ranges)
  if (!index) {
    const byNode = new Map<string, RefMap['ranges']>()
    for (const one of map.ranges) {
      const of = byNode.get(one.node)
      if (of) of.push(one)
      else byNode.set(one.node, [one])
    }
    index = new Map([...byNode].map(([name, ranges]) => [name, readyRanges(ranges)]))
    indexes.set(map.ranges, index)
  }
  return index.get(node)
}

/**
 * The stretches `[from, to)`, in order, of the `count` triangles of a node's mesh that come after the `before` first
 * ones, cut wherever a range of the node begins or ends: one triangle answers for the ref of each. They are counted
 * from `before`.
 */
export function stretchesOf(map: RefMap, node: string, before: number, count: number): Array<[number, number]> {
  if (count === 0) return []
  const bounds = rangesOf(map, node)?.bounds ?? []
  const cuts = [0]
  for (let i = firstOver(bounds, before); i < bounds.length && bounds[i] - before < count; i++) cuts.push(bounds[i] - before)
  cuts.push(count)
  return cuts.slice(0, -1).map((from, i) => [from, cuts[i + 1]])
}

/**
 * The rest of the ref at a triangle of a node's mesh, or of the node as a whole (`triangle` null): the first range
 * that holds the triangle, and else the node's own. Null where the map says nothing.
 */
export function refAt(map: RefMap, node: string, triangle: number | null): string | null {
  const ranges = triangle === null ? undefined : rangesOf(map, node)
  const held = ranges?.held[firstOver(ranges.bounds, triangle!) - 1]
  if (held !== undefined) return held
  // A node may be named `constructor`: only what the map itself has is its.
  return Object.hasOwn(map.nodes, node) ? map.nodes[node] : null
}

/**
 * The rest of the ref at a triangle of a mesh, given the names of the nodes it is in, its own first: what the map says
 * of its node, a range before the node's own, and else what it says of the nearest node above. Ranges are of a node's
 * own mesh, so none above reaches down.
 */
export function restAt(map: RefMap, nodes: string[], triangle: number | null): string | null {
  for (const [i, node] of nodes.entries()) {
    const rest = refAt(map, node, i === 0 ? triangle : null)
    if (rest !== null) return rest
  }
  return null
}

// Aliases. One rule here, which the window's picking (`renderer/scene/picking.ts`) and main's centre of a ref
// (`main/refCentre.ts`) both ask: an alias is another name for what the map names, and no node of the tree of parts.

/** By map: the one-rest aliases, by the rest each leads to, the one whose name sorts first (by code unit). */
const picks = new WeakMap<RefMap, Map<string, string>>()

function picksOf(map: RefMap): Map<string, string> {
  let made = picks.get(map)
  if (!made) {
    made = new Map()
    for (const [name, leads] of Object.entries(map.aliases ?? {})) {
      if (leads.length !== 1) continue
      const held = made.get(leads[0])
      // `<` on strings compares by code unit, and no file order is read.
      if (held === undefined || name < held) made.set(leads[0], name)
    }
    picks.set(map, made)
  }
  return made
}

/** The rests the map has: what it names by a node or a range, and its aliases, sorted. */
export function restsOf(map: RefMap): string[] {
  return [...new Set([...Object.values(map.nodes), ...map.ranges.map((range) => range.ref), ...Object.keys(map.aliases ?? {})])].sort()
}

/** What a rest asked for names in the map's own rests: all an alias leads to, else the rest itself. */
export function wantedRests(map: RefMap, rest: string): Set<string> {
  return new Set(map.aliases && Object.hasOwn(map.aliases, rest) ? map.aliases[rest] : [rest])
}

/** What a click that finds this rest of the map answers: of the aliases of that rest alone, the one whose name sorts first, else the rest. */
export function pickedRest(map: RefMap, rest: string): string {
  return picksOf(map).get(rest) ?? rest
}

/** What a click at a triangle answers (`restAt`, then `pickedRest`); null where the map says nothing. */
export function pickedAt(map: RefMap, nodes: string[], triangle: number | null): string | null {
  const rest = restAt(map, nodes, triangle)
  return rest === null ? null : pickedRest(map, rest)
}
