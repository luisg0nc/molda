// What the Export page's table and the item under it are both made of: a state's lamp, and the two ways something long
// is folded away.

import type { ReactNode } from 'react'
import { type SavedStand, stateCounts, type SavedState } from '../../shared/exports'

/** How something stands: a shape and a colour, and the words that say it. */
export function Lamp({ state, children }: { state: SavedState; children: ReactNode }) {
  return (
    <span className="export-lamp" data-state={state}>
      {children}
    </span>
  )
}

/** The saved exports of an item counted by state. */
export function Counts({ saved, build }: { saved: readonly SavedStand[]; build: number | null }) {
  if (saved.length === 0) return <span className="export-none">no saved export</span>
  return (
    <span className="export-lamps">
      {stateCounts(saved, build).map(({ state, words }) => (
        <Lamp key={state} state={state}>
          {words}
        </Lamp>
      ))}
    </span>
  )
}

/** A part of the item that folds. Whether it is open is whoever draws it's to hold. */
export function Fold({ id, name, sum, open, onToggle, children }: { id: string; name: string; sum: ReactNode; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  return (
    <details className="export-fold" data-fold={id} open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault()
          onToggle(!open)
        }}
      >
        <span>{name}</span>
        <span className="export-sum">{sum}</span>
      </summary>
      <div className="export-in">{children}</div>
    </details>
  )
}

/** A long list, or a long sentence, behind one line that says what it is. */
export function More({ says, children }: { says: ReactNode; children: ReactNode }) {
  return (
    <details className="export-more">
      <summary>{says}</summary>
      <div>{children}</div>
    </details>
  )
}

/** One name alone; several behind their count. */
export function Names({ names, many, prefix = '' }: { names: string[]; many: string; prefix?: string }) {
  if (names.length === 1) return <p className="export-files num selectable">{`${prefix}${names[0]}`}</p>
  return (
    <More says={many}>
      <ul className="export-names num selectable">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </More>
  )
}
