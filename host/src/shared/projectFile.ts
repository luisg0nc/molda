// `molda.json`, the file at a project's root that says what the project holds: its text read and written, with no disk.
// A key this MOLDA does not know is kept, at the level it was found, so that a write loses none. An item or a link that
// cannot be read is left out, and `problems` says so: whoever writes the file must know that the write would drop it.
// A number that would come back as another is a problem too: whoever writes the file would change it.

import type { Frame } from '@molda/sdk'
import { z } from 'zod'
import { linkIdProblem, saysProblem } from './links'
import { ITEM_ID, itemIdProblem } from './ref'

export const PROJECT_FILE = 'molda.json'
export const PROJECT_FORMAT = 1

export interface ItemEntry {
  id: string
  toolkit: string
  kind: string
  /** The item's folder, in the project's: its id. */
  folder: string
  /** Where it stands in the Assembly; null for one that is not placed, whose entry has no `frame`. */
  frame: Frame | null
  /** `true` for a reference (`ItemInfo.reference`), and absent otherwise: the key is never written as false. */
  reference?: true
  /** The keys of the item that this MOLDA does not know. */
  extra: Record<string, unknown>
}

export interface LinkEntry {
  /** As an item's id is written: no item's id, and none of `RESERVED_IDS`. */
  id: string
  /** Item ids, not the same one. Either may be of an item that is gone. */
  a: string
  b: string
  /** What `a` does to `b`, read as "a <says> b": 1 to 40 characters on one line, such as "sits in". */
  says: string
  /** Who made it, or last changed its words (`Links` alone sets it). A link with none is nobody's. */
  by?: 'person' | 'agent'
  /** The keys of the link that this MOLDA does not know. */
  extra: Record<string, unknown>
}

export interface ProjectFile {
  format: 1
  name: string
  /** The ids of the toolkits switched on. */
  toolkits: string[]
  items: ItemEntry[]
  links: LinkEntry[]
  /** The keys of the file that this MOLDA does not know. */
  extra: Record<string, unknown>
}

const FILE_KEYS = ['format', 'name', 'toolkits', 'items', 'links']
const ITEM_KEYS = ['id', 'toolkit', 'kind', 'folder', 'frame']
const LINK_KEYS = ['id', 'a', 'b', 'says', 'by']

const TOOLKITS_MUST = 'toolkits must be a list of toolkit ids'

// Each message is the whole of what is said, so it names its key. `format` is looked at before these.
const fileSchema = z.object({
  name: z.string({ error: 'name must be a string' }),
  toolkits: z.array(z.string({ error: TOOLKITS_MUST }), { error: TOOLKITS_MUST }),
  items: z.array(z.unknown(), { error: 'items must be a list' }),
  links: z.array(z.unknown(), { error: 'links must be a list' }).default([])
})

const filled = (key: string) => {
  const error = `its ${key} must be a string that is not empty`
  return z.string({ error }).min(1, { error })
}

const vec3 = z.tuple([z.number(), z.number(), z.number()])

const itemSchema = z.object(
  {
    id: z.string({ error: 'its id must be a string' }),
    toolkit: filled('toolkit'),
    kind: filled('kind'),
    // Held to the id once the id has been read.
    folder: z.unknown().optional(),
    // Strict: a key inside a frame has nowhere to be kept, and a read that passed over it would lose it at the next write.
    frame: z.strictObject({ position: vec3, rotation: vec3 }).optional()
  },
  { error: 'it is not an object' }
)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The entries of `value` whose key is not in `known`. `fromEntries` makes even `__proto__` a key like any other. */
const unknownKeys = (value: object, known: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !known.includes(key)))

const FRAME_MUST = 'its frame must be a position and a rotation, each three numbers, and nothing else'

/** The first thing wrong, in the words of its schema. A frame has one thing to say, whatever in it is wrong. */
const firstProblem = (error: z.ZodError): string => {
  const [issue] = error.issues
  return issue.path[0] === 'frame' ? FRAME_MUST : issue.message
}

