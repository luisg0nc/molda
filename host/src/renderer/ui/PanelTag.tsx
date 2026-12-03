// A panel of the left column on its tag, under its name, which a press folds and opens. Folded, it is only not shown.
// A toolkit's panel is one (`ItemPage.tsx`), and so is the app's own, of parts (`PartsPanel.tsx`).

import type { ReactNode, Ref as ElementRef } from 'react'
import { hint, type KeyId } from '../../shared/keys'
import { columnActions, useColumns } from '../state/columns'
import { Chevron } from './Chevron'
import { Tag } from './kit/Tag'

export interface PanelTagProps {
  /** What it is kept folded by (`shared/columns.ts`). */
  foldKey: string
  /** What names it among the column's: a toolkit's panel's id, or one of the app's, which starts with a colon. */
  id: string
  name: string
  /** Of the element a toolkit mounts its panel into. */
  bodyRef?: ElementRef<HTMLDivElement>
  /** Whether the text in it can be selected. */
  selectable?: boolean
  /** The key that folds it and opens it, which its press says. Whoever gives it hears it. */
  shortcut?: KeyId
  children?: ReactNode
}

export function PanelTag({ foldKey, id, name, bodyRef, selectable, shortcut, children }: PanelTagProps) {
  const folded = useColumns((columns) => columns.foldedPanels.includes(foldKey))
  const key = shortcut === undefined ? undefined : hint(shortcut)
  return (
    <Tag as="section" className="item-panel" aria-label={name} data-panel={id}>
      <h3 className="item-panel-name">
        <button
          type="button"
          aria-expanded={!folded}
          aria-keyshortcuts={key}
          title={`${folded ? 'Open' : 'Fold'} ${name}${key === undefined ? '' : ` (${key})`}`}
          onClick={() => columnActions.fold(foldKey, !folded)}
        >
          <Chevron />
          <span>{name}</span>
        </button>
      </h3>
      <div ref={bodyRef} className={selectable ? 'item-panel-body selectable' : 'item-panel-body'} hidden={folded}>
        {children}
      </div>
    </Tag>
  )
}
