// The item picker: every item of the project in one list that filters as it is typed in, to go to one. It opens from
// the button at the end of the bar's row, and from its key anywhere in a project (`ProjectNav`).

import { useEffect, useId, useRef, useState } from 'react'
import { hint, pressed } from '../../shared/keys'
import type { ItemState } from '../../shared/items'
import { NavLink } from './NavLink'
import { PICKER, pickerGroups, stepPick } from './pickerList'
import { Popover } from './Popover'
import { ToolkitLogo } from './ToolkitLogo'

export interface PickerItem {
  item: ItemState
  tone: string
  /** How it stands, in words: the title of its link in the row and here. */
  words: string
  /** Its last build and what waits on it, in words; empty where there is nothing to say. */
  last: string
}

export interface ItemPickerProps {
  items: readonly PickerItem[]
  /** The ids of those behind the row's button. */
  behind: ReadonlySet<string>
  /** The id of the item on show, if one is. */
  current: string
  /** What the card stands from. */
  anchor: HTMLElement | null
  onGo: (itemId: string) => void
  onClose: () => void
}

export function ItemPicker({ items, behind, current, anchor, onGo, onClose }: ItemPickerProps) {
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const ids = useId()
  const groups = pickerGroups(items, behind, typed)
  const rows = groups.flatMap((group) => group.rows)
  const chosen = rows[Math.min(at, rows.length - 1)]
  const rowId = (itemId: string): string => `${ids}-${itemId}`

  // The focus comes in as it opens, and goes back to where it was as it goes.
  useEffect(() => {
    const before = document.activeElement
    field.current!.focus()
    return () => {
      const now = document.activeElement
      if (before instanceof HTMLElement && before !== document.body && before.isConnected && (now === null || now === document.body || !now.isConnected || now.closest(PICKER))) before.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    list.current?.querySelector('[data-chosen]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen?.item.id])
  // A press beside it puts it away. What it stands from is left to put it away itself.
  const latest = useRef({ anchor, onClose })
  latest.current = { anchor, onClose }
  useEffect(() => {
    const press = (e: PointerEvent): void => {
      const target = e.target as Element
      if (!target.closest(PICKER) && !latest.current.anchor?.contains(target)) latest.current.onClose()
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [])

  const go = (itemId: string): void => {
    onClose()
    onGo(itemId)
  }
  const head = (part: 'behind' | 'row'): string => (part === 'behind' ? 'Not in the row' : 'In the row')

  return (
    <Popover className="item-picker" aria-label="Go to an item" aria-modal anchor={anchor} width={420} onClose={onClose}>
      <input
        ref={field}
        className="molda-field item-picker-field"
        type="text"
        role="combobox"
        aria-label="Find an item"
        aria-expanded="true"
        aria-controls={`${ids}-list`}
        aria-activedescendant={chosen ? rowId(chosen.item.id) : undefined}
        placeholder="Find an item by id or kind"
        spellCheck={false}
        autoComplete="off"
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          if (pressed(e, 'picker.next') || pressed(e, 'picker.previous')) {
            e.preventDefault()
            setAt(stepPick(Math.min(at, rows.length - 1), rows.length, pressed(e, 'picker.next') ? 1 : -1))
          } else if (chosen && pressed(e, 'field.keep')) {
            e.preventDefault()
            go(chosen.item.id)
          } else if (e.key === 'Tab') {
            // The list is walked with the arrows: the focus stays in the field while the picker is up.
            e.preventDefault()
          }
        }}
      />
      {/* The headings are drawn for the eye: each group's name says both of them. */}
      <div ref={list} id={`${ids}-list`} className="item-picker-list" role="listbox" aria-label="Items">
        {groups.map((group, n) => (
          <div key={`${group.part}:${group.toolkit}`} className="item-picker-group" role="group" aria-label={group.part === null ? group.name : `${head(group.part)}: ${group.name}`}>
            {group.part !== null && group.part !== groups[n - 1]?.part && (
              <p className="item-picker-part" aria-hidden="true">
                {head(group.part)}
              </p>
            )}
            <h3 className="item-picker-toolkit" aria-hidden="true">
              {group.name}
            </h3>
            <ul role="presentation">
              {group.rows.map((row) => (
                <li key={row.item.id} role="presentation">
                  <NavLink
                    id={rowId(row.item.id)}
                    role="option"
                    aria-selected={row === chosen}
                    className="item-picker-row"
                    current={row.item.id === current}
                    data-chosen={row === chosen ? '' : undefined}
                    aria-label={`${row.item.owner?.name ?? row.item.toolkit} ${row.item.id}`}
                    title={row.words}
                    tabIndex={-1}
                    onPointerMove={() => setAt(rows.indexOf(row))}
                    onPointerDown={(e) => e.preventDefault()}
                    onFollow={() => go(row.item.id)}
                  >
                    <ToolkitLogo {...(row.item.owner ?? { name: row.item.toolkit })} size={16} />
                    <span className="item-picker-id num">{row.item.id}</span>
                    <span className="item-picker-kind">{row.item.kindName}</span>
                    <span className="bar-dot" data-tone={row.tone} aria-hidden="true" />
                    <span className="item-picker-last">{row.last}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {rows.length === 0 && <p className="item-picker-none">No item matches.</p>}
      <p className="item-picker-foot">
        <kbd>{hint('field.keep')}</kbd> goes there, <kbd>{hint('sheet.close')}</kbd> closes
      </p>
    </Popover>
  )
}
