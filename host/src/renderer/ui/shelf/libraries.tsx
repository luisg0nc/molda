// The libraries of the toolkits, as the Shelf room and the shelf over a project draw them: a place for each library, with
// a search field and little else until something is typed or the list is opened, and for an entry how to use it.
// "Use in <item>" puts the host's sentence in the chat's box, through the same code as a toolkit's `chat.insert`, and
// writes nothing: the person sends it, or not. A library is what a toolkit brings, never what the person made, so it is
// never among the entries of the shelf.

import { type ReactNode, useEffect, useState } from 'react'
import { type LibraryDescribed, type LibraryRow, type LibrarySection, moreWords, type UseOf, useSentence } from '../../../shared/library'
import { composerInsert } from '../../state/composerInsert'
import { shownWords } from '../../state/home'
import type { Searching } from '../../state/library'
import { reason } from '../reason'
import { useLibraryPreview } from '../../state/libraryPreview'
import { Leaf } from './Leaf'
import type { Face } from './pictures'

/**
 * "Use in <item>": the host's sentence into the chat's box, through the code `chat.insert` goes through, and nothing
 * else: no file, no call to the toolkit. Null when it was put there; else why it was not, in words.
 */
export function useInBox(of: UseOf): string | null {
  try {
    composerInsert.insert(useSentence(of))
    return null
  } catch (e) {
    return reason(e)
  }
}

/** What the person has done in one library's place. */
export interface LibraryPlace {
  query: string
  /** The person asked for the list with nothing typed. */
  opened: boolean
  chosen: string | null
}

export const NEW_PLACE: LibraryPlace = { query: '', opened: false, chosen: null }

/** What a library is asked for: nothing until something is typed or it is opened, and never while it cannot be used. */
export function asked(section: Pick<LibrarySection, 'notReady'>, { query, opened }: LibraryPlace): string | null {
  return section.notReady === null && (opened || query.trim() !== '') ? query : null
}

/** The entries as the host listed them, in blocks of those that have the same heading. */
export function blocks(entries: readonly LibraryRow[]): Array<{ group: string | undefined; entries: LibraryRow[] }> {
  const out: Array<{ group: string | undefined; entries: LibraryRow[] }> = []
  for (const entry of entries) {
    const last = out[out.length - 1]
    if (last && last.group === entry.group) last.entries.push(entry)
    else out.push({ group: entry.group, entries: [entry] })
  }
  return out
}

/** The words of a search that gave no entries, for the library as it stands. */
export function searchedWords({ answer }: Searching): string | null {
  if (!answer || answer.ok) return null
  if (answer.why === 'replaced') return null
  return shownWords(answer.words)
}

/** The entries a library's place lists now. */
export const listedBy = (found: Searching): readonly LibraryRow[] => (found.answer?.ok === true ? found.answer.entries : [])

export function LibraryList({ section, place, found, onOpen, row, options = true }: {
  section: LibrarySection
  place: LibraryPlace
  found: Searching
  onOpen: () => void
  row: (entry: LibraryRow) => ReactNode
  /** The rows are the options of a list to choose from, as in the room; the drawer's hold buttons of their own. */
  options?: boolean
}) {
  if (section.notReady !== null) return <p className="shelf-problem shelf-nothing selectable">{shownWords(section.notReady)}</p>
  if (asked(section, place) === null) {
    return (
      <div className="shelf-nothing library-idle">
        <p className="library-from">
          {section.name}, from {section.toolkitName}
        </p>
        <p className="shelf-none">Type above to search it.</p>
        <button type="button" className="molda-button" onClick={onOpen}>
          Open the list from its start
        </button>
      </div>
    )
  }
  const { answer } = found
  const failed = searchedWords(found)
  return (
    <>
      {failed !== null && (
        <p className="shelf-problem shelf-nothing selectable" role="alert">
          {failed}
        </p>
      )}
      {answer?.ok === true && answer.entries.length === 0 && (
        <p className="shelf-none shelf-nothing">{(found.query ?? '').trim() === '' ? 'This library lists nothing.' : `No entry matches "${found.query!.trim()}".`}</p>
      )}
      {answer?.ok === true &&
        blocks(answer.entries).map(({ group, entries }, at) => (
          <div key={`${group ?? ''}#${at}`} className="library-block">
            {group !== undefined && <p className="shelf-group">{group}</p>}
            <ul className="shelf-rows" role={options ? 'listbox' : undefined} aria-label={group ?? section.name}>
              {entries.map((entry) => row(entry))}
            </ul>
          </div>
        ))}
      {answer?.ok === true && answer.more > 0 && <p className="shelf-none library-more">{moreWords(answer.more)}</p>}
    </>
  )
}

