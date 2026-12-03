import type { KeyboardEvent, ReactNode } from 'react'
import { pressed } from '../../../shared/keys'
import { classes } from './classes'

export interface TabsProps<Id extends string> {
  /** What the list of tabs is called. */
  label: string
  tabs: ReadonlyArray<{ id: Id; name: ReactNode }>
  current: Id
  onSelect(id: Id): void
  className?: string
}

/** Tabs in a row, one of them chosen. The arrows go from tab to tab, and the focus with them. */
export function Tabs<Id extends string>({ label, tabs, current, onSelect, className }: TabsProps<Id>) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const way = pressed(e, 'tabs.next') ? 1 : pressed(e, 'tabs.previous') ? -1 : 0
    if (way === 0) return
    e.preventDefault()
    const at = (tabs.findIndex((one) => one.id === current) + way + tabs.length) % tabs.length
    onSelect(tabs[at]!.id)
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[at]?.focus()
  }
  return (
    <div className={classes('molda-tabs', className)} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((one) => (
        <button key={one.id} type="button" className="molda-tab" role="tab" aria-selected={one.id === current} tabIndex={one.id === current ? 0 : -1} onClick={() => onSelect(one.id)}>
          {one.name}
        </button>
      ))}
    </div>
  )
}
