// MOLDA's config file, held in memory for the run: what is saved is what is read from then on, however long the file
// takes, so that two changes in quick succession lose nothing. One copy of MOLDA runs at a time, so nothing else
// writes the file meanwhile.

import { readFile, rename } from 'node:fs/promises'
import { APP_TITLE } from '../shared/app'
import { writeFileAtomic } from './atomic'
import { type Config, configOf } from './known'

export interface ConfigStore {
  /** The config as it stands: what was saved last, written or not. */
  read(): Config
  /** Holds it at once, and writes it. Rejects when it cannot be written. */
  save(next: Config): Promise<void>
  /** What is still being written, which never rejects; null at rest. */
  writing(): Promise<void> | null
}

/** Renames a config file that cannot be used to `<name>.bad-<time>` beside it, and logs one line of it. Never rejects. */
async function moveAside(path: string, why: Error): Promise<void> {
  const aside = `${path}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`
  const outcome = await rename(path, aside).then(
    () => `it is kept as ${aside}`,
    (e: Error) => `and it could not be moved aside (${e.message})`
  )
  // A parser's message may quote the file over several lines.
  console.error(`${APP_TITLE} cannot use its config file ${path} (${why.message}): ${outcome}`.replace(/\s*\n\s*/g, ' '))
}

/** The config in `path`, which is read now; with no path, one held for this run alone. */
export async function openConfig(path: string | null): Promise<ConfigStore> {
  let held = configOf(null)
  if (path !== null) {
    try {
      held = configOf(JSON.parse(await readFile(path, 'utf8')))
    } catch (e) {
      // No file yet is nothing to say. Any other is kept for the person: the next save would be over it.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') await moveAside(path, e as Error)
    }
  }
  let pending = 0
  let last: Promise<void> = Promise.resolve()
  return {
    read: () => held,
    save(next) {
      held = next
      if (path === null) return Promise.resolve()
      pending += 1
      // Writes of one file land in the order they were made (`writeFileAtomic`).
      const written = writeFileAtomic(path, `${JSON.stringify(next, null, 2)}\n`).finally(() => (pending -= 1))
      last = written.catch(() => {})
      return written
    },
    writing: () => (pending > 0 ? last : null)
  }
}
