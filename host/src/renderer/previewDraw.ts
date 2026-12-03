// What main asks of the window for the previews: a binary glTF drawn as a PNG. Heard from the start of the window, since
// the Shelf room is no project's. Whatever goes wrong is the answer, in a sentence; main takes no answer at its word.

import { DRAW_TIMEOUT_MS, type DrawRequest } from '../shared/preview'
import { said, within } from '../shared/within'
import { drawGlb } from './scene/glbPicture'

/** The PNG of the request, or why there is none. It does not reject. */
export async function drawn(request: DrawRequest): Promise<{ data: Uint8Array } | { error: string }> {
  const stop = new AbortController()
  try {
    const done = await within(drawGlb(request, stop.signal), DRAW_TIMEOUT_MS)
    if (!done) return { error: `the picture was not drawn in ${DRAW_TIMEOUT_MS / 1000} s` }
    return { data: done.value }
  } catch (e) {
    return { error: said(e) }
  } finally {
    stop.abort()
  }
}

/** The pictures main asks for, from now on. Returns what stops it. */
export function connectPreviewDraw(): () => void {
  return window.molda.view.onAsk(({ id, kind, request }) => {
    if (kind !== 'preview') return
    void drawn(request as DrawRequest).then((answer) => window.molda.view.answer(id, answer))
  })
}
