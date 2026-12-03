// How an item and the things in it are named: one rule, so that the window, main and the project file take the same
// names. A ref is `<item>` or `<item>/<rest>`, and the rest is the toolkit's.

/** An item's id, which is also its folder's name: 1 to 40 small letters, digits and hyphens, a letter first. */
export const ITEM_ID = /^[a-z][a-z0-9-]{0,39}$/

/**
 * The ids MOLDA keeps, which no item and no link may have, as they share their ids: the names of views (`show` and
 * `look` take one where they take an item's id), folders of a toolkit's storage that are the host's (a toolkit may name
 * its folders by items' ids), and what MOLDA names beside the items.
 */
export const RESERVED_IDS = ['map', 'assembly', 'scene', 'builds', 'export', 'exports', 'brief', 'shelf', 'project', 'history']

/** What is said of an id MOLDA keeps. */
export const keptId = (id: string): string => `"${id}" is a name MOLDA keeps, so no item or link can have it.`

/** The longest ref, in characters. */
export const MAX_REF = 200

/** The longest rest of a ref: what is left beside the shortest id and the `/`. */
export const MAX_REST = MAX_REF - 2

/** Whether this can follow `<item>/` in a ref. */
export const isRest = (rest: string): boolean => rest !== '' && rest.length <= MAX_REST && !/\s/.test(rest)

/**
 * Why `id` cannot be a new item's, beside the items' ids that are `taken` and the links' ids, in a sentence for the
 * person; null when it can.
 */
export function itemIdProblem(id: string, taken: string[], links: string[] = []): string | null {
  if (!ITEM_ID.test(id)) return "An item's id is 1 to 40 small letters, digits and hyphens, a letter first."
  if (RESERVED_IDS.includes(id)) return keptId(id)
  if (taken.includes(id)) return `The id "${id}" is taken.`
  if (links.includes(id)) return `"${id}" is the id of a link.`
  return null
}

/** What is said of a string that is no ref. */
export const notRef = (ref: string): string =>
  `${JSON.stringify(ref)} is not a ref: a ref is an item's id, or the id, "/" and a rest with no white space, ${MAX_REF} characters at most.`

/** The two parts of a ref, or null for a string that is none. Whether the item is there is not looked at. */
export function parseRef(ref: string): { item: string; rest: string | null } | null {
  if (ref.length > MAX_REF) return null
  const slash = ref.indexOf('/')
  const item = slash < 0 ? ref : ref.slice(0, slash)
  const rest = slash < 0 ? null : ref.slice(slash + 1)
  return ITEM_ID.test(item) && (rest === null || isRest(rest)) ? { item, rest } : null
}
