// A toolkit's library (`LibraryDef`): the limits the host holds it to, what the window and the agent's tool are told, and
// the one sentence "Use in <item>" puts in the chat's box. A library is what the toolkit brings, never what the person
// made, so nothing here knows a project.

import { cutWords } from './shelf'

/** At most this many libraries to a toolkit: `register` throws for the next. */
export const MOST_LIBRARIES = 8
/** The entries of a search that are kept, whatever the toolkit answered. */
export const MOST_LIBRARY_ENTRIES = 50
/** An entry's id, a name, a heading and a line, as the host keeps them. */
export const MAX_LIBRARY_ENTRY_ID = 200
export const MAX_LIBRARY_NAME = 120
export const MAX_LIBRARY_GROUP = 60
export const MAX_LIBRARY_LINE = 300
/** What `describe` says of an entry, in bytes. */
export const MAX_LIBRARY_WORDS_BYTES = 4096
/** The `use` of an entry, which the host cuts: 1 to this many characters. */
export const MAX_LIBRARY_USE = 2000
/** What the host reads of a query: the person typed or the agent gave more than this, and the rest is not asked. */
export const MAX_LIBRARY_QUERY = 200
/** How long a toolkit has to search and to describe, in the Timeouts table. */
export const SEARCH_TIMEOUT_MS = 5_000
export const DESCRIBE_TIMEOUT_MS = 10_000

/** An entry as a search lists it, after the host has held it to its limits. */
export interface LibraryRow {
  id: string
  name: string
  line: string
  group?: string
}

/** A library as the window and the agent are told of it. `notReady` is why it cannot be used now, in words; null when it can. */
export interface LibrarySection {
  toolkit: string
  toolkitName: string
  id: string
  name: string
  notReady: string | null
}

/**
 * What a search came to. `replaced` is a search a newer one took the place of, whose answer is of no use to anyone.
 * `not-ready` is a library that cannot be used now (a check it needs fails, or its toolkit is not loaded), `not-answering`
 * one that threw, was too slow or answered what is no list of entries.
 */
export type LibrarySearched =
  | { ok: true; entries: LibraryRow[]; more: number }
  | { ok: false; why: 'not-ready' | 'not-answering'; words: string }
  | { ok: false; why: 'replaced' }

/** What describing an entry came to: its words and the sentence for the agent, or the reason in words. */
export type LibraryDescribed = { ok: true; words: string; use: string } | { ok: false; problem: string }

/** "N more, narrow the search": how a search that matched beyond what it lists says so. */
export const moreWords = (more: number): string => `${more} more, narrow the search`

/** `text` in at most `most` bytes of UTF-8: a longer one is cut at a whole character and ends in `…`. */
export function cutBytes(text: string, most: number): string {
  if (Buffer.byteLength(text) <= most) return text
  const room = most - Buffer.byteLength('…')
  let kept = ''
  let bytes = 0
  for (const character of text) {
    bytes += Buffer.byteLength(character)
    if (bytes > room) break
    kept += character
  }
  return `${kept.trimEnd()}…`
}

/** One line: the line ends and runs of blanks are one space. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** What the chat's box takes at most (`state/composerInsert.ts` holds the same number). */
export const MOST_SENTENCE = 2000

/** What "Use in <item>" says of an entry before the toolkit's own `use`. */
export interface UseOf {
  item: string
  entry: { id: string; name: string }
  library: string
  toolkit: string
  /** The toolkit's `use`, as the host kept it. */
  use: string
}

/**
 * The host's sentence for the box: where it is for and which entry of which library, then the toolkit's `use`, which is cut
 * where the box would not hold it. The person sends it, or not.
 */
export function useSentence({ item, entry, library, toolkit, use }: UseOf): string {
  const head = `In ${item}, use ${JSON.stringify(cutWords(entry.name, MAX_LIBRARY_NAME))} (${entry.id}) from the ${cutWords(library, 60)} library of ${cutWords(toolkit, 60)}.`
  const room = MOST_SENTENCE - head.length - 1
  return `${head} ${cutWords(use, room)}`
}
