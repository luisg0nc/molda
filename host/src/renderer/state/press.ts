// Whether the window is dealing an act of the person's at this moment: a press, a key, or a choice made in a field, from
// the first thing that hears its event to the last. The browser's own word for a press, its transient activation, lasts
// for seconds after one, so it can't tell a handler from a timer that fires later. What a handler does after a promise
// that was already settled still runs inside the dispatch, and nothing here can tell it apart.

/** The events of an act. Not `input`, which a field being typed in makes at each letter, nor any of moving, scrolling or focus. */
const ACTS = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'change', 'submit']

/** The window, as far as this listens to it. */
export interface PressTarget {
  addEventListener(type: string, fn: (e: Event) => void, capture?: boolean): void
  removeEventListener(type: string, fn: (e: Event) => void, capture?: boolean): void
}

/** The acts' events that may still be being dealt: more than one where a handler's own doing sends another. */
let heard: Event[] = []

// The event itself says when its dispatch is over, a handler stopping it or not: its phase is then 0. One a script deals
// again is no longer the person's.
const beingDealt = (e: Event): boolean => e.isTrusted && e.eventPhase !== 0

export const inPress = (): boolean => heard.some(beingDealt)

/**
 * Listens from now on. It has to be called before anything else listens on the window in the capture phase, so that
 * whatever hears an act finds it told. Returns what stops it.
 */
export function watchPresses(target: PressTarget): () => void {
  // An event a script made, such as a `click()` inside a handler, is no act of the person's.
  const begin = (e: Event): void => {
    if (e.isTrusted) heard = [...heard.filter(beingDealt), e]
  }
  for (const type of ACTS) target.addEventListener(type, begin, true)
  return () => {
    for (const type of ACTS) target.removeEventListener(type, begin, true)
    heard = []
  }
}
