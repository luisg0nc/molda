// A scope as a list offers it and tells it apart from another.

import type { EntryScope } from '@molda/sdk'
import type { LinkState } from '../../../shared/links'

export interface MoveTarget {
  scope: EntryScope
  label: string
}

export const idOfScope = (scope: EntryScope): string => (scope.on === 'item' ? scope.item : scope.on === 'link' ? scope.link : '')

export const sameScope = (a: EntryScope, b: EntryScope): boolean => a.on === b.on && idOfScope(a) === idOfScope(b)

/** Where a question can be: the whole project, each item and each link. */
export const moveTargets = (items: Iterable<string>, links: ReadonlyArray<Pick<LinkState, 'id' | 'a' | 'b' | 'says'>>): MoveTarget[] => [
  { scope: { on: 'project' }, label: 'The whole project' },
  ...[...items].map((item): MoveTarget => ({ scope: { on: 'item', item }, label: item })),
  ...links.map(({ id, a, b, says }): MoveTarget => ({ scope: { on: 'link', link: id }, label: `${a} ${says} ${b}` }))
]