/** An entry's description as it stands: not asked, being asked, or what came. */
export type How = null | 'asking' | LibraryDescribed

/** How long an entry has to stay chosen before its library is asked about it, so a walk of the keys asks little. */
const SETTLE_MS = 200

/** The description of the chosen entry of a library, asked of it once the choice has settled. */
export function useDescribed(toolkit: string, library: string, entry: string | null): How {
  const key = entry === null ? null : JSON.stringify([toolkit, library, entry])
  const [seen, setSeen] = useState<{ key: string | null; how: How }>({ key: null, how: null })
  useEffect(() => {
    if (entry === null) return
    let current = true
    const come = (how: How): void => {
      if (current) setSeen({ key, how })
    }
    const wait = setTimeout(() => {
      window.molda.library.describe(toolkit, library, entry).then(come, (e: unknown) => come({ ok: false, problem: reason(e) }))
    }, SETTLE_MS)
    return () => {
      current = false
      clearTimeout(wait)
    }
  }, [key])
  if (key === null) return null
  return seen.key === key ? seen.how : 'asking'
}

export function LibraryHow({ how }: { how: How }) {
  if (how === null) return null
  if (how === 'asking') return <p className="shelf-none">Asking…</p>
  if (!how.ok) {
    return (
      <p className="shelf-problem selectable" role="alert">
        {shownWords(how.problem)}
      </p>
    )
  }
  return <p className="library-words selectable">{how.words}</p>
}

/** A chosen entry of a toolkit's library. */
export function LibraryLeaf({ domId, section, entry, face, how, actions, onFold }: {
  domId?: string
  section: LibrarySection
  entry: LibraryRow
  face: Face | undefined
  how: How
  actions?: ReactNode
  onFold?: () => void
}) {
  const picture = useLibraryPreview(section.toolkit, section.id, entry.id, true)
  return (
    <Leaf
      domId={domId}
      id={entry.id}
      name={entry.name}
      owner={`${section.name} of ${section.toolkitName}`}
      picture={picture}
      face={face}
      toolkitName={section.toolkitName}
      actions={actions}
      onFold={onFold}
    >
      {entry.line !== '' && <p className="shelf-line selectable">{entry.line}</p>}
      <h3 className="shelf-how">How to use it</h3>
      <LibraryHow how={how} />
    </Leaf>
  )
}

/** The room's pane for a library, where no project is open: an entry can be read and not used. */
export function LibraryPane({ section, entry, face, how }: { section: LibrarySection; entry: LibraryRow | null; face: Face | undefined; how: How }) {
  if (entry === null) return <p className="shelf-none shelf-pane-none">Nothing chosen.</p>
  return <LibraryLeaf key={entry.id} section={section} entry={entry} face={face} how={how} actions={<p className="shelf-none">Open a project to use it in one of its items.</p>} />
}

/** What a library's leaf offers: each item of the open project that the toolkit's library can be used in, one press each. */
export function UseItems({ name, how, items, problem, onUse }: {
  /** The entry's name. */
  name: string
  how: How
  items: ReadonlyArray<{ id: string }>
  /** Why "Use in" put nothing in the box, in words. */
  problem: string | null
  onUse: (item: string) => void
}) {
  const described = how !== null && how !== 'asking' && how.ok
  // Why first: the row is held to a few lines and scrolls, and a long row of buttons must not hide it.
  return (
    <>
      {how !== null && how !== 'asking' && !how.ok && (
        <p className="shelf-problem selectable" role="alert">
          {shownWords(how.problem)}
        </p>
      )}
      {problem !== null && (
        <p className="shelf-problem selectable" role="alert">
          {shownWords(problem)}
        </p>
      )}
      {items.length === 0 && <p className="shelf-none">The open project has no item of this toolkit to use it in.</p>}
      <div className="shelf-put" role="group" aria-label={`Use ${name} in`}>
        <span className="shelf-put-label" aria-hidden="true">
          Use in
        </span>
        {items.map((item) => (
          <button key={item.id} type="button" className="molda-button shelf-put-item" data-put-item={item.id} disabled={!described} onClick={() => onUse(item.id)}>
            <b>Use in</b> {item.id}
          </button>
        ))}
      </div>
    </>
  )
}
