// The pictures of shelf and library entries that are on screen. One entry may be shown in two places at once (a row and
// the pane beside it), and main takes the newest ask for an entry as the only one, so the window asks once for each and
// tells every place that shows it. When main says a toolkit's pictures are worth asking for again, those that gave none
// are, and those on their way.

import { useEffect, useState } from 'react'
import type { PreviewShown } from '../../shared/preview'

export interface PreviewSource {
  ask(): Promise<PreviewShown | null>
  /** Nobody shows it any more. */
  leave(): Promise<unknown>
}

/** An address of the picture; null for none; undefined until main has answered. */
export type Picture = string | null | undefined

interface Slot {
  toolkit: string
  source: PreviewSource
  picture: Picture
  /** Which ask is the newest: an older one's answer is dropped. */
  asked: number
  told: Set<(picture: Picture) => void>
}

export class PreviewShares {
  private readonly slots = new Map<string, Slot>()

  /** Shows an entry's picture: `cb` hears what is known now and each answer after. What it returns stops showing it. */
  watch(key: string, toolkit: string, source: PreviewSource, cb: (picture: Picture) => void): () => void {
    let slot = this.slots.get(key)
    const fresh = !slot
    if (!slot) this.slots.set(key, (slot = { toolkit, source, picture: undefined, asked: 0, told: new Set() }))
    const mine = slot
    mine.told.add(cb)
    cb(mine.picture)
    if (fresh) this.ask(mine)
    return () => {
      if (!mine.told.delete(cb) || mine.told.size > 0) return
      mine.asked++
      this.slots.delete(key)
      mine.source.leave().catch(() => {})
    }
  }

  again(toolkit: string): void {
    for (const slot of this.slots.values()) {
      if (slot.toolkit !== toolkit || typeof slot.picture === 'string') continue
      this.ask(slot)
    }
  }

  private ask(slot: Slot): void {
    const mine = ++slot.asked
    const answer = (picture: string | null): void => {
      if (mine !== slot.asked) return
      slot.picture = picture
      for (const cb of slot.told) cb(picture)
    }
    slot.source.ask().then(
      (shown) => answer(shown?.src ?? null),
      // Nothing is said of a failure: main logs it.
      () => answer(null)
    )
  }
}

/** The window's own, which hears main from the first picture it shows. */
let shared: PreviewShares | undefined

function windowShares(): PreviewShares {
  if (!shared) {
    const made = (shared = new PreviewShares())
    window.molda.shelf.onPreviewsAgain((toolkit) => made.again(toolkit))
  }
  return shared
}

/**
 * The picture under `key`, asked for while `wanted`, which is while its place is on screen. What came is kept drawn
 * while it is not. `source` is read when the key is first shown.
 */
export function usePreview(key: string, toolkit: string, source: () => PreviewSource, wanted: boolean): Picture {
  const [seen, setSeen] = useState<{ key: string; picture: Picture }>({ key, picture: undefined })
  useEffect(() => {
    if (!wanted) return
    return windowShares().watch(key, toolkit, source(), (picture) => setSeen((was) => (picture === undefined && was.key === key ? was : { key, picture })))
  }, [key, toolkit, wanted])
  return seen.key === key ? seen.picture : undefined
}
