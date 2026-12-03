// The open project's items as the window shows them, and what it asks of main. Main alone says which items there are
// and how each stands; the store only draws it.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { ItemSpec, ItemState, MakeableKind } from '../../shared/items'
import { reason } from '../ui/reason'

interface ItemsState {
  /** As main last listed them; null until it has. */
  list: ItemState[] | null
  /** The kinds a new item can be made of. */
  kinds: MakeableKind[]
  /** One is being made. */
  making: boolean
  /** Why the last one was not made, or the list not read. */
  problem: string | null
}

const FIRST: ItemsState = { list: null, kinds: [], making: false, problem: null }

export const itemsStore = createStore<ItemsState>(() => FIRST)

export const useItems = <T>(pick: (s: ItemsState) => T): T => useZustand(itemsStore, pick)

/** Each ask is numbered: an answer older than the last ask, or for a project since let go, is dropped. */
let asked = 0

async function refresh(projectId: string): Promise<void> {
  const ask = ++asked
  try {
    const [list, kinds] = await Promise.all([window.molda.items.list(projectId), window.molda.items.kinds(projectId)])
    if (ask === asked) itemsStore.setState({ list, kinds })
  } catch (e) {
    if (ask === asked) itemsStore.setState({ problem: reason(e) })
  }
}

export const itemActions = {
  /** Whether the item was made. The list is read again when main tells of it. */
  async create(projectId: string, spec: ItemSpec): Promise<boolean> {
    itemsStore.setState({ making: true, problem: null })
    try {
      const made = await window.molda.items.create(projectId, spec)
      itemsStore.setState({ making: false })
      return made !== null
    } catch (e) {
      itemsStore.setState({ making: false, problem: reason(e) })
      return false
    }
  },
  /** "Place". It does not reject: why it was not placed is the items' problem. */
  async place(projectId: string, itemId: string): Promise<void> {
    itemsStore.setState({ problem: null })
    try {
      await window.molda.items.place(projectId, itemId)
    } catch (e) {
      itemsStore.setState({ problem: reason(e) })
    }
  },
  /** As the window began: nothing of a project. */
  reset(): void {
    asked++
    itemsStore.setState(FIRST, true)
  }
}

/** The items of this project, from now on and as they are now. Returns what stops it and puts them away. */
export function connectItems(projectId: string): () => void {
  const off = window.molda.items.onChange(() => void refresh(projectId))
  void refresh(projectId)
  return () => {
    off()
    itemActions.reset()
  }
}
