// For tests: a window as `press.ts` listens to it, which deals an event the way a browser does: what listens in the
// capture phase, then the handler where the event happened. The event's `eventPhase` is 0 before and after, whether or
// not a handler stopped it.

import { type PressTarget, watchPresses } from './press'

type Heard = (e: Event) => void

export interface DealOptions {
  /** Not the person's, as a toolkit's own `click()` is not. */
  untrusted?: boolean
}

export function pressRig() {
  const capture = new Map<string, Heard[]>()
  const of = (type: string): Heard[] => {
    let list = capture.get(type)
    if (!list) capture.set(type, (list = []))
    return list
  }
  const target: PressTarget = {
    addEventListener: (type, fn) => void of(type).push(fn),
    removeEventListener(type, fn) {
      const list = of(type)
      const at = list.indexOf(fn)
      if (at >= 0) list.splice(at, 1)
    }
  }
  const stop = watchPresses(target)
  return {
    stop,
    /** Deals one event, and gives it back as it is once dealt. */
    deal(type: string, handler: () => void = () => {}, { untrusted }: DealOptions = {}): { eventPhase: number; isTrusted: boolean } {
      const event = { type, isTrusted: !untrusted, eventPhase: 1 }
      for (const fn of [...of(type)]) fn(event as unknown as Event)
      event.eventPhase = 2
      try {
        handler()
      } finally {
        event.eventPhase = 0
      }
      return event
    }
  }
}
