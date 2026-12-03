// The entries of one item or link, in a drawer over the Map, with the button that adds one at its foot. All of the
// brief, and what is on something that has left the project, is the Brief page's (`BriefPage.tsx`).

import type { EntryScope } from '@molda/sdk'
import { type ReactNode, useEffect, useRef } from 'react'
import type { Entry, KeptApart } from '../../../shared/brief'
import { pressed } from '../../../shared/keys'
import type { LinkState } from '../../../shared/links'
import { entriesOn } from '../../state/brief'
import { isGone } from './applies'
import { EntryCard } from './EntryCard'
import { AddEntry, type NewEntryOfPerson } from './EntryForm'
import { labelOf, type ListContext, useHeld } from './held'
import { Kept } from './Kept'
import { idOfScope } from './scopes'

export interface DrawerViewProps extends ListContext {
  scope: EntryScope
  /** All the project's, oldest first. */
  entries: Entry[]
  links: LinkState[]
  /** The ids of the project's items; null while they are not read. */
  items: ReadonlySet<string> | null
  /** Why the brief is not written, if it is not. */
  refusal: string | null
  kept: KeptApart
  onClose: () => void
  onAdd: (entry: NewEntryOfPerson) => unknown
  onFiles?: (scope: EntryScope, files: File[]) => unknown
  /** What else is done with the scope, under the button that adds. It is there though the brief is not written. */
  foot?: ReactNode
}

export function DrawerView({ scope, entries, links, items, refusal, kept, onClose, onAdd, onFiles, actionsOf, numberOf, foot }: DrawerViewProps) {
  const close = useRef<HTMLButtonElement>(null)
  // The keys go to the drawer as it opens, and back to what opened it as it goes.
  useEffect(() => {
    const from = document.activeElement
    close.current?.focus()
    return () => {
      const now = document.activeElement
      if ((now === null || now === document.body) && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true })
    }
  }, [])

  const name = scope.on === 'project' ? 'The whole project' : labelOf(scope, links, items)
  const there = !isGone(scope, items, links)
  const mine = entriesOn(entries, scope)
  return (
    <aside
      className="entry-drawer"
      role="dialog"
      aria-label={`Entries: ${name}`}
      onKeyDown={(e) => {
        if (e.defaultPrevented || !pressed(e, 'sheet.close')) return
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
    >
      <header className="entry-drawer-head">
        <h2 className="entry-drawer-name">{name}</h2>
        <button ref={close} type="button" className="molda-button molda-button-quiet" aria-label="Close" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="entry-drawer-body">
        {mine.length ? (
          <div className="entry-list">
            {mine.map((entry) => (
              <EntryCard key={entry.id} entry={entry} promptNumber={numberOf?.(entry)} {...actionsOf?.(entry)} />
            ))}
          </div>
        ) : (
          <p className="brief-none">Nothing here yet.</p>
        )}
        <Kept kept={kept} />
      </div>
      {refusal !== null && <p className="brief-refusal selectable">{refusal}</p>}
      {(foot !== undefined || (refusal === null && there)) && (
        <div className="entry-drawer-foot">
          {/* Another scope is another form: nothing typed for one goes to the next. */}
          {refusal === null && there && <AddEntry key={`${scope.on} ${idOfScope(scope)}`} scope={scope} links={links} onAdd={onAdd} onFiles={onFiles} />}
          {foot}
        </div>
      )}
    </aside>
  )
}

export function EntryDrawer({ scope, entries, links, onClose, foot }: { scope: EntryScope; entries: Entry[]; links: LinkState[]; onClose: () => void; foot?: ReactNode }) {
  const { items, refusal, kept, actionsOf, numberOf, add, addFiles } = useHeld(links)
  return <DrawerView scope={scope} entries={entries} links={links} items={items} refusal={refusal} kept={kept} onClose={onClose} onAdd={add} onFiles={addFiles} actionsOf={actionsOf} numberOf={numberOf} foot={foot} />
}
