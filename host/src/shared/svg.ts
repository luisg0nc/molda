// What the bytes of an icon have to be: asked when a toolkit is read (`main/toolkits/icon.ts`), again when one that is
// not loaded is served (`main/protocols.ts`), and by the window of a scene tool's (`renderer/state/sceneTools.ts`).
// Nothing here parses an SVG beyond finding what it starts with.

/** A toolkit's logo is under this. */
export const MAX_ICON_BYTES = 64 * 1024

const SPACE = /\s/

/** Where the markup that opens at `at` ends, past its `end`; -1 where it never does. */
function past(text: string, at: number, end: string): number {
  const found = text.indexOf(end, at)
  return found < 0 ? -1 : found + end.length
}

/** Where a `<!DOCTYPE` that opens at `at` ends: at the first `>` that is in no `[...]` of its own. */
function pastDoctype(text: string, at: number): number {
  let inside = false
  for (let i = at + 2; i < text.length; i++) {
    const c = text[i]
    if (c === '[') inside = true
    else if (c === ']') inside = false
    else if (c === '>' && !inside) return i + 1
    else if (c === '<' && !inside) return -1
  }
  return -1
}

/** Whether the first element of a text is `<svg`, after nothing but spaces, comments, declarations and a doctype. */
export function startsAsSvg(text: string): boolean {
  let at = text.startsWith('﻿') ? 1 : 0
  while (at >= 0 && at < text.length) {
    if (SPACE.test(text[at]!)) at++
    else if (text.startsWith('<?', at)) at = past(text, at + 2, '?>')
    else if (text.startsWith('<!--', at)) at = past(text, at + 4, '-->')
    else if (text.startsWith('<!DOCTYPE', at)) at = pastDoctype(text, at)
    else return /^<svg[\s/>]/.test(text.slice(at, at + 5))
  }
  return false
}
