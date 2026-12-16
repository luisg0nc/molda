// A move of the chat changes the room of the open page with the window as it was. A toolkit's view that watches its
// element hears of it; one that listens for the window to be resized, as MOLDA's own floating cards do, is told in the
// same words, once a frame at most: a drag draws once a frame (`chatResize.tsx`), but its release draws at once, and a
// slow frame can let that land in the frame of the draw before it.
import { useEffect, useRef } from 'react'

interface Sizes {
  chat: number
  window: number
}

/** What says `say` in the next frame, once for all that asked before it. */
export function saysOnceAFrame(say: () => void, frame: (fn: () => void) => void = (fn) => void requestAnimationFrame(fn)): () => void {
  let asked = false
  return () => {
    if (asked) return
    asked = true
    frame(() => {
      asked = false
      say()
    })
  }
}

const sayResized = saysOnceAFrame(() => window.dispatchEvent(new Event('resize')))

/** A change of the window's own has told of itself. */
export const chatMoved = (before: Sizes, now: Sizes): boolean => before.window === now.window && before.chat !== now.chat

export function useSaysChatMoved(chat: number, windowWidth: number): void {
  const before = useRef<Sizes>({ chat, window: windowWidth })
  useEffect(() => {
    const now = { chat, window: windowWidth }
    const moved = chatMoved(before.current, now)
    before.current = now
    // After the page is drawn at its new width: whoever hears it measures what is there.
    if (moved) sayResized()
  }, [chat, windowWidth])
}
