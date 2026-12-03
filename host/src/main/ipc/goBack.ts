// The channels of Go back: what it would do to an item, and the person's yes. Both are the person's alone.

import type { GoBackDesk } from '../goBack'
import type { IpcSeam } from './seam'

export function registerGoBackIpc({ handle, mustBeOpen }: IpcSeam, desk: Pick<GoBackDesk, 'plan' | 'go'>): void {
  /** A number the window names that is no build's is 0, which no record has. */
  const number = (asked: unknown): number => (Number.isSafeInteger(asked) && (asked as number) >= 1 ? (asked as number) : 0)
  handle('goBack:plan', (id: unknown, itemId: unknown, build: unknown) => desk.plan(mustBeOpen(id), String(itemId), number(build)))
  handle('goBack:go', (id: unknown, itemId: unknown, build: unknown) => desk.go(mustBeOpen(id), String(itemId), number(build)))
}
