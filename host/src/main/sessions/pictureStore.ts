// The one writer of `<project>/.molda/chat/pictures/`: what a chat keeps of the pictures in it. A picture is whatever
// bytes begin as a PNG, a JPEG or a WebP does, whatever whoever handed them over called them. It is written once for
// its hash, under own.ts's rule, and the folder is held to a size: the oldest go first. It takes bytes only, so no
// caller can have it open a file by naming one.

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, lutimes, readdir, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { type KeptPicture, MOST_TAKEN_BYTES, PICTURE_FOLDERS, pictureFile, type PictureType, pictureTypeOf } from '../../shared/chatPicture'
import { ensureIgnored } from '../ignored'
import { FOLDER, ownFolder, whyNotOwn, writeOwn } from '../own'

/** A picture over this is not kept. */
export const MOST_PICTURE_BYTES = MOST_TAKEN_BYTES
/** The most the pictures of a project's chat hold together. */
export const MOST_CHAT_PICTURE_BYTES = 200 * 1024 * 1024

/** The names the store gives its files: no other file of the folder is counted or removed. */
const OURS = /^[0-9a-f]{64}\.(png|jpg|webp)$/

type Size = { width: number; height: number }

const sized = (width: number, height: number): Size | undefined => (width > 0 && height > 0 ? { width, height } : undefined)

/** A JPEG's size is in its frame header, one of the segments before the picture itself. */
function jpegSize(b: Buffer): Size | undefined {
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return undefined
    const marker = b[at + 1]
    // A fill byte, and the markers that stand alone.
    if (marker === 0xff) at += 1
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2
    // A start of frame: any of C0 to CF but the tables C4 and CC, and the reserved C8.
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return sized(b.readUInt16BE(at + 7), b.readUInt16BE(at + 5))
    else at += 2 + b.readUInt16BE(at + 2)
  }
  return undefined
}

/** A WebP says its size in its first chunk, each of its three kinds its own way. */
function webpSize(b: Buffer): Size | undefined {
  if (b.length < 30) return undefined
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8X') return sized(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1)
  if (kind === 'VP8 ') return sized(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff)
  if (kind !== 'VP8L') return undefined
  const bits = b.readUInt32LE(21)
  return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
}

/** What the first bytes say a picture is, with its size where it says one; null for what is none of the three. */
export function pictureOf(b: Buffer):{ mediaType: PictureType; width?: number; height?: number } | null {
  const mediaType = pictureTypeOf(b)
  if (mediaType === 'image/png') return { mediaType, ...(b.length >= 24 ? sized(b.readUInt32BE(16), b.readUInt32BE(20)) : undefined) }
  if (mediaType === 'image/jpeg') return { mediaType, ...jpegSize(b) }
  if (mediaType === 'image/webp') return { mediaType, ...webpSize(b) }
  return null
}

/** One change at a time for each project: a write and the pruning after it are one. */
const turns = new Map<string, Promise<unknown>>()

function inTurn<T>(dir: string, change: () => Promise<T>): Promise<T> {
  const turn = (turns.get(dir) ?? Promise.resolve()).catch(() => {}).then(change)
  turns.set(dir, turn)
  void turn.finally(() => turns.get(dir) === turn && turns.delete(dir)).catch(() => {})
  return turn
}

/** Removes the oldest of the pictures until they hold `most` bytes or less, and never `newest`, the one just kept. */
async function prune(dir: string, newest: string, most: number): Promise<void> {
  const folder = await ownFolder(dir, ...PICTURE_FOLDERS)
  const held: Array<{ path: string; name: string; size: number; at: number }> = []
  for (const name of await readdir(folder)) {
    if (!OURS.test(name)) continue
    const what = await lstat(join(folder, name)).catch(() => null)
    if (what?.isFile()) held.push({ path: join(folder, name), name, size: what.size, at: what.mtimeMs })
  }
  let total = held.reduce((sum, one) => sum + one.size, 0)
  for (const one of held.sort((a, b) => a.at - b.at)) {
    if (total <= most) return
    if (one.name === newest) continue
    await unlink(one.path)
    total -= one.size
  }
}

/**
 * Keeps a picture of the project's chat, once for its hash, and answers the record that names it. Null for what is not
 * kept: no PNG, JPEG or WebP, one over `MOST_PICTURE_BYTES`, and one that could not be written (own.ts tells the
 * person of a folder that is not MOLDA's own). It does not reject.
 */
export function keepPicture(dir: string, bytes: Uint8Array, { most = MOST_CHAT_PICTURE_BYTES } = {}): Promise<KeptPicture | null> {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const what = data.length <= MOST_PICTURE_BYTES ? pictureOf(data) : null
  if (!what) return Promise.resolve(null)
  const kept: KeptPicture = { hash: createHash('sha256').update(data).digest('hex'), bytes: data.length, ...what }
  const file = pictureFile(kept)!
  return inTurn(dir, async () => {
    // Each step of the way is looked at, and made: `writeOwn` looks at `.molda` alone.
    await ownFolder(dir, ...PICTURE_FOLDERS)
    await ensureIgnored(dir, [`${PICTURE_FOLDERS[0]}/`])
    await ownFolder(dir, ...PICTURE_FOLDERS)
    const path = join(dir, FOLDER, file)
    const there = await lstat(path).catch(() => null)
    // Kept already: it is the newest again, so that the card just made is not the first to lose it.
    if (there?.isFile() && there.size === data.length) await lutimes(path, new Date(), new Date())
    else await writeOwn(dir, file, data)
    await prune(dir, file.slice(file.lastIndexOf('/') + 1), most)
    return kept
  }).catch((e: Error) => {
    console.error(`a picture of the chat was not kept: ${e.message}`)
    return null
  })
}

/** `keepPicture` of data as an answer or a stream carries it (base64). What is too long to be small enough is not decoded. */
export function keepPictureData(dir: string, data: string): Promise<KeptPicture | null> {
  return data.length > Math.ceil(MOST_PICTURE_BYTES / 3) * 4 ? Promise.resolve(null) : keepPicture(dir, Buffer.from(data, 'base64'))
}

/** The bytes of a kept picture; null for one that is gone, or a record that names none. */
export async function readPicture(dir: string, record: { hash?: unknown; mediaType?: unknown }): Promise<Buffer | null> {
  const file = pictureFile(record)
  if (file === null || (await whyNotOwn(dir, ...PICTURE_FOLDERS)) !== null) return null
  return readFile(join(dir, FOLDER, file), { flag: constants.O_RDONLY | constants.O_NOFOLLOW }).catch(() => null)
}
