// The person's home folder, as main said it before the window was first drawn (`main.tsx`), and what the window shows
// of a path under it. Every room and page that shows a path, or main's words that may name one, goes through here.

import { tildePath, tildeText } from '../../shared/homePath'

let known: readonly string[] = []

export const setHomes = (homes: readonly string[]): void => {
  known = homes
}

export const homes = (): readonly string[] => known

/** A path as it is shown. */
export const shownAt = (path: string): string => tildePath(path, known)

/** Words that may name paths, as they are shown. */
export const shownWords = (words: string): string => tildeText(words, known)
