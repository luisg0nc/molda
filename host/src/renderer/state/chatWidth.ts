// The width the person chose for the chat, as the window holds it: null while it is the default. What is drawn is held
// to what the window has room for (`shared/chatWidth.ts`). Main keeps it in config.json.
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

export const chatWidthStore = createStore<{ chosen: number | null }>(() => ({ chosen: null }))

/** How many times the person has chosen: what main answers to a question asked before one is old. */
let choices = 0

export const chatWidthActions = {
  /** Draws it, as a drag does at each frame. */
  show(width: number): void {
    choices += 1
    chatWidthStore.setState({ chosen: width })
  },
  /** Draws it and has main keep it; null goes back to the default. */
  keep(width: number | null): void {
    choices += 1
    chatWidthStore.setState({ chosen: width })
    window.molda.layout.setChatWidth(width).catch((e: unknown) => console.error(e))
  },
  /** As the window began: for tests. */
  reset(): void {
    chatWidthStore.setState({ chosen: null })
  }
}

/** Reads the width main keeps. */
export function connectChatWidth(): void {
  const before = choices
  window.molda.layout.chatWidth().then(
    (chosen) => {
      if (choices === before) chatWidthStore.setState({ chosen })
    },
    (e: unknown) => console.error(e)
  )
}

export const useChosenChatWidth = (): number | null => useStore(chatWidthStore, (s) => s.chosen)
