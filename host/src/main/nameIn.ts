// What a project that is not open is called: its `molda.json` is read for its name alone, with nothing opened, no link
// followed and nothing written. The open project is named by its book (`projectFile.ts`).

import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { PROJECT_FILE, readProjectFile } from '../shared/projectFile'
import { shownName } from '../shared/projectName'
import { within } from '../shared/within'

/** The most of `molda.json` that is read for a name. */
const MOST_BYTES = 4 * 1024 * 1024
/** How long a folder is waited on: a disk that does not answer holds up no list. */
const NAME_MS = 2000

async function written(dir: string): Promise<string | undefined> {
  // A link is not followed, and a pipe is not waited on.
  const handle = await open(join(dir, PROJECT_FILE), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const what = await handle.stat()
    if (!what.isFile() || what.size > MOST_BYTES) return undefined
    const read = readProjectFile((await handle.readFile()).toString('utf8'))
    return read.ok ? read.file.name : undefined
  } finally {
    await handle.close()
  }
}

/** The name of the project in `dir`; its folder's where the file has none or cannot be read. It never rejects. */
export async function nameIn(dir: string): Promise<string> {
  const done = await within(written(dir).catch(() => undefined), NAME_MS)
  return shownName(done?.value, dir)
}
