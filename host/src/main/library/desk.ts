// What is asked of the toolkits' libraries, for the window and the agent's tool: which there are and whether each can be
// used, a search, the description of an entry and the picture of one. A library's code is the toolkit's own, so nothing
// it answers is taken at its word: it is held to its limits, the one that is too slow is let go, and an answer that comes
// after its asker has gone on (a newer search, the limit, the toolkit's release) is dropped.

import {
  cutBytes,
  DESCRIBE_TIMEOUT_MS,
  type LibraryDescribed,
  type LibraryRow,
  type LibrarySearched,
  type LibrarySection,
  MAX_LIBRARY_ENTRY_ID,
  MAX_LIBRARY_GROUP,
  MAX_LIBRARY_LINE,
  MAX_LIBRARY_NAME,
  MAX_LIBRARY_QUERY,
  MAX_LIBRARY_USE,
  MAX_LIBRARY_WORDS_BYTES,
  MOST_LIBRARY_ENTRIES,
  oneLine,
  SEARCH_TIMEOUT_MS
} from '../../shared/library'
import type { PreviewPicture } from '../../shared/preview'
import { cutWords } from '../../shared/shelf'
import { said, within } from '../../shared/within'
import type { Previews } from '../previews/queue'
import type { HeldLibrary } from './registry'

export interface LibraryDeps {
  /** The libraries the toolkit of this id has registered: none for one that is not loaded. */
  libraries(toolkit: string): ReadonlyMap<string, HeldLibrary>
  /** The toolkits that are loaded, in their order, with their version. */
  toolkits(): Array<{ id: string; name: string; version: string }>
  /** Why the library cannot be used now, by what its toolkit's checks last found: in words; null when nothing stands in the way. */
  cannotUse(toolkit: string, library: HeldLibrary): string | null
  /** The one queue of previews over the app. Without it no entry has a preview. */
  previews?: Pick<Previews, 'ask'>
  log?(toolkit: string, line: string): void
  /** For a search and for a description, from when each starts: the limits of the Timeouts table. */
  searchMs?: number
  describeMs?: number
}

/** What a search or a description under way is held by, to let it go when it is replaced or its toolkit is released. */
interface Run {
  toolkit: string
  stop: AbortController
  /** Why it was told to stop, if it was. */
  ended?: 'replaced' | 'released'
}

/** A control character or a line separator: with one, an id could add lines to what the agent's tool says. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]/u

/**
 * What a toolkit answered, as an entry of the list: a row at the limits, or null for what is none. An id is handed back
 * to `describe` as it was given, so one that is no single line is refused rather than made into one.
 */
function rowOf(entry: unknown): LibraryRow | null {
  const { id, name, line, group } = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
  if (typeof id !== 'string' || id === '' || id.length > MAX_LIBRARY_ENTRY_ID || BREAKS.test(id)) return null
  if (typeof name !== 'string') return null
  const shown = cutWords(oneLine(name), MAX_LIBRARY_NAME)
  if (shown === '') return null
  const heading = typeof group === 'string' ? cutWords(oneLine(group), MAX_LIBRARY_GROUP) : ''
  return { id, name: shown, line: typeof line === 'string' ? cutWords(oneLine(line), MAX_LIBRARY_LINE) : '', ...(heading === '' ? {} : { group: heading }) }
}

/** The entries of a search as listed: those that are none and the ones that repeat an id left out, the same heading together. */
function listed(answer: unknown[]): LibraryRow[] {
  const seen = new Set<string>()
  const rows: LibraryRow[] = []
  for (const one of answer) {
    const row = rowOf(one)
    if (!row || seen.has(row.id)) continue
    seen.add(row.id)
    rows.push(row)
  }
  // The headings in the order the first of each came; what has none is a heading of its own.
  const order: Array<string | undefined> = []
  for (const row of rows) if (!order.includes(row.group)) order.push(row.group)
  return order.flatMap((group) => rows.filter((row) => row.group === group))
}

export class LibraryDesk {
  /** The newest search of each asker that names itself, by toolkit, library and asker. */
  private readonly searches = new Map<string, Run>()
  private readonly running = new Set<Run>()
  private readonly listeners = new Set<() => void>()