/** One item, or why it is none. `taken` are the ids of the items read before it. */
function readItem(value: unknown, taken: string[]): ItemEntry | { problem: string } {
  const read = itemSchema.safeParse(value)
  if (!read.success) return { problem: `${firstProblem(read.error)}.` }
  const { id, toolkit, kind, folder, frame } = read.data
  const why = itemIdProblem(id, taken)
  if (why !== null) return { problem: why }
  if (folder !== id) return { problem: `its folder must be its id, "${id}".` }
  // Only `true` is a reference. Any other value is a key this MOLDA does not know, kept as it is written.
  const reference = (value as { reference?: unknown }).reference === true
  const extra = unknownKeys(value as object, reference ? [...ITEM_KEYS, 'reference'] : ITEM_KEYS)
  return { id, toolkit, kind, folder: id, frame: frame ?? null, ...(reference ? { reference: true as const } : {}), extra }
}

const itemIdAt = (key: string) => {
  const error = `its ${key} must be an item's id`
  return z.string({ error }).regex(ITEM_ID, { error })
}

const linkSchema = z.object(
  {
    id: z.string({ error: 'its id must be a string' }),
    a: itemIdAt('a'),
    b: itemIdAt('b'),
    // Held to its words by `saysProblem`.
    says: z.unknown().optional(),
    // A maker that is not known leaves the link out, so that a write never takes from it what a later MOLDA said.
    by: z.enum(['person', 'agent'], { error: 'its by must be "person" or "agent"' }).optional()
  },
  { error: 'it is not an object' }
)

/** One link, or why it is none. `taken` are the ids of the links read before it, `items` those of the items. */
function readLink(value: unknown, taken: string[], items: string[]): LinkEntry | { problem: string } {
  const read = linkSchema.safeParse(value)
  if (!read.success) return { problem: `${read.error.issues[0].message}.` }
  const { id, a, b, says, by } = read.data
  const why = linkIdProblem(id, taken, items) ?? (a === b ? `its a and b must be two items, and both are "${a}".` : saysProblem(says))
  if (why !== null) return { problem: why }
  return { id, a, b, says: says as string, ...(by ? { by } : {}), extra: unknownKeys(value as object, LINK_KEYS) }
}

/** The most numbers named of those a write would change, and the most characters said of one, and of its name. */
const MOST_NUMBERS = 5
const NUMBER_SAID = 60
const NAME_SAID = 80

