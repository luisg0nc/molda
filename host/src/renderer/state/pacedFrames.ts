// Only under test, where the window has no frame-rate limit (`main/index.ts`: without that a hidden window gets next
// to no frames). A loop that draws a frame from each frame, as a camera on its way does, then draws thousands a second,
// far more than the software GPU of a test draws, and whatever next waits for the GPU waits for all of them: seconds
// after a move of a quarter of a second. Frames are held here to a screen's usual 60 a second.

export const FRAME_MS = 1000 / 60

export interface Frames {
  request(fn: FrameRequestCallback): number
  cancel(id: number): void
}

/** `frames`, no more often than every `FRAME_MS`. What is asked for between two frames runs in one. */
export function pacedFrames(frames: Frames, report: (e: unknown) => void = (e) => reportError(e)): Frames {
  const waiting = new Map<number, FrameRequestCallback>()
  let asked = 0
  let coming = false
  let last = -Infinity

  const run = (now: number): void => {
    coming = false
    last = performance.now()
    // Those asked for by now: what one of them asks for is of the next frame.
    for (const id of [...waiting.keys()]) {
      const fn = waiting.get(id)
      if (!fn) continue
      waiting.delete(id)
      try {
        fn(now)
      } catch (e) {
        report(e)
      }
    }
    next()
  }
  const next = (): void => {
    if (coming || waiting.size === 0) return
    coming = true
    setTimeout(() => frames.request(run), Math.max(0, last + FRAME_MS - performance.now()))
  }

  return {
    request(fn) {
      waiting.set(++asked, fn)
      next()
      return asked
    },
    cancel: (id) => void waiting.delete(id)
  }
}