  constructor(private readonly deps: LibraryDeps) {}

  /** Told when what the sections are may be another: a toolkit loaded or unloaded, a check that found something else. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** Every library of the loaded toolkits, in the order of the toolkits and of their registering; with `on`, those of the toolkits in it. */
  sections(on?: ReadonlySet<string>): LibrarySection[] {
    return this.deps.toolkits().flatMap(({ id, name }) => {
      if (on && !on.has(id)) return []
      return [...this.deps.libraries(id).values()].map((library) => ({
        toolkit: id,
        toolkitName: name,
        id: library.id,
        name: library.name,
        notReady: this.deps.cannotUse(id, library)
      }))
    })
  }

  /** The toolkit is released: what it was searching or describing is told to stop, and what it answers after is dropped. */
  release(toolkit: string): void {
    for (const run of this.running) {
      if (run.toolkit !== toolkit) continue
      run.ended ??= 'released'
      run.stop.abort()
    }
  }

  private begin(toolkit: string): Run {
    const run: Run = { toolkit, stop: new AbortController() }
    this.running.add(run)
    return run
  }

  private log(toolkit: string, line: string): void {
    try {
      this.deps.log?.(toolkit, line)
    } catch (e) {
      console.error(e)
    }
  }

  /** The library, or why it cannot be asked: not loaded, or a check it needs fails. */
  private find(toolkit: unknown, library: unknown): { held: HeldLibrary; name: string } | { why: string } {
    const held = typeof toolkit === 'string' && typeof library === 'string' ? this.deps.libraries(toolkit).get(library) : undefined
    if (!held) return { why: `There is no library ${String(library)} of the toolkit ${String(toolkit)}: it is not loaded.` }
    const why = this.deps.cannotUse(toolkit as string, held)
    return why === null ? { held, name: held.name } : { why }
  }

  private toolkitName(toolkit: string): string {
    return this.deps.toolkits().find((one) => one.id === toolkit)?.name ?? toolkit
  }

  /**
   * The entries of a library that match `query`. With an `asker`, as the window names itself, a newer search of the
   * same asker for the same library takes the place of the one before, which answers `replaced`: a person typing wants
   * the last answer alone. With none, as for the agent, whose sub-agents search at once and each wait for an answer,
   * a search replaces nothing. A library that cannot be used is not asked.
   */
  async search(toolkit: string, library: string, query: string, asker?: string): Promise<LibrarySearched> {
    const found = this.find(toolkit, library)
    if ('why' in found) return { ok: false, why: 'not-ready', words: found.why }
    const { held, name } = found
    const key = asker === undefined ? undefined : JSON.stringify([toolkit, library, asker])
    const older = key === undefined ? undefined : this.searches.get(key)
    if (older) {
      older.ended ??= 'replaced'
      older.stop.abort()
    }
    const run = this.begin(toolkit)
    if (key !== undefined) this.searches.set(key, run)
    const wording = this.toolkitName(toolkit)
    const limit = this.deps.searchMs ?? SEARCH_TIMEOUT_MS
    const time = new AbortController()
    const signal = AbortSignal.any([run.stop.signal, time.signal])
    const text = typeof query === 'string' ? query.trim().slice(0, MAX_LIBRARY_QUERY) : ''
    const gone = (): LibrarySearched | null =>
      run.ended === 'replaced'
        ? { ok: false, why: 'replaced' }
        : run.ended === 'released'
          ? { ok: false, why: 'not-ready', words: `${wording} was unloaded while it searched.` }
          : null
    try {
      let answer: unknown
      try {
        const done = await within((async () => held.search(text, { limit: MOST_LIBRARY_ENTRIES, signal }))(), limit)
        if (!done) {
          time.abort()
          this.log(toolkit, `the search of the library ${library} did not answer in ${limit / 1000} s`)
          return gone() ?? { ok: false, why: 'not-answering', words: `${name} did not answer in ${limit / 1000} s.` }
        }
        answer = done.value
      } catch (e) {
        this.log(toolkit, `the search of the library ${library} threw: ${said(e)}`)
        return gone() ?? { ok: false, why: 'not-answering', words: `${name} did not answer: ${said(e)}` }
      }
      // A newer search, or the toolkit's release, came first: this answer is of no use.
      const stopped = gone()
      if (stopped) return stopped
      const { entries, more } = (typeof answer === 'object' && answer !== null ? answer : {}) as { entries?: unknown; more?: unknown }
      if (!Array.isArray(entries)) {
        this.log(toolkit, `the search of the library ${library} gave no list of entries`)
        return { ok: false, why: 'not-answering', words: `${name} gave no list of entries.` }
      }
      const rows = listed(entries)
      const beyond = Number.isSafeInteger(more) && (more as number) > 0 ? (more as number) : 0
      return { ok: true, entries: rows.slice(0, MOST_LIBRARY_ENTRIES), more: beyond + Math.max(0, rows.length - MOST_LIBRARY_ENTRIES) }
    } finally {
      this.running.delete(run)
      if (key !== undefined && this.searches.get(key) === run) this.searches.delete(key)
    }
  }

