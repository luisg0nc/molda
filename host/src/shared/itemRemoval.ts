// What removing an item takes with it, and the words the window asks the yes with.

/** What a removal would take with the item, for the window to say before the yes. */
export interface ItemRemovalCounts {
  /** The links the item is in. */
  links: number
  /** The entries on the item and on those links. */
  entries: number
  /** How many of those entries are Claude's. */
  claudes: number
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** The question a removal is asked with, what stays, and what goes with the item. */
export function removalWords(id: string, { links, entries, claudes }: ItemRemovalCounts): { question: string; stays: string; goes: string } {
  const goes = ['It is taken out of molda.json.']
  if (links > 0) goes.push(`Its ${plural(links, 'link goes', 'links go')} with it.`)
  if (entries === 1) goes.push(`Its 1 entry goes with it${claudes ? ", and it is Claude's" : ''}.`)
  else if (entries > 1) goes.push(`Its ${entries} entries go with it${claudes ? `, ${claudes} of them Claude's` : ''}.`)
  if (links === 0 && entries === 0) goes.push('Nothing else goes with it.')
  return { question: `Remove the item ${id}?`, stays: 'Its folder and files stay as they are.', goes: goes.join(' ') }
}
