// A link's tag on the Map: what one item does to the other, the check that says how it stands, and that in words,
// which the cables into it show too. And the way to remove a link, which says first what goes with it.

import type { EntryScope } from '@molda/sdk'
import { useRef, useState } from 'react'
import { type Entry, NOT_CHECKED } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { entriesOn } from '../../state/brief'
import { useAct } from '../brief/act'
import { Confirm } from '../Confirm'
import type { Rect } from './geometry'

const TONES = { passing: 'pass', failing: 'fail', unchecked: 'none' } as const

/**
 * The line and the state of a link's tag, both of one requirement: the first with a check whose verdict is what the
 * cable shows, so that the words, the line and the cable say one thing.
 */
export function linkWords(link: LinkState, entries: Entry[]): { line: string; state: string; tone: 'pass' | 'fail' | 'none' } {
  const checked = entriesOn(entries, { on: 'link', link: link.id }).filter((entry) => entry.kind === 'requirement' && entry.check)
  const shown = checked.find((entry) => (entry.verdict?.state ?? 'unchecked') === link.cable) ?? checked[0]
  const line = shown?.text ?? 'No checks on this link yet.'
  // A verdict held from when both items were there says nothing of the link now.
  if (link.state === 'item-missing') return { line, state: link.problem ?? 'An item of this link is not in this project', tone: 'none' }
  const verdict = shown?.verdict ?? NOT_CHECKED
  return { line, state: verdict.words, tone: TONES[verdict.state] }
}

export function LinkTag({ link, entries, at, lit, onOpen }: { link: LinkState; entries: Entry[]; /** Where it hangs on the board. */ at?: Rect; /** Lit with what is pointed at, and whether it is what is pointed at. */ lit?: 'lit' | 'source'; onOpen: (scope: EntryScope) => void }) {
  const { line, state, tone } = linkWords(link, entries)
  return (
    <button
      type="button"
      className="molda-tag map-link"
      data-link={link.id}
      data-lit={lit}
      style={at && { left: at.x, top: at.y, width: at.width, height: at.height }}
      onClick={() => onOpen({ on: 'link', link: link.id })}
    >
      <span className="map-link-name">
        {link.a} <span>{link.says}</span> {link.b}
      </span>{' '}
      <span className="map-link-line" title={line}>
        {line}
      </span>{' '}
      <span className="entry-state map-link-state" data-tone={tone} title={state}>
        {state}
      </span>
    </button>
  )
}

/** The question a removal is asked with, and what is said under it of the entries that go too. */
export function removalWords({ a, says, b }: Pick<LinkState, 'a' | 'says' | 'b'>, { entries, claudes }: { entries: number; claudes: number }): { question: string; more: string } {
  const question = `Remove the link ${a} ${says} ${b}?`
  if (entries === 0) return { question, more: '' }
  if (entries === 1) return { question, more: `Its 1 entry goes with it${claudes ? ", and it is Claude's" : ''}.` }
  return { question, more: `Its ${entries} entries go with it${claudes ? `, ${claudes} of them Claude's` : ''}.` }
}

export function LinkRemove({ projectId, link, onRemoved }: { projectId: string; link: LinkState; onRemoved: () => void }) {
  const act = useAct()
  /** What would go, once main has said, while the person is asked. */
  const [counts, setCounts] = useState<{ entries: number; claudes: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const said = counts && removalWords(link, counts)
  return (
    <div className="link-remove">
      <button
        ref={button}
        type="button"
        className="molda-button molda-button-quiet"
        disabled={act.busy}
        onClick={() => act.run(async () => setCounts(await window.molda.links.removal(projectId, link.id)))}
      >
        Remove link
      </button>
      {act.problem !== null && (
        <p className="entry-problem selectable" role="alert">
          {act.problem}
        </p>
      )}
      {said && (
        <Confirm
          label={said.question}
          accept="Remove"
          cancel="Keep it"
          anchor={button.current}
          onCancel={() => setCounts(null)}
          onAccept={() => {
            setCounts(null)
            act.run(() => window.molda.links.remove(projectId, link.id), onRemoved)
          }}
        >
          {said.more}
        </Confirm>
      )}
    </div>
  )
}
