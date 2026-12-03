// The pictures a chat keeps: files of a project's `.molda/chat/pictures/`, each named by the hash of its bytes. A
// record names one by hash, size and type, never by a path, and the path is made here alone, by main and the window.

/** The folder under `.molda` they are in, by its names. */
export const PICTURE_FOLDERS = ['chat', 'pictures'] as const

/** The types a picture may have, each with the ending of its file. */
export const PICTURE_ENDINGS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const
export type PictureType = keyof typeof PICTURE_ENDINGS

/** A picture that is kept, as a record names it. `bytes` is the size of its file. */
export interface KeptPicture {
  hash: string
  bytes: number
  mediaType: PictureType
  width?: number
  height?: number
}

/**
 * The pictures the person sends with a prompt. The window brings one under these before it is sent, and main holds the
 * prompt to the same rules, so that what is sent is what is kept.
 *
 * The edge and the size are well inside what the API takes: its vision guide (platform.claude.com/docs/en/build-with-claude/vision,
 * read 2026-12-02) gives 8000 x 8000 px and 10 MB base64-encoded for each image, and says one with a long edge over
 * 1568 px is scaled down before the model sees it, so a larger one only costs time. 4 MiB of bytes is 5.6 MB of base64.
 */
export const MOST_PICTURES_PER_PROMPT = 8
/** The long edge, in pixels, a picture is sent at: a larger one is made smaller first. */
export const MOST_SENT_EDGE = 2000
/** The bytes of a picture as it is sent: a larger one is made smaller first. */
export const MOST_SENT_BYTES = 4 * 1024 * 1024
/** The bytes of a picture that is taken in at all, before it is made smaller; the store's limit. */
export const MOST_TAKEN_BYTES = 8 * 1024 * 1024

/** A picture of a prompt as the window hands it to main: its bytes in base64. The type is read from the bytes. */
export interface PromptPicture {
  data: string
}

/** What the person is told when a picture does not go, in the words both sides use. */
export const PICTURE_WORDS = {
  tooMany: `At most ${MOST_PICTURES_PER_PROMPT} pictures go with a message.`,
  notPicture: (name: string): string => `${name} is not a PNG, JPEG or WebP picture, so it is not sent.`,
  /** `most` is the bytes it is over: what is taken in, by the window, and what is sent, by main. */
  tooBig: (name: string, most = MOST_TAKEN_BYTES): string => `${name} is over ${most / 1024 / 1024} MiB, so it is not sent.`,
  unreadable: (name: string): string => `${name} could not be read as a picture, so it is not sent.`,
  tooLong: (name: string): string => `${name} is over ${MOST_SENT_EDGE} px on its long edge, so it is not sent.`,
  stillBig: (name: string): string => `${name} cannot be made small enough to send (${MOST_SENT_BYTES / 1024 / 1024} MiB and ${MOST_SENT_EDGE} px on its long edge at most).`
}

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** What the first bytes say a picture is, whatever it was called; null for what is none of the three. */
export function pictureTypeOf(b: Uint8Array): PictureType | null {
  if (b.length >= 8 && PNG_HEAD.every((byte, i) => b[i] === byte)) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to))
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** A size brought under `most` on its long edge, its shape kept; as it is when it is under. */
export function fitEdge(width: number, height: number, most = MOST_SENT_EDGE): { width: number; height: number } {
  const edge = Math.max(width, height)
  if (edge <= most) return { width, height }
  const scale = most / edge
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

const HASH = /^[0-9a-f]{64}$/

/** The file of a record, from `.molda/`; null for one that names none, whatever a log says. */
export function pictureFile({ hash, mediaType }: { hash?: unknown; mediaType?: unknown }): string | null {
  if (typeof hash !== 'string' || !HASH.test(hash) || typeof mediaType !== 'string' || !Object.hasOwn(PICTURE_ENDINGS, mediaType)) return null
  return [...PICTURE_FOLDERS, `${hash}.${PICTURE_ENDINGS[mediaType as PictureType]}`].join('/')
}
