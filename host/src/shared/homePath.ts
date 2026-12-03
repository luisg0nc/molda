// How a path under the person's home is shown: with `~` in the home's place. It is only for what a person reads. A path
// that is asked about, opened or copied into a command stays whole.

/** The home folder, by each path it goes by (a home that is a link has two); undefined while it is not known. */
export type Homes = string | readonly string[] | undefined

/** The paths to look for, the longest first. One that is the root, or empty, says nothing. */
const rootsOf = (homes: Homes): string[] =>
  (typeof homes === 'string' ? [homes] : [...(homes ?? [])])
    .map((home) => home.replace(/\/+$/, ''))
    .filter((home) => home !== '')
    .sort((a, b) => b.length - a.length)

/** `path` with `~` where it is the home or is under it; any other as it is. */
export function tildePath(path: string, homes: Homes): string {
  const home = rootsOf(homes).find((one) => path === one || path.startsWith(`${one}/`))
  return home === undefined ? path : `~${path.slice(home.length)}`
}

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Words that name paths, such as why something was refused, with each path under the home shown by `~`. */
export function tildeText(text: string, homes: Homes): string {
  return rootsOf(homes).reduce(
    // Not inside a longer path or name before it, and not the start of another name after it: `/home/ana.old` is not
    // under `/home/ana`, and a full stop after it ends a sentence. `file://` before it is a path's start too.
    (left, home) => left.replace(new RegExp(`(?<![\\w.~-]|\\w/)${literal(home)}(?![\\w-]|\\.\\w)`, 'g'), '~'),
    text
  )
}
