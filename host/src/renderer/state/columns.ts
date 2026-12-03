// What the person chose of an item's columns, as the window holds it (`shared/columns.ts`).
// Main keeps it in config.json, as it keeps the chat's width (`chatWidth.ts`).
import { useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'
import { type AppliesChoice, AS_THE_APP, type Columns } from '../../shared/columns'

export const columnsStore = createStore<Columns>(() => AS_THE_APP)

/** How many times the person has chosen: what main answers to a question asked before one is old. */
let choices = 0

function chosen(next: Partial<Columns>): void {
  choices += 1
  columnsStore.setState(next)
}

const kept = (write: Promise<void>): void => void write.catch((e: unknown) => console.error(e))

export const columnActions = {
  /** Draws it, as a drag does at each frame. */
  showPanelsWidth(panelsWidth: number): void {
    chosen({ panelsWidth })
  },
  /** Draws it and has main keep it; null goes back to the default. */
  keepPanelsWidth(panelsWidth: number | null): void {
    chosen({ panelsWidth })
    kept(window.molda.layout.setPanelsWidth(panelsWidth))
  },
  fold(key: string, folded: boolean): void {
    const rest = columnsStore.getState().foldedPanels.filter((one) => one !== key)
    chosen({ foldedPanels: folded ? [...rest, key] : rest })
    kept(window.molda.layout.setPanelFolded(key, folded))
  },
  setApplies(applies: AppliesChoice | null): void {
    chosen({ applies })
    kept(window.molda.layout.setApplies(applies))
  },
  openStrip(key: string, open: boolean): void {
    const rest = columnsStore.getState().openStrips.filter((one) => one !== key)
    chosen({ openStrips: open ? [...rest, key] : rest })
    kept(window.molda.layout.setStripOpen(key, open))
  },
  /** As the window began: for tests. */
  reset(): void {
    columnsStore.setState(AS_THE_APP)
  }
}

/** Reads what main keeps. */
export function connectColumns(): void {
  const before = choices
  window.molda.layout.columns().then(
    (columns) => {
      if (choices === before) columnsStore.setState(columns)
    },
    (e: unknown) => console.error(e)
  )
}

/** One part of it, read the same where there is no window, as in a test's drawing (zustand's own hook reads the initial state there). */
export const useColumns = <T>(read: (columns: Columns) => T): T => {
  const now = (): T => read(columnsStore.getState())
  return useSyncExternalStore(columnsStore.subscribe, now, now)
}
