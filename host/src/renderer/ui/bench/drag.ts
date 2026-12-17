// A drag of the bench's: the needle on the ruler, or the arrow on the model. It follows the pointer until it is let go,
// and Escape during it ends that drag alone and puts back where it began: the key goes no further, so that neither the
// tool in hand nor anything else hears it.

export interface Dragged {
  /** The pointer moved to here, in the window's pixels. */
  move(x: number, y: number): void
  /** Escape: back to where the drag began. */
  back(): void
}

/** In this form, and not as `true`: Node 22's own `EventTarget`, which the tests use, takes no listener away by that. */
const CAPTURE = { capture: true }

/**
 * Follows a press on `el` until it is let go. `keys` hears Escape before anyone else (the window, in its capture).
 * Returns what ends it with nothing put back.
 */
export function followDrag(el: EventTarget, keys: EventTarget, { move, back }: Dragged): () => void {
  const moved = (e: Event): void => {
    const { clientX, clientY } = e as Event & { clientX: number; clientY: number }
    move(clientX, clientY)
  }
  const key = (e: Event): void => {
    if ((e as Event & { key?: string }).key !== 'Escape') return
    e.preventDefault()
    e.stopImmediatePropagation()
    end()
    back()
  }
  const end = (): void => {
    el.removeEventListener('pointermove', moved)
    el.removeEventListener('pointerup', end)
    el.removeEventListener('pointercancel', end)
    keys.removeEventListener('keydown', key, CAPTURE)
  }
  el.addEventListener('pointermove', moved)
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  keys.addEventListener('keydown', key, CAPTURE)
  return end
}
