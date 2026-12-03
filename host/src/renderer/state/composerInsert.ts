// What a toolkit's `chat.insert` reaches: the chat's box, which the composer registers while it is on show. The rules of
// the call are here (its length, the person's press, an open project); the box only puts the text where its caret is.

import { inPress } from './press'
import { store } from './store'

/** The most a toolkit may put in the box at once. */
export const MOST_INSERT = 2000

/** The box, as the composer gives it to be written in. */
export interface ComposerBox {
  /** Puts the text at the caret in place of what is selected, with the caret after it. */
  put(text: string): void
  /** Moves the keys to the box. */
  focus(): void
}

/** A text with `text` in place of the selection `start`..`end` (either way round), and where the caret then is. */
export function spliced(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const [from, to] = start <= end ? [start, end] : [end, start]
  return { value: value.slice(0, from) + text + value.slice(to), caret: from + text.length }
}

let box: ComposerBox | null = null

export const composerInsert = {
  /** The composer on show is the one box there is. Returns what lets it go. */
  register(next: ComposerBox): () => void {
    box = next
    return () => {
      if (box === next) box = null
    }
  },

  /**
   * `chat.insert`. A call that throws leaves the box as it was. It has to be made while an act of the person's is dealt
   * (`press.ts`), and with the browser's transient activation, which Escape gives none of.
   */
  insert(text: string): void {
    if (typeof text !== 'string') throw new Error('chat.insert takes a string')
    if (text.length < 1 || text.length > MOST_INSERT) throw new Error(`chat.insert takes 1 to ${MOST_INSERT} characters, not ${text.length}`)
    if (store.getState().project === null) throw new Error('chat.insert needs a project to be open')
    if (!inPress() || globalThis.navigator?.userActivation?.isActive !== true) {
      throw new Error("chat.insert can be called only in the handler of the person's own act, such as a press, a key or a choice in a field, not after a timer or an awaited call")
    }
    if (box === null) throw new Error('chat.insert has no box to write in: the chat is not on show or its session has ended')
    box.put(text)
    box.focus()
  }
}
