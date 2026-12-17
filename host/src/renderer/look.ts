// `look`, as the window does it: the picture main asks for, of a 3D view or of a toolkit's view, or in a sentence why
// there is none. It is given up at the time main gives it, and what was made for it is let go.

import { type LookAnswer, type LookRequest, type NotDrawn, type PicturedTools, notPassedOn, pictureProblem, tooSlow } from '../shared/look'
import { said, within } from '../shared/within'
import { scenePicture } from './scene/picture'
import { captureView } from './toolkits/views'
import { reason } from './ui/reason'

/**
 * The picture, not yet taken for one, and, for the Assembly, the items it left out and those it drew of the ones that
 * stand on another; of a 3D view in the agent's own look, what it drew of the person's view tools.
 */
async function pictureOf(request: LookRequest, signal: AbortSignal): Promise<{ taken: unknown; notDrawn?: NotDrawn[]; followers?: string[]; hidden?: string[]; references?: string[]; looking?: string; tools?: PicturedTools }> {
  const { projectId, view, size, options } = request
  const items = await window.molda.items.list(projectId).catch((e: unknown) => {
    throw new Error(`${view} was not pictured: ${reason(e)}`)
  })
  if (view === 'assembly') {
    const taken = await scenePicture(request, items, signal)
    return { taken, notDrawn: taken.notDrawn, followers: taken.followers, hidden: taken.hidden, references: taken.references, tools: taken.tools }
  }
  const [itemId, viewId] = view.split('/')
  const item = items.find((one) => one.id === itemId)
  if (!item) throw new Error(`${view} cannot be pictured: there is no item "${itemId}".`)
  if (viewId !== 'scene') return { taken: await captureView(item, viewId, options, size, signal) }
  const taken = await scenePicture(request, items, signal)
  return { taken, looking: taken.looking, tools: taken.tools }
}

/** It does not reject: whatever goes wrong is the answer. */
export async function takePicture(request: LookRequest): Promise<LookAnswer> {
  const { view, size, timeoutMs } = request
  const time = new AbortController()
  try {
    const done = await within(pictureOf(request, time.signal), timeoutMs)
    if (!done) return { error: tooSlow(view) }
    const { taken, notDrawn, followers, hidden, references, looking, tools } = done.value
    const problem = pictureProblem(taken, size)
    if (problem !== null) return { error: notPassedOn(view, problem) }
    // Only what a picture is goes back: whatever else a toolkit put in it might not pass to main.
    const { data } = taken as { data: Uint8Array }
    return { picture: { data: new Uint8Array(data), mimeType: 'image/png', ...size }, ...(notDrawn?.length ? { notDrawn } : {}), ...(followers ? { followers } : {}), ...(hidden ? { hidden } : {}), ...(references ? { references } : {}), ...(looking !== undefined ? { looking } : {}), ...(tools ? { tools } : {}) }
  } catch (e) {
    return { error: said(e) }
  } finally {
    time.abort()
  }
}

/** What main asks the window to picture of this project, from now on. Returns what stops it. */
export function connectLook(project: string): () => void {
  return window.molda.view.onAsk(({ id, kind, request }) => {
    if (kind !== 'look') return
    const asked = request as LookRequest
    if (asked.projectId !== project) return window.molda.view.answer(id, { error: `${asked.view} was not pictured: that project is not on show.` })
    void takePicture(asked).then((answer) => window.molda.view.answer(id, answer))
  })
}