  /** What an entry is and how to use it, held to 4 KB of words and 2000 characters of use; or why not, in words. */
  async describe(toolkit: string, library: string, entry: string): Promise<LibraryDescribed> {
    const found = this.find(toolkit, library)
    if ('why' in found) return { ok: false, problem: found.why }
    const { held, name } = found
    if (typeof entry !== 'string' || entry === '' || entry.length > MAX_LIBRARY_ENTRY_ID) {
      return { ok: false, problem: `An entry's id is 1 to ${MAX_LIBRARY_ENTRY_ID} characters.` }
    }
    const run = this.begin(toolkit)
    const wording = this.toolkitName(toolkit)
    const limit = this.deps.describeMs ?? DESCRIBE_TIMEOUT_MS
    const time = new AbortController()
    const signal = AbortSignal.any([run.stop.signal, time.signal])
    const gone = (): LibraryDescribed | null => (run.ended === 'released' ? { ok: false, problem: `${wording} was unloaded while it described.` } : null)
    try {
      let answer: unknown
      try {
        const done = await within((async () => held.describe(entry, signal))(), limit)
        if (!done) {
          time.abort()
          this.log(toolkit, `the description of ${library}/${entry} did not answer in ${limit / 1000} s`)
          return gone() ?? { ok: false, problem: `${name} did not answer in ${limit / 1000} s.` }
        }
        answer = done.value
      } catch (e) {
        this.log(toolkit, `the description of ${library}/${entry} threw: ${said(e)}`)
        return gone() ?? { ok: false, problem: said(e) }
      }
      const stopped = gone()
      if (stopped) return stopped
      const { words, use } = (typeof answer === 'object' && answer !== null ? answer : {}) as { words?: unknown; use?: unknown }
      if (typeof words !== 'string' || words.trim() === '') return { ok: false, problem: `${name} gave no words for this entry.` }
      if (typeof use !== 'string' || use.trim() === '') return { ok: false, problem: `${name} gave no sentence for using this entry.` }
      return { ok: true, words: cutBytes(words.trim(), MAX_LIBRARY_WORDS_BYTES), use: cutWords(use.trim(), MAX_LIBRARY_USE) }
    } finally {
      this.running.delete(run)
    }
  }

  /**
   * The picture of an entry its library makes, when the queue's turn comes (`previews`); null for none, which shows the
   * toolkit's logo. `wanted` aborts when the entry is no longer on screen.
   */
  async preview(toolkit: string, library: string, entry: string, wanted?: AbortSignal): Promise<PreviewPicture | null> {
    const { previews } = this.deps
    const found = this.find(toolkit, library)
    if (!previews || 'why' in found || !found.held.preview) return null
    if (typeof entry !== 'string' || entry === '' || entry.length > MAX_LIBRARY_ENTRY_ID) return null
    const version = this.deps.toolkits().find((one) => one.id === toolkit)?.version
    if (version === undefined) return null
    const make = found.held.preview
    return previews.ask({ toolkit, version, library, entry }, (out, signal) => make(entry, out, signal), wanted)
  }
}