/** A string, a number, or a mark that says where in a JSON text one is. `true`, `false` and `null` need no place. */
const JSON_TOKEN = /"[^"\\]*(?:\\.[^"\\]*)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}[\]:,]/g

/**
 * The value a decimal number writes, in one way for each value: its digits with no zero at either end, and the power
 * of ten of the last. Null for what is no number. Zero has no sign: -0 loses nothing as 0.
 */
function decimal(number: string): string | null {
  const parts = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(number)
  if (!parts) return null
  const [, sign, whole, fraction = '', power = '0'] = parts
  const digits = whole + fraction
  let from = 0
  let to = digits.length
  while (from < to && digits[from] === '0') from++
  if (from === to) return '0'
  while (digits[to - 1] === '0') to--
  return `${sign}${digits.slice(from, to)}e${Number(power) - fraction.length + digits.length - to}`
}

const cut = (value: string, most: number): string => (value.length > most ? `${value.slice(0, most)}…` : value)

/** `['items', 0, 'serial']` as `items[0].serial`; a key that is no plain word is quoted. */
const fieldName = (path: Array<string | number>): string =>
  path
    .map((key, i) => (typeof key === 'number' ? `[${key}]` : /^[\w-]+$/.test(key) ? `${i ? '.' : ''}${key}` : `[${JSON.stringify(key)}]`))
    .join('')

/**
 * A line for each number of a JSON text that a parse and a write do not give back as the same number, such as an
 * integer past the safe ones, which is rounded. The text must be JSON that parses.
 */
function changedNumbers(text: string): string[] {
  const lines: string[] = []
  let more = 0
  // For each object and list open here, the key or the place that is being read in it; null before an object's key.
  const open: Array<{ list: boolean; at: string | number | null }> = []
  for (const [token] of text.matchAll(JSON_TOKEN)) {
    const top = open.at(-1)
    if (token === '{') open.push({ list: false, at: null })
    else if (token === '[') open.push({ list: true, at: 0 })
    else if (token === '}' || token === ']') open.pop()
    else if (token === ',') {
      if (top) top.at = top.list ? (top.at as number) + 1 : null
    } else if (token.startsWith('"')) {
      if (top && !top.list && top.at === null) top.at = JSON.parse(token) as string
    } else if (token !== ':') {
      const written = JSON.stringify(Number(token))
      if (written === token || decimal(written) === decimal(token)) continue
      if (lines.length === MOST_NUMBERS) more++
      else {
        const name = open.length ? cut(fieldName(open.map((one) => one.at!)), NAME_SAID) : 'the file'
        lines.push(`${name} is ${cut(token, NUMBER_SAID)}, a number MOLDA would write back as ${written}.`)
      }
    }
  }
  if (more) lines.push(`${more} more numbers would not be written back as they are.`)
  return lines
}

/**
 * Reads the text of a `molda.json`. It never throws. `ok: false` is a file this MOLDA cannot read at all, and
 * `problem` says why, as the end of a sentence. `problems` has one line for each item and link that was left out, and
 * for the numbers a write would change.
 */
export function readProjectFile(
  text: string
): { ok: true; file: ProjectFile; problems: string[] } | { ok: false; problem: string } {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { ok: false, problem: `it is not JSON: ${(e as Error).message.replace(/\s+/g, ' ')}` }
  }
  if (!isObject(value)) return { ok: false, problem: 'it is not a JSON object' }
  // Before the rest: a later format may have changed any of it.
  if (value.format !== PROJECT_FORMAT) {
    const found = value.format === undefined ? 'it has no format' : `its format is ${JSON.stringify(value.format)}`
    return { ok: false, problem: `${found}, and this MOLDA reads format ${PROJECT_FORMAT}` }
  }
  const read = fileSchema.safeParse(value)
  if (!read.success) return { ok: false, problem: read.error.issues[0].message }

  const items: ItemEntry[] = []
  const problems: string[] = changedNumbers(text)
  read.data.items.forEach((raw, i) => {
    const item = readItem(raw, items.map((other) => other.id))
    if ('problem' in item) problems.push(`items[${i}] is left out: ${item.problem}`)
    else items.push(item)
  })
  // After the items: no link has the id of one.
  const itemIds = items.map((item) => item.id)
  const links: LinkEntry[] = []
  read.data.links.forEach((raw, i) => {
    const link = readLink(raw, links.map((other) => other.id), itemIds)
    if ('problem' in link) problems.push(`links[${i}] is left out: ${link.problem}`)
    else links.push(link)
  })
  const { name, toolkits } = read.data
  return {
    ok: true,
    file: { format: PROJECT_FORMAT, name, toolkits, items, links, extra: unknownKeys(value, FILE_KEYS) },
    problems
  }
}

/** The keys MOLDA knows, in their order, then those it does not. An unknown key never takes the place of a known one. */
const withExtra = (known: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries([...Object.entries(known), ...Object.entries(unknownKeys(extra, Object.keys(known)))])

/** The text of a `molda.json`: JSON of two spaces with a newline at the end. */
export function writeProjectFile(file: ProjectFile): string {
  const items = file.items.map(({ id, toolkit, kind, folder, frame, reference, extra }) =>
    // `frame` and `reference` are last, so an item with neither has the rest in the same order. Each key is a known one
    // even when absent, and `reference` is written only as true.
    withExtra({ id, toolkit, kind, folder, ...(frame ? { frame } : {}), ...(reference ? { reference: true } : {}) }, extra)
  )
  const links = file.links.map(({ id, a, b, says, by, extra }) => withExtra({ id, a, b, says, ...(by ? { by } : {}) }, extra))
  const { format, name, toolkits, extra } = file
  return `${JSON.stringify(withExtra({ format, name, toolkits, items, links }, extra), null, 2)}\n`
}
