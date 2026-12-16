// A move of the chat changes the room of the open page with the window as it was. A toolkit's view that watches its
// element hears of it; one that listens for the window to be resized, as MOLDA's own floating cards do, is told in the
// same words, once a frame at most: a drag draws once a frame (`chatResize.tsx`), but its release draws at once, and a
// slow frame can let that land in the frame of the draw before it, so a second in one frame waits for the next.
import { useEffect, useRef } from 'react'

interface Sizes {
  chat: number
  window: number
}

/**
 * What says `say` at once where it was not said in this frame, and else once in the next frame for all that asked
 * meanwhile: never twice in one frame, and never later than it must be.
 */
export function saysOnceAFrame(say: () => void, frame: (fn: () => void) => void = (fn) => void requestAnimationFrame(fn)): () => void {
  /** It was said in this frame. */
  let spent = false
  /** Asked again in this frame: said in the next. */
  let owed = false
  const atNextFrame = (): void =>
    frame(() => {
      if (!owed) return void (spent = false)
      owed = false
      say()
      atNextFrame()
    })
  return () => {
    if (spent) return void (owed = true)
    spent = true
    say()
    atNextFrame()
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
