// Waiting on a toolkit's work for no longer than it is given.

/** What `work` gave, or null when it has not settled in `ms`. */
export function within<T>(work: Promise<T>, ms: number): Promise<{ value: T } | null> {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => done(null), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        done({ value })
      },
      (e: unknown) => {
        clearTimeout(timer)
        fail(e)
      }
    )
  })
}

/** What was thrown, as text. */
export function said(e: unknown): string {
  try {
    return String(e instanceof Error ? e.message : e) || 'an error with no message'
  } catch {
    return 'something that cannot be shown as text'
  }
}
