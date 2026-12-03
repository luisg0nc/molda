// The libraries of the toolkits as main lists them, and what is asked of one: a search, which only the newest of is
// drawn. Main alone says which libraries there are and whether each can be used; the window draws it.

import { useEffect, useState } from 'react'
import type { LibrarySearched, LibrarySection } from '../../shared/library'
import { reason } from '../ui/reason'

/**
 * Searches one library as the person types: each search is numbered, and only the answer of the newest is drawn. An
 * older one that arrives late, as a slower search does, is dropped, and so is any answer once `stop` was called.
 * Main also tells the older search it has been replaced, which answers `replaced`: that is never drawn either.
 */
export function newestSearch(
  ask: (query: string) => Promise<LibrarySearched>,
  show: (answer: LibrarySearched | { ok: false; why: 'unreachable'; words: string }, query: string) => void
): { search(query: string): void; stop(): void } {
  let newest = 0
  return {
    search(query) {
      const mine = ++newest
      ask(query).then(
        (answer) => {
          if (mine === newest && !(!answer.ok && answer.why === 'replaced')) show(answer, query)
        },
        (e: unknown) => {
          if (mine === newest) show({ ok: false, why: 'unreachable', words: reason(e) }, query)
        }
      )
    },
    stop() {
      newest++
    }
  }
}

/** Every library of the loaded toolkits; null until main has said. It is asked again at each change. */
export function useLibrarySections(): LibrarySection[] | null {
  const [sections, setSections] = useState<LibrarySection[] | null>(null)
  useEffect(() => {
    let latest = 0
    const read = (): void => {
      const mine = ++latest
      window.molda.library.sections().then(
        (now) => mine === latest && setSections(now),
        (e: unknown) => console.error(e)
      )
    }
    const off = window.molda.library.onChange(read)
    read()
    return () => {
      latest = -1
      off()
    }
  }, [])
  return sections
}

/** What a search of a library has come to for the query it was last given. */
export interface Searching {
  /** The query the answer is for; null before any answer. */
  query: string | null
  answer: LibrarySearched | { ok: false; why: 'unreachable'; words: string } | null
}

const UNASKED: Searching = { query: null, answer: null }

/** An answer with the library that gave it. */
export interface Found extends Searching {
  toolkit: string
  library: string
}

/**
 * What a library is drawn with, of what was last found: that answer only when this library gave it and is still asked.
 * Another library's is no answer of this one's, so its rows never stand under this one's name.
 */
export function searchingOf(found: Found | null, toolkit: string, library: string, query: string | null): Searching {
  if (query === null || found === null || found.toolkit !== toolkit || found.library !== library) return UNASKED
  return { query: found.query, answer: found.answer }
}

/**
 * The answer to the newest search of a library for `query`, asked again when the query or the library changes. With a
 * null query the library is not asked.
 */
export function useLibrarySearch(toolkit: string, library: string, query: string | null): Searching {
  const [found, setFound] = useState<Found | null>(null)
  // The sections may change under a search (a check found something else): `again` asks for it anew.
  const [again, setAgain] = useState(0)
  useEffect(() => window.molda.library.onChange(() => setAgain((n) => n + 1)), [])
  useEffect(() => {
    if (query === null) return setFound(null)
    const searcher = newestSearch(
      (text) => window.molda.library.search(toolkit, library, text),
      (answer, text) => setFound({ toolkit, library, query: text, answer })
    )
    searcher.search(query)
    return () => searcher.stop()
  }, [toolkit, library, query, again])
  return searchingOf(found, toolkit, library, query)
}
