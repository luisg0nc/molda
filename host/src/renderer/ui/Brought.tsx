// What the card of an entry or of a mark says of one a toolkit brought over with a folder it knew.

import type { ToolkitState } from '../../shared/toolkits'
import { useToolkits } from '../state/toolkits'

export const broughtWords = (toolkit: string, list: ReadonlyArray<Pick<ToolkitState, 'id' | 'name'>> | null): string =>
  `brought from ${list?.find((one) => one.id === toolkit)?.name ?? toolkit}`

export function Brought({ toolkit }: { toolkit: string }) {
  return <>{broughtWords(toolkit, useToolkits((s) => s.list))}</>
}
