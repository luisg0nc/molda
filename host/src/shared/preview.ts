// Previews of shelf entries and library entries (`ShelfKindDef.preview`, `LibraryDef.preview`): the limits and the
// rules for what is passed on as a picture. The window draws a `glb` (it alone has WebGL) and main checks everything
// that comes back, so neither takes the other at its word.

import type { SceneContent } from '@molda/sdk'

/** How long a toolkit has to make one preview, from when it starts. One limit, in the Timeouts table. */
export const PREVIEW_TIMEOUT_MS = 30_000
/** The most bytes of an `image` a toolkit may answer. */
export const MAX_PREVIEW_IMAGE_BYTES = 1024 * 1024
/** The most bytes of a `glb` a toolkit may answer. */
export const MAX_PREVIEW_GLB_BYTES = 32 * 1024 * 1024
/** The most bytes of the picture the window makes of a `glb`. */
export const MAX_DRAWN_BYTES = 4 * 1024 * 1024
/** The size, in pixels, the window draws a `glb` at. */
export const PREVIEW_SIZE = { width: 320, height: 200 }
/** For the window's whole drawing of one `glb`. */
export const DRAW_TIMEOUT_MS = 10_000

/** What a preview is kept by. `library` is a library entry's; a shelf entry has none. */
export interface PreviewKey {
  toolkit: string
  version: string
  library?: string
  entry: string
}

export type PictureType = 'image/png' | 'image/svg+xml'

/** The cached file the window reads, which `cache.ts` has checked. */
export interface PreviewPicture {
  file: string
  type: PictureType
}

/** What the window is told of a preview: an address its `<img>` shows, and nothing it could follow. */
export interface PreviewShown {
  src: string
}

/** What main asks the window to draw (`view:ask`, kind `preview`). */
export interface DrawRequest {
  glb: Uint8Array
  space?: SceneContent['space']
  size: { width: number; height: number }
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const GLB = [0x67, 0x6c, 0x54, 0x46]

const starts = (bytes: Uint8Array, signature: number[]): boolean => bytes.length >= signature.length && signature.every((byte, at) => bytes[at] === byte)

export const isPng = (bytes: Uint8Array): boolean => bytes.length >= 24 && starts(bytes, PNG)
/** A binary glTF begins `glTF`. */
export const isGlb = (bytes: Uint8Array): boolean => bytes.length >= 12 && starts(bytes, GLB)

/** What a picture's first bytes say it is: a PNG, or an SVG (`<svg`, or `<?xml`, after a mark and blanks). */
export function pictureType(bytes: Uint8Array): PictureType | null {
  if (isPng(bytes)) return 'image/png'
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 256)).replace(/^﻿/, '').trimStart().toLowerCase()
  return head.startsWith('<svg') || head.startsWith('<?xml') ? 'image/svg+xml' : null
}

export const extensionOf = (type: PictureType): string => (type === 'image/png' ? 'png' : 'svg')
