// What the previews made are kept in: MOLDA's own cache folder, never a toolkit's, so that deleting it loses nothing.
// A picture is `<root>/previews/<toolkit>/<version>/<entry>.png|svg`, each name a hash of what it stands for, so no name
// a toolkit chose is ever a path. A new version of a toolkit makes its previews again, and the old version's are
// deleted as the first of the new one is kept.

import { createHash, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { extensionOf, MAX_DRAWN_BYTES, MAX_PREVIEW_IMAGE_BYTES, type PictureType, type PreviewKey, type PreviewPicture, pictureType } from '../../shared/preview'

/** The folder the cache is in, under the cache root. */
export const PREVIEWS = 'previews'
/** Where what a toolkit is handed to write in is made, under the cache's folder. */
export const WORKING = '.working'

const hashed = (...parts: Array<string | undefined>): string => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)

const TYPES: PictureType[] = ['image/png', 'image/svg+xml']

/** The bytes of a plain file, never through a link, of at most `most`; null for anything else. */
export async function plainBytes(path: string, most: number): Promise<Buffer | null> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null)
  if (!handle) return null
  try {
    const what = await handle.stat()
    return what.isFile() && what.size <= most ? await handle.readFile() : null
  } catch {
    return null
  } finally {
    await handle.close()
  }
}

export class PreviewCache {
  constructor(private readonly root: () => string) {}

  /** The folder of a toolkit's version's pictures. */
  private versionDir({ toolkit, version }: PreviewKey): string {
    return join(this.root(), PREVIEWS, hashed(toolkit), hashed(version))
  }

  private base(key: PreviewKey): string {
    return join(this.versionDir(key), hashed(key.library, key.entry))
  }

  /** A kept picture, read again as it is: its bytes must still be what its name says. Null for none. */
  async get(key: PreviewKey): Promise<PreviewPicture | null> {
    for (const type of TYPES) {
      const file = `${this.base(key)}.${extensionOf(type)}`
      const bytes = await plainBytes(file, type === 'image/png' ? MAX_DRAWN_BYTES : MAX_PREVIEW_IMAGE_BYTES)
      if (bytes && pictureType(bytes) === type) return { file, type }
    }
    return null
  }

  /** Keeps a picture, whole or not at all, and deletes the older versions of the toolkit's. */
  async put(key: PreviewKey, bytes: Uint8Array, type: PictureType): Promise<PreviewPicture> {
    const dir = this.versionDir(key)
    await mkdir(dir, { recursive: true })
    const file = `${this.base(key)}.${extensionOf(type)}`
    const beside = join(dir, `.${randomBytes(6).toString('hex')}.tmp`)
    const handle = await open(beside, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600)
    try {
      await handle.writeFile(bytes)
    } finally {
      await handle.close()
    }
    try {
      // The other type's file of the same entry is no longer the picture.
      await rm(`${this.base(key)}.${extensionOf(type === 'image/png' ? 'image/svg+xml' : 'image/png')}`, { force: true })
      await rename(beside, file)
    } catch (e) {
      await rm(beside, { force: true })
      throw e
    }
    await this.dropOtherVersions(key)
    return { file, type }
  }

  private async dropOtherVersions(key: PreviewKey): Promise<void> {
    const toolkit = join(this.root(), PREVIEWS, hashed(key.toolkit))
    const mine = hashed(key.version)
    const names = await readdir(toolkit).catch(() => [] as string[])
    await Promise.all(names.filter((name) => name !== mine).map((name) => rm(join(toolkit, name), { recursive: true, force: true }).catch(() => {})))
  }
}
