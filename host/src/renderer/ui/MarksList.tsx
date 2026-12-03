// The marks of the project: those still open, each with its number, where it is and its note, which a draft of the
// person's takes in a field. And, under a prompt in the chat, the marks it carried.

import type { Mark } from '@molda/sdk'
import { useEffect, useRef, useState } from 'react'
import { type HostMark, markWhere, MAX_NOTE } from '../../shared/marks'
import { Brought } from './Brought'

/** A draft's note. It is saved when the field is left, as when the person goes to write a prompt, and at Enter. */
function DraftNote({ mark, wanted, onNote, onTaken }: { mark: Mark; /** Whether its words are asked for now. */ wanted: boolean; onNote: (id: string, note: string) => void; onTaken?: () => void }) {
  const [words, setWords] = useState(mark.note)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!wanted) return
    field.current?.focus()
    onTaken?.()
  }, [wanted])
  const save = (): void => {
    if (words !== mark.note) onNote(mark.id, words)
  }
  return (
    <input
      ref={field}
      className="molda-field mark-field"
      aria-label={`Note of mark #${mark.id}`}
      placeholder="What of it?"
      maxLength={MAX_NOTE}
      value={words}
      onChange={(e) => setWords(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save()
      }}
    />
  )
}

export function MarksList({
  marks,
  items,
  problem,
  onNote,
  onResolve,
  toWrite,
  onWriting
}: {
  marks: Mark[]
  /** The ids of the project's items. */
  items: string[]
  problem: string | null
  onNote: (id: string, note: string) => void
  onResolve: (id: string) => void
  /** The id of a draft whose field is to take the keys. */
  toWrite?: string | null
  onWriting?: () => void
}) {
  const open = marks.filter((mark) => mark.status !== 'resolved')
  if (!open.length && problem === null) return null
  return (
    <section className="marks" aria-label="Marks">
      <span className="marks-title">Marks</span>
      <ul className="mark-list">
        {open.map((mark) => (
          <li key={mark.id} className="mark" data-mark={mark.id} data-status={mark.status}>
            <span className="num">#{mark.id}</span> <span className="num">{markWhere(mark)}</span>{' '}
            {!items.includes(mark.item) && <span className="item-problem-word">(missing item) </span>}
            {(mark as HostMark).adopted !== undefined && (
              <span className="item-note">
                {mark.by === 'agent' ? 'Claude' : 'You'}, <Brought toolkit={(mark as HostMark).adopted!} />{' '}
              </span>
            )}
            {mark.status === 'draft' ? (
              <>
                <DraftNote mark={mark} wanted={mark.id === toWrite} onNote={onNote} onTaken={onWriting} /> <span className="item-note">Goes with your next prompt</span>{' '}
              </>
            ) : (
              <span className="selectable">{mark.note} </span>
            )}
            <button type="button" className="molda-button molda-button-quiet" aria-label={`Resolve mark #${mark.id}`} onClick={() => onResolve(mark.id)}>
              Resolve
            </button>
          </li>
        ))}
      </ul>
      {problem !== null && (
        <p className="item-problem selectable" role="alert">
          {problem}
        </p>
      )}
    </section>
  )
}

/** The marks a prompt carried, each by its number and its note: a note that has gone with a prompt does not change. */
export function CarriedMarks({ ids, marks }: { ids: string[]; marks: Mark[] }) {
  if (!ids.length) return null
  return (
    <ul className="chat-added-marks selectable" aria-label="Marks with this prompt">
      {ids.map((id) => (
        <li key={id}>
          <span className="num">#{id}</span> {marks.find((mark) => mark.id === id)?.note}
        </li>
      ))}
    </ul>
  )
}
