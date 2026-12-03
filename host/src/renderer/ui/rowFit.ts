// Which of the project's items the bar's row holds. The row never scrolls: what it does not hold is behind the button
// at its end (`ProjectNav`).

export interface RowRoom {
  /** What is left of the row for the items and the button after the pages that always stay, in px. */
  room: number
  /** The width of the button. */
  more: number
  /** What stands between two of them. */
  gap: number
}

/**
 * The places of the items the row holds, in their order: all of them where they fit, else the first ones that fit
 * beside the button. The one on show (`current`, -1 for none) is always held: past the edge, it takes the last places
 * before the button. Where fewer than three would be held, the one on show is alone, and with none on show the row has
 * no item.
 */
export function rowFit(widths: readonly number[], { room, more, gap }: RowRoom, current: number): number[] {
  const span = (places: readonly number[]): number => places.reduce((sum, at) => sum + widths[at]!, 0) + gap * Math.max(0, places.length - 1)
  const all = widths.map((_, at) => at)
  if (span(all) <= room) return all
  const left = room - more - gap
  let first = 0
  while (first < widths.length && span(all.slice(0, first + 1)) <= left) first++
  let held = all.slice(0, first)
  if (current >= first) {
    while (first > 0 && span([...all.slice(0, first), current]) > left) first--
    held = [...all.slice(0, first), current]
  }
  // Fewer than that say little of the project: the picker has them all.
  if (held.length >= LEAST) return held
  return current < 0 ? [] : [current]
}

/** The fewest items a row that holds only some of them may hold, the one on show among them. */
const LEAST = 3
