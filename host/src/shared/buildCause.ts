// Why a build was made, as the window says it. A toolkit's note is shown as it was given, after who: nothing here reads
// it, or anything a toolkit keeps of a build.

import type { BuildCause } from '@molda/sdk'
import { listWords } from './builds'

/** What of a listed build says why it was made (`BuildSummary`). */
export interface Why {
  cause?: BuildCause
  /** The build the person went back to, of the first build made after it. */
  backTo?: number
  /** The number of the prompt of the cause's turn, and its first words, when the chat's log has it. */
  prompt?: number
  promptSaid?: string
  /** The items a build made for what its item reads was made because of; absent when its record doesn't say. */
  readsChanged?: string[]
}

/** Who or what, in words. `toolkit` is the name of the item's toolkit. */
function who({ by, turn }: BuildCause, { prompt, promptSaid, readsChanged }: Why, toolkit: string): string | null {
  switch (by) {
    case 'agent':
      if (prompt === undefined) return 'Claude'
      return `Claude, prompt ${prompt}${promptSaid ? `: ${promptSaid}` : ''}`
    case 'person':
      return 'you'
    case 'toolkit':
      return toolkit
    case 'outside':
      if (!turn) return 'a file changed outside'
      return `a file changed while Claude worked${prompt === undefined ? '' : ` (prompt ${prompt})`}`
    case 'reads':
      return `because ${readsChanged?.length ? listWords(readsChanged) : 'what it reads'} changed`
    case 'open':
      return 'when the project opened'
    default:
      // One a later MOLDA wrote.
      return null
  }
}

/** Null where there is nothing to say. */
export function causeWords(why: Why, toolkit: string): string | null {
  if (why.backTo !== undefined) return `went back to #${why.backTo}`
  const { cause } = why
  const said = cause ? who(cause, why, toolkit) : null
  if (said === null || !cause?.note) return said
  // A toolkit's note is what it did. Anyone else's stands apart, as a prompt's words may end in anything.
  return `${said}${cause.by === 'toolkit' ? ': ' : ' · '}${cause.note}`
}
