// The head of the Map, one line: what the person last said they are making, cut to the line, the count of the brief's
// entries and what of it fails or is not checked, a button for the questions that wait, and the way to the Brief page,
// where all of it is read, answered and added to. With no words yet, the line's sentence that asks for them is the press
// that opens that page's form for them. Files dropped on the line become references of the project.

import type { EntryScope } from '@molda/sdk'
import { type DragEvent, useState } from 'react'
import type { Entry } from '../../../shared/brief'
import { entriesOn } from '../../state/brief'
import { useAct } from '../brief/act'
import { addFiles } from '../brief/addFiles'
import { briefCounts } from '../brief/briefList'
import { confirmReferences } from '../brief/confirmReferences'
import { Button } from '../kit/Button'
import { Chip } from '../kit/Chip'
import { NavLink } from '../NavLink'

/** The most of the words the line holds; what of them shows is as wide as it is. */
export const MOST_WORDS = 280

const PROJECT: EntryScope = { on: 'project' }

/** The first 280 characters, with a mark of what is left out. */
export function cut(text: string): string {
  // By characters, not by their halves.
  const all = Array.from(text)
  return all.length > MOST_WORDS ? `${all.slice(0, MOST_WORDS).join('')}…` : text
}

const carriesFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

/** How many of the entries fail, or are not checked. On a narrow line its count alone is seen (`map.css`): the words stay
 * for who hears the page, and in its tooltip. */
function StateChip({ tone, count, what }: { tone: 'fail' | 'none'; count: number; what: string }) {
  return (
    <Chip data-tone={tone} title={`${count} ${what}`}>
      {/* One box, so that the space before the words is kept. */}
      <span>
        {count}
        <span className="map-words-what"> {what}</span>
      </span>
    </Chip>
  )
}

export interface WordsLineProps {
  projectId: string
  /** All the project's, oldest first. */
  entries: Entry[]
  /** Why the brief is not written, if it is not. */
  refusal: string | null
  /** The Brief page. */
  onBrief: () => void
  /** The Brief page, at what waits. */
  onWaiting: () => void
  /** The Brief page, with its form open for your words. */
  onSay: () => void
}

export function WordsLine({ projectId, entries, refusal, onBrief, onWaiting, onSay }: WordsLineProps) {
  const adding = useAct()
  const [over, setOver] = useState(false)
  const words = entriesOn(entries, PROJECT)
    .filter((entry) => entry.kind === 'words')
    .at(-1)
  // All of the brief's, which the page the line leads to lists: the Map says what of it waits and what is wrong.
  const counts = briefCounts(entries)
  const drop = (e: DragEvent): void => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    setOver(false)
    const files = Array.from(e.dataTransfer.files)
    if (!files.length || !confirmReferences(files)) return
    adding.run(() => addFiles(projectId, PROJECT, files))
  }
  return (
    <article
      className="map-words"
      aria-label="The project’s words"
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={drop}
    >
      <span className="map-words-title">Your words, for the whole project</span>
      {words ? (
        <p className="map-words-text selectable">{cut(words.text)}</p>
      ) : (
        <p className="map-words-ask">
          {/* A brief that is not written takes no words: there is nothing to press for. */}
          {refusal === null ? (
            <button type="button" className="map-words-say" onClick={onSay}>
              Say what you are making
            </button>
          ) : (
            'Say what you are making'
          )}
        </p>
      )}
      {counts.open > 0 && (
        <Button variant="accent" className="map-words-waiting" onClick={onWaiting}>
          {`${counts.open} waiting for you`}
        </Button>
      )}
      <div className="map-words-brief">
        <NavLink className="map-words-count" current={false} onFollow={onBrief}>
          {`${counts.all} ${counts.all === 1 ? 'entry' : 'entries'}`}
        </NavLink>
        {counts.failing > 0 && <StateChip tone="fail" count={counts.failing} what="failing" />}
        {counts.unchecked > 0 && <StateChip tone="none" count={counts.unchecked} what="not checked" />}
        <Button variant="ink" className="map-words-open" onClick={onBrief}>
          Open the Brief
        </Button>
      </div>
      {!words && refusal !== null && <p className="brief-refusal selectable">{refusal}</p>}
      {adding.busy && <p className="map-words-note">Adding the references…</p>}
      {adding.problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {adding.problem}
        </p>
      )}
    </article>
  )
}
