// What the window holds of the open project that a list of entries needs: its items, what the person asks of main for
// an entry, and the numbers of the prompts Claude wrote entries in.

import type { EntryScope } from '@molda/sdk'
import { useMemo } from 'react'
import { type Entry, type KeptApart, scopeWords } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { useBrief } from '../../state/brief'
import { useItems } from '../../state/items'
import { useStore } from '../../state/store'
import { useProjectUsage } from '../../state/usage'
import { addFiles } from './addFiles'
import type { EntryActions } from './EntryCard'
import type { NewEntryOfPerson } from './EntryForm'
import { moveTargets } from './scopes'

export interface ListContext {
  /** What the person may ask of this entry. */
  actionsOf?: (entry: Entry) => EntryActions
  numberOf?: (entry: Entry) => number | undefined
}

/** Where a scope is, in words. While the items are not read, none is said to be gone. */
export const labelOf = (scope: EntryScope, links: LinkState[], items: ReadonlySet<string> | null): string =>
  items === null && scope.on === 'item' ? scope.item : scopeWords(scope, links, items ?? new Set())

export interface Held extends Required<ListContext> {
  /** The ids of the project's items; null while they are not read. */
  items: ReadonlySet<string> | null
  refusal: string | null
  kept: KeptApart
  /** A new entry of the person's. It rejects with why. */
  add(entry: NewEntryOfPerson): Promise<unknown>
  /** Files as references of a scope. It rejects, or answers, with why not. */
  addFiles(scope: EntryScope, files: File[]): unknown
}

export function useHeld(links: LinkState[]): Held {
  const project = useStore((s) => s.project)
  const list = useItems((s) => s.list)
  const { refusal, kept } = useBrief(project?.id ?? '')
  const rows = useProjectUsage()?.rows
  const items = useMemo(() => (list ? new Set(list.map((item) => item.id)) : null), [list])
  const numbers = useMemo(() => new Map(rows?.map((row) => [`${row.conversation} ${row.id}`, row.number])), [rows])
  const open = (): NonNullable<typeof project> => {
    if (!project) throw new Error('No project is open.')
    return project
  }
  const moveTo = moveTargets(items ?? [], links)
  return {
    items,
    refusal,
    kept,
    numberOf: ({ turn }) => (turn ? numbers.get(`${turn.conversation} ${turn.prompt}`) : undefined),
    actionsOf: ({ id }) => ({
      moveTo,
      onAnswer: (answer) => window.molda.brief.answer(open().dir, id, answer),
      onAdopt: () => window.molda.brief.adopt(open().id, id),
      onEdit: (text) => window.molda.brief.edit(open().id, id, { text }),
      onRemove: () => window.molda.brief.remove(open().id, id),
      onMove: (scope) => window.molda.brief.move(open().id, id, scope)
    }),
    add: async (entry) => window.molda.brief.add(open().id, entry),
    addFiles: (scope, files) => addFiles(open().id, scope, files)
  }
}
