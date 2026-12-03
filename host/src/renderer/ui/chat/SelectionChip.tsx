// What is selected goes to Claude with the next prompt, and nothing on the item's page says so: this chip, over the box
// a prompt is written in, does. Its words are main's, made of the same selection and the same descriptions as the
// prompt's line (`selectionSaid`).

import type { Selection } from '@molda/sdk'
import { useEffect, useState } from 'react'
import { useStore as useZustand } from 'zustand'
import type { SaidRef, SelectionSaid } from '../../../shared/bridge'
import { parseRef } from '../../../shared/ref'
import { useBuilds } from '../../state/builds'
import { useItems } from '../../state/items'
import { selectionActions, selectionStore } from '../../state/selection'
import { useStore } from '../../state/store'

/** A selected ref in its kind's words. The ref itself where the kind has none: no label, or only the name of its item. */
const wordsOf = ({ ref, label }: SaidRef): string => (label !== undefined && label !== parseRef(ref)?.item ? label : ref)

const whole = ({ ref, label }: SaidRef): string => (label === undefined ? ref : `${ref} (${label})`)

export function SelectionChipView({ said, onClear }: { said: SelectionSaid; onClear: () => void }) {
  if (said.entries.length === 0) return null
  const more = said.more > 0 ? `, and ${said.more} more` : ''
  return (
    <div className="chat-selection">
      <span className="chat-selection-words" title={`${said.entries.map(whole).join(', ')}${more}`}>
        With your message: <b>{`${said.entries.map(wordsOf).join(', ')}${more}`}</b>
      </span>
      <button type="button" className="chat-selection-clear" aria-label="Clear the selection" title="Clear the selection" onClick={onClear}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>
    </div>
  )
}

/** The chip, there only while something is selected. */
export function SelectionChip() {
  const selection = useZustand(selectionStore, (s) => s.selection)
  const projectId = useStore((s) => s.project?.id)
  // What a ref is called may change with what it is of: both are asked about again then.
  const items = useItems((s) => s.list)
  const builds = useBuilds((all) => all)
  const [told, setTold] = useState<{ of: Selection; said: SelectionSaid } | null>(null)
  useEffect(() => {
    if (projectId === undefined || selection.refs.length === 0) return
    let current = true
    window.molda.selection.said(projectId).then(
      (said) => current && setTold({ of: selection, said }),
      (e: unknown) => console.error(e)
    )
    return () => {
      current = false
    }
  }, [projectId, selection, items, builds])
  if (selection.refs.length === 0) return null
  // Until main has said it, the refs themselves: what was said of an earlier selection is not shown as this one's.
  const said = told?.of === selection ? told.said : { entries: selection.refs.map((ref) => ({ ref })), more: 0 }
  return <SelectionChipView said={said} onClear={() => void selectionActions.set([], 'person')} />
}
