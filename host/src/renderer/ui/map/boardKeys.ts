// Which of the Map's keys for making and joining a press is, with the focus where it is. The board's keys for moving over
// it are `useSurface.ts`'s; those are heard anywhere on the board, and these only where each means something.

import { type KeyPress, pressed } from '../../../shared/keys'

export type BoardAsk = 'new' | 'link' | 'rebuild' | 'menu' | 'words'

/** What has the focus: the board itself, a card (the ghost card is one) or a link's tag. */
export type BoardAt = 'board' | 'card' | 'tag'

const ASKS = [
  ['board.new', 'new', ['board', 'card']],
  ['board.link', 'link', ['card']],
  ['board.rebuild', 'rebuild', ['card']],
  ['board.menu', 'menu', ['card', 'tag']],
  ['board.words', 'words', ['tag']]
] as const

/** What a press asks for, with the focus there (null: on none of them); null too for a key held down or taken. */
export function boardKey(e: KeyPress & { repeat?: boolean; defaultPrevented?: boolean }, at: BoardAt | null): BoardAsk | null {
  if (e.repeat || e.defaultPrevented || at === null) return null
  return ASKS.find(([id, , where]) => (where as readonly BoardAt[]).includes(at) && pressed(e, id))?.[1] ?? null
}
