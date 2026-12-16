// What a 3D view draws, as the window holds it (`shared/display.ts`): main keeps it in config.json, as it keeps an item's
// columns (`columns.ts`). Whether the Display card is up is the window's alone, for the run, the same in every view.
import { useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'
import { AS_THE_APP_DRAWS, type Display, nextGroundOf } from '../../shared/display'

export const displayStore = createStore<Display>(() => AS_THE_APP_DRAWS)

/** How many times the person has chosen: what main answers to a question asked before one is old. */
let choices = 0

export const displayActions = {
  /** Draws it at once and has main keep it. */
  set(change: Partial<Display>): void {
    choices += 1
    displayStore.setState(change)
    const { ground, style, others } = displayStore.getState()
    void window.molda.layout.setDisplay({ ground, style, others }).catch((e: unknown) => console.error(e))
  },
  nextGround(): void {
    displayActions.set({ ground: nextGroundOf(displayStore.getState().ground) })
  },
  /** As the window began: for tests. */
  reset(): void {
    displayStore.setState(AS_THE_APP_DRAWS)
  }
}

/** Reads what main keeps. */
export function connectDisplay(): void {
  const before = choices
  window.molda.layout.display().then(
    (display) => {
      if (choices === before) displayStore.setState(display)
    },
    (e: unknown) => console.error(e)
  )
}

let up = false
const listeners = new Set<() => void>()

function put(next: boolean): void {
  if (next === up) return
  up = next
  for (const listener of listeners) listener()
}

export const displayCard = {
  open: (): boolean => up,
  toggle: (): void => put(!up),
  close: (): void => put(false),
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  /** As a start of MOLDA has it, with nobody listening: for tests. */
  reset(): void {
    up = false
    listeners.clear()
  }
}

/** Read the same where there is no window, as in a test's drawing (zustand's own hook reads the initial state there). */
export function useDisplay(): Display {
  const now = (): Display => displayStore.getState()
  return useSyncExternalStore(displayStore.subscribe, now, now)
}

export const useDisplayCard = (): boolean => useSyncExternalStore(displayCard.subscribe, displayCard.open, displayCard.open)
