// A toolkit's folder, copied out of an AppImage for an engine's container. The AppImage's mount is the person's own
// (FUSE, with no `allow_other`), which a daemon that runs as root cannot enter, so a run that mounts a folder of it
// fails. A copy kept in the cache is mounted at the toolkit's own path instead, and everything the toolkit hands its
// engine still names that path. It is cache: losing it loses nothing, and the next start makes it again.
//
// Done in step, with no await, since `Engines.start` answers an engine at once, and a copy is 1 to 3 MB made once for
// each version of a toolkit. That also makes two starts at once one copy.

import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { MAX_TOOLKIT_BYTES } from './archive'

/** How a copy is named while it is made: a name no finished copy has, which a start that finds one deletes. */
const MAKING = '.making-'

/** The words of a copy that could not be made. */
export const copyWords = (why: string): string => `The toolkit could not be copied out of the AppImage for its container: ${why}`

/** What went wrong, for the person: a failed call's own words and its code, with no path in them. */
function reason(e: unknown): string {
  const code = (e as NodeJS.ErrnoException | undefined)?.code
  const message = e instanceof Error ? e.message : String(e)
  return code ? `${message.split(',')[0]!.replace(`${code}: `, '')} (${code})` : message
}

/** The name of a toolkit's copy: its version, and the start of the SHA-256 of its `toolkit.json`. A new one is a new copy. */
function nameOf(root: string): string {
  let bytes: Buffer
  try {
    bytes = readFileSync(join(root, 'toolkit.json'))
  } catch (e) {
    throw new Error(`toolkit.json could not be read (${reason(e)})`)
  }
  let version: unknown
  try {
    version = (JSON.parse(bytes.toString('utf8')) as { version?: unknown }).version
  } catch {
    throw new Error('toolkit.json is not JSON')
  }
  if (typeof version !== 'string' || version === '') throw new Error('toolkit.json has no version')
  // The version becomes a folder's name: nothing but what a version is made of.
  return `${version.replace(/[^0-9A-Za-z.+-]/g, '_')}-${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}`
}

/** Copies the plain files and folders of `from` into `to`, which is empty, following no link and leaving each one out. */
function copyPlain(from: string, to: string): void {
  let bytes = 0
  const walk = (inside: string): void => {
    for (const entry of readdirSync(join(from, inside), { withFileTypes: true })) {
      const path = join(inside, entry.name)
      const what = lstatSync(join(from, path))
      if (what.isDirectory()) {
        mkdirSync(join(to, path), { mode: what.mode & 0o777 })
        walk(path)
      } else if (what.isFile()) {
        bytes += what.size
        if (bytes > MAX_TOOLKIT_BYTES) throw new Error(`the toolkit holds more than ${MAX_TOOLKIT_BYTES / 1024 / 1024} MB`)
        copyFileSync(join(from, path), join(to, path))
      }
    }
  }
  walk('')
}

/**
 * The folder, in `into` (`<cache>/containers/<toolkit id>`), that holds a copy of the toolkit at `toolkitDir`, made now
 * if it is not there; every other folder of `into` is deleted once it is. It is made beside its place under a hidden name
 * and renamed, so it is whole or not there. Throws, in words, where it could not be made.
 */
export function copyOutOfAppImage(toolkitDir: string, into: string): string {
  try {
    const root = realpathSync(toolkitDir)
    const final = join(into, nameOf(root))
    mkdirSync(into, { recursive: true })
    if (lstatSync(into).isSymbolicLink()) throw new Error('its folder in the cache is a link')
    if (!isFolder(final)) {
      const making = mkdtempSync(join(into, `${MAKING}${randomBytes(2).toString('hex')}-`))
      try {
        copyPlain(root, making)
        try {
          renameSync(making, final)
        } catch (e) {
          // Another copy took its place meanwhile: it is as whole.
          if (!isFolder(final)) throw e
        }
      } finally {
        rmSync(making, { recursive: true, force: true })
      }
      for (const name of readdirSync(into)) if (join(into, name) !== final) rmSync(join(into, name), { recursive: true, force: true })
    }
    return final
  } catch (e) {
    throw new Error(copyWords(reason(e)))
  }
}

/** Whether `path` is a real folder, not a link to one. */
function isFolder(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}
