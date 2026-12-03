// The file a new item is made from, as a kind or a toolkit's UI names it (`KindDef.createPick`, `UiHost.items.create`'s
// `pick`): one rule for both, so the form and the toolkit's own button ask the same way.

export interface FilePick {
  key: string
  title: string
  extensions: string[]
}

export const PICK_MUST = 'pick takes { key, title, extensions }: the input the file goes in, what the dialog says, and the endings a file may have, such as "txt".'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isName = (value: unknown, most: number): value is string => typeof value === 'string' && value !== '' && value.length <= most

/** The pick as it was named, copied; throws `PICK_MUST` for one that does not fit. */
export function readPick(pick: unknown): FilePick {
  const { key, title, extensions } = isObject(pick) ? pick : {}
  const endings = Array.isArray(extensions) && extensions.every((one) => typeof one === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(one))
  if (!isName(key, 64) || !isName(title, 200) || !endings) throw new Error(PICK_MUST)
  return { key, title, extensions: [...(extensions as string[])] }
}
