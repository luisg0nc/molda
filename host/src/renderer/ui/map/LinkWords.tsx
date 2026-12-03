// A link's tag with its words open: what the first item does to the second, typed where the link hangs. A new link is not
// one yet: it is made with the words, by Enter or by leaving the field, and Escape or no words drops it. Of a link that is
// there, the same keys keep other words; Escape, no words and the words it has leave it as it was.

import { useEffect, useRef, useState } from 'react'
import { hint, pressed } from '../../../shared/keys'
import type { LinkState } from '../../../shared/links'
import { useAct } from '../brief/act'
import type { Rect } from './geometry'

export interface LinkWordsProps {
  link: Pick<LinkState, 'id' | 'a' | 'b' | 'says'>
  /** It is a link that is not made yet. */
  fresh?: boolean
  /** Where it hangs on the board. */
  at?: Rect
  /** Writes the words, which makes a new link. It rejects with why main did not take them. */
  onKeep: (says: string) => unknown
  /** The field is done with: `byKeys` when a key did it, `kept` when words were written. */
  onDone: (byKeys: boolean, kept: boolean) => void
}

export function LinkWords({ link, fresh = false, at, onKeep, onDone }: LinkWordsProps) {
  const [typed, setTyped] = useState(link.says)
  const act = useAct()
  const field = useRef<HTMLInputElement>(null)
  /** Said once: what leaves the field after it is done with says nothing more. */
  const ended = useRef(false)
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])
  const done = (byKeys: boolean, kept: boolean): void => {
    if (ended.current) return
    ended.current = true
    onDone(byKeys, kept)
  }
  const keep = (byKeys: boolean): void => {
    const words = typed.trim()
    if (ended.current) return
    if (words === '' || words === link.says) done(byKeys, false)
    else act.run(() => onKeep(words), () => done(byKeys, true), true)
  }
  return (
    <div className="molda-tag map-link map-link-naming" data-link={link.id} style={at && { left: at.x, top: at.y, width: at.width, height: at.height }}>
      <span className="map-link-name">
        {link.a} <span>…</span> {link.b}
      </span>
      <input
        ref={field}
        className="molda-field map-link-field"
        aria-label={`What ${link.a} does to ${link.b}`}
        placeholder="sits in"
        maxLength={40}
        spellCheck={false}
        value={typed}
        onChange={(e) => setTyped(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (pressed(e, 'field.keep')) keep(true)
          // Not once the words are on their way: what is written cannot be called back.
          else if (pressed(e, 'field.leave')) {
            if (!act.busy) done(true, false)
          } else return
          e.preventDefault()
          e.stopPropagation()
        }}
        // A window that is left keeps the field as it is: it is still the one that has the focus.
        onBlur={(e) => {
          if (!e || document.activeElement !== e.currentTarget) keep(false)
        }}
      />
      {act.problem !== null ? (
        <small className="item-problem selectable" role="alert">
          {act.problem}
        </small>
      ) : (
        <small className="map-link-keys">
          {fresh ? `${hint('field.keep')} makes it. Escape cancels the link.` : `${hint('field.keep')} keeps it. ${hint('field.leave')} leaves it as it was.`}
        </small>
      )}
    </div>
  )
}
