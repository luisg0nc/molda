// What the composer does with a picture that is pasted or dropped: tells it by its first bytes, refuses in words what is
// not one, and brings one under what is sent (`shared/chatPicture.ts`) before the prompt goes, so that what main keeps is
// what the agent is handed. Where a picture is drawn smaller it says so, and the thumbnail says "sent smaller".

import { fitEdge, MOST_PICTURES_PER_PROMPT, MOST_SENT_BYTES, MOST_SENT_EDGE, MOST_TAKEN_BYTES, PICTURE_WORDS, type PictureType, pictureTypeOf } from '../../../shared/chatPicture'

/** A picture the person has added to the box, ready to send. */
export interface TakenPicture {
  id: string
  /** What it is called in the box: the file's name. */
  name: string
  mediaType: PictureType
  /** The bytes that will be sent, in base64. */
  data: string
  bytes: number
  width: number
  height: number
  /** Made smaller than the person's own, to be sent. */
  smaller: boolean
}

/** What the browser does for the intake, behind an interface so that the rules are tried without one. */
export interface Decoder {
  /** The picture's size in pixels; null when it cannot be read as a picture. */
  size(file: Blob): Promise<{ width: number; height: number } | null>
  /** The picture drawn at that size and encoded as `type` (`quality` for a lossy one); null when it cannot be. */
  scale(file: Blob, width: number, height: number, type: PictureType, quality: number): Promise<Blob | null>
}

/** The browser's decoder: `createImageBitmap` and a canvas. */
export const browserDecoder: Decoder = {
  async size(file) {
    const bitmap = await createImageBitmap(file).catch(() => null)
    if (!bitmap) return null
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size.width > 0 && size.height > 0 ? size : null
  },
  async scale(file, width, height, type, quality) {
    const bitmap = await createImageBitmap(file).catch(() => null)
    if (!bitmap) return null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return null
      // A JPEG has no transparency: what was clear is white, not black.
      if (type === 'image/jpeg') {
        context.fillStyle = '#fff'
        context.fillRect(0, 0, width, height)
      }
      context.drawImage(bitmap, 0, 0, width, height)
      return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
    } finally {
      bitmap.close()
    }
  }
}

/** Bytes as base64, in pieces, since one `String.fromCharCode` of a large array would overflow the stack. */
export function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

/** How much smaller each try is, how many tries, and the quality of a lossy one. */
const STEP = 0.75
const TRIES = 6
const QUALITY = 0.9

let counter = 0

/**
 * The pictures of `files`, brought under what is sent, and the words for each that is not taken. `held` are the pictures
 * already in the box: 8 at most go with a message, so the rest of a drop is refused, once, in words.
 */
export async function takePictures(files: readonly File[], held: number, decoder: Decoder = browserDecoder): Promise<{ taken: TakenPicture[]; refused: string[] }> {
  const taken: TakenPicture[] = []
  const refused: string[] = []
  let tooMany = false
  for (const file of files) {
    const name = file.name === '' ? 'The picture' : file.name
    // What is no picture is refused before a count is made of it: it is not one of the 8, and it is not sent as text.
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
    if (pictureTypeOf(head) === null) {
      refused.push(PICTURE_WORDS.notPicture(name))
      continue
    }
    if (held + taken.length >= MOST_PICTURES_PER_PROMPT) {
      if (!tooMany) refused.push(PICTURE_WORDS.tooMany)
      tooMany = true
      continue
    }
    if (file.size > MOST_TAKEN_BYTES) {
      refused.push(PICTURE_WORDS.tooBig(name))
      continue
    }
    const size = await decoder.size(file)
    if (!size) {
      refused.push(PICTURE_WORDS.unreadable(name))
      continue
    }
    const one = await bringUnder(file, name, size, decoder)
    if (one) taken.push(one)
    else refused.push(PICTURE_WORDS.stillBig(name))
  }
  return { taken, refused }
}

async function bringUnder(file: File, name: string, size: { width: number; height: number }, decoder: Decoder): Promise<TakenPicture | null> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mediaType = pictureTypeOf(bytes)!
  const made = (data: Uint8Array, type: PictureType, width: number, height: number, smaller: boolean): TakenPicture => ({ id: `picture-${(counter += 1)}`, name, mediaType: type, data: toBase64(data), bytes: data.length, width, height, smaller })
  const fit = fitEdge(size.width, size.height, MOST_SENT_EDGE)
  if (fit.width === size.width && fit.height === size.height && bytes.length <= MOST_SENT_BYTES) return made(bytes, mediaType, size.width, size.height, false)

  // Smaller in the shape it has, by steps, until it is under the bytes; a PNG that will not get there is tried as a JPEG.
  for (const type of mediaType === 'image/png' ? (['image/png', 'image/jpeg'] as const) : ([mediaType] as const)) {
    let { width, height } = fit
    for (let step = 0; step < TRIES; step += 1) {
      const blob = await decoder.scale(file, width, height, type, QUALITY)
      if (blob && blob.size <= MOST_SENT_BYTES) {
        const out = new Uint8Array(await blob.arrayBuffer())
        // What came back is told by its own bytes too: a canvas that cannot encode a type answers a PNG.
        const told = pictureTypeOf(out)
        if (told) return made(out, told, width, height, true)
      }
      if (!blob) break
      width = Math.max(1, Math.round(width * STEP))
      height = Math.max(1, Math.round(height * STEP))
    }
  }
  return null
}
