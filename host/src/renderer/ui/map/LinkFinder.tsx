// "Link to…": the other items of the project, to find by typing and take with Enter or a press. It is the keys' way to
// what a drag from a card's handle does.

import { useEffect, useId, useRef, useState } from 'react'
import type { ItemState } from '../../../shared/items'
import { pressed } from '../../../shared/keys'
import { stepPick } from '../pickerList'
import { Popover } from '../Popover'
import { ToolkitLogo } from '../ToolkitLogo'
import { linkTargets } from './linking'
import { useAway } from './useAway'

export interface LinkFinderCardProps {
  from: string
  items: readonly ItemState[]
  /** The card it stands from. */
  anchor: HTMLElement | null
  /** Another for each place the anchor has been moved to. */
  moved: string
  onPick: (itemId: string) => void
  /** Escape, or a press outside it. */
  onClose: (byKeys: boolean) => void
}

/** "Link to…" as it stands from a card. */
export function LinkFinderCard({ from, items, anchor, moved, onPick, onClose }: LinkFinderCardProps) {
  const inside = useRef<HTMLDivElement>(null)
  useAway(inside, null, () => onClose(false))
  return (
    <Popover anchor={anchor} moved={moved} width={256} className="link-finder-card" aria-label={`Link ${from} to…`} onClose={() => onClose(true)}>
      <div ref={inside}>
        <LinkFinder from={from} items={items} onPick={onPick} />
      </div>
    </Popover>
  )
}

export function LinkFinder({ from, items, onPick }: { /** The item the link is from. */ from: string; items: readonly ItemState[]; onPick: (itemId: string) => void }) {
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const list = useId()
  const all = items.filter((item) => item.id !== from).length
  const found = linkTargets(items, from, typed)
  const here = Math.min(at, Math.max(0, found.length - 1))
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])
  // In a block: a newer Chromium answers a promise here, which React would take for the effect's undo.
  useEffect(() => {
    document.getElementById(`${list}-${here}`)?.scrollIntoView({ block: 'nearest' })
  }, [list, here])
  return (
    <div className="link-finder">
      <input
        ref={field}
        className="molda-field"
        role="combobox"
        aria-label={`Link ${from} to`}
        aria-expanded="true"
        aria-controls={list}
        aria-activedescendant={found.length ? `${list}-${here}` : undefined}
        spellCheck={false}
        value={typed}
        placeholder={`Link ${from} to…`}
        onChange={(e) => {
          setTyped(e.currentTarget.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          if (pressed(e, 'picker.next')) setAt(stepPick(here, found.length, 1))
          else if (pressed(e, 'picker.previous')) setAt(stepPick(here, found.length, -1))
          else if (pressed(e, 'field.keep')) {
            if (found[here]) onPick(found[here].id)
          } else return
          e.preventDefault()
        }}
      />
      <ul className="link-options" id={list} role="listbox" aria-label={`Items to link ${from} to`}>
        {found.map((item, n) => (
          <li key={item.id} id={`${list}-${n}`} className="link-option" role="option" aria-selected={n === here} onPointerMove={() => setAt(n)} onClick={() => onPick(item.id)}>
            <ToolkitLogo {...(item.owner ?? { name: item.toolkit })} size={16} />
            <span className="link-option-id">{item.id}</span>
            <span className="link-option-kind">{item.kindName}</span>
          </li>
        ))}
      </ul>
      <p className="link-finder-count" role="status">{`${found.length} of ${all} ${all === 1 ? 'item matches' : 'items match'}`}</p>
    </div>
  )
}
