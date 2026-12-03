// What moves does so only for someone who has not asked for less of it. A drawing the scroll drives is started
// through this alone, so that with less motion asked for it is never loaded and never listens to the scroll.

/**
 * Runs `start` while none of the media queries in `held` matches. `start` answers, in its own time, the way to stop
 * what it started. A change of a query stops it or starts it again. A start that fails leaves the page as it was.
 */
export function whenMotion(held, start) {
  let running = null
  let wanted = false
  const follow = () => {
    const next = !held.some((query) => query.matches)
    if (next === wanted) return
    wanted = next
    if (!next) {
      const one = running
      running = null
      one?.then((stop) => stop?.(), () => {})
      return
    }
    running = Promise.resolve(start())
    running.catch(() => {})
  }
  for (const query of held) query.addEventListener('change', follow)
  follow()
}
