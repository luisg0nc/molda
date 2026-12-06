// Two names that are one file on any computer MOLDA runs on are one name on every computer: some take names that differ
// only in capitals, or in how an accented letter is stored, for one file. Whatever compares such names asks here.
// What is recorded keeps a name as it was written.

/**
 * A file's name as every computer tells it from another's. It takes no locale. The letters are folded, not only
 * lowercased, since macOS's disk takes `µ` for `μ` and `ſ` for `s`: to capitals and back, which makes `ß` and `ss` one
 * name too. Lowercased first, so that `ẞ`, which has no other way there, goes with `ß`. The dotless `ı` is left out of
 * the way to capitals, where it would become the `I` of `i`: the disk keeps the two apart.
 */
export const fileKey = (name: string): string =>
  name
    .normalize('NFC')
    .toLowerCase()
    .split('ı')
    .map((part) => part.toUpperCase())
    .join('ı')
    .toLowerCase()
    .normalize('NFC')

/** Whether the two names are one file somewhere. */
export const sameFile = (one: string, other: string): boolean => fileKey(one) === fileKey(other)

/** The first two of these that are one file; null when each is its own. */
export function oneFileTwice(names: readonly string[]): [string, string] | null {
  const seen = new Map<string, string>()
  for (const name of names) {
    const before = seen.get(fileKey(name))
    if (before !== undefined) return [before, name]
    seen.set(fileKey(name), name)
  }
  return null
}

/** What sets apart two names that are one file, in words. */
export const apartIn = (one: string, other: string): string => (one.normalize('NFC') === other.normalize('NFC') ? 'in how an accented letter is stored' : 'in capital letters')

/** The first of `names` that is the same file as `name` somewhere and is not spelled as it; null for none. */
export const otherSpelling = (names: readonly string[], name: string): string | null => names.find((one) => one !== name && sameFile(one, name)) ?? null
