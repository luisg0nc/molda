import type { ReactNode } from 'react'

/**
 * What is set in the face of numbers in a sentence: a number, a version, and a name made of capitals or one letter
 * and digits (`U1`, `h12`), whole. A name is one thing: half of it in another face reads as two.
 */
const SET = /(\bv\d+(?:\.\d+)+\b|\b[A-Z]{1,4}\d+(?:\.[A-Z]?\d+)?\b|\b[a-z]\d+\b|-?\d[\d.,]*\d|-?\d)/

/** A sentence in pieces: every second one, from the second, is set apart. (`['', 'S1', ' is aligned by ', '4', ' pairs']`.) */
export function numberedPieces(text: string): string[] {
  return text.split(SET)
}

/** A sentence with every number and every such name of it in the monospace face. */
export function numbered(text: string): ReactNode[] {
  return numberedPieces(text).map((piece, n) =>
    n % 2 === 1 ? (
      <span key={n} className="num">
        {piece}
      </span>
    ) : (
      piece
    )
  )
}

/** A sentence as one starts: with a capital. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
