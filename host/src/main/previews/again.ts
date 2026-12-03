// When a toolkit that gave no picture is worth asking again for: as what its checks find changes. An environment that
// was synced says so itself (`Engines.onSynced`); a release forgets by itself (`Previews.release`).

import type { ReadinessBook } from '../toolkits/readiness'
import type { Previews } from './queue'

export function forgetWhenReadinessChanges(readiness: Pick<ReadinessBook, 'onChange' | 'get'>, toolkits: () => readonly string[], previews: Pick<Previews, 'forget'>): void {
  /** What each toolkit's checks last found, once they had answered. */
  const found = new Map<string, string>()
  readiness.onChange(() => {
    for (const id of toolkits()) {
      const { state, checks } = readiness.get(id)
      // A run under way says nothing yet.
      if (state === 'checking' || state === 'unknown') continue
      const now = JSON.stringify([state, checks.map((one) => [one.id, one.ok, one.found])])
      if (found.get(id) === now) continue
      found.set(id, now)
      previews.forget(id)
    }
  })
}
