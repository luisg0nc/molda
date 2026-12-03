// The brief and the links of the project on show, as main holds them. Main alone changes them: the window asks through
// the bridge, and draws what it is told.

import type { BriefEntry, EntryCheck, EntryScope } from '@molda/sdk'
import type { UiHost } from '@molda/sdk/ui'
import { useEffect, useState } from 'react'
import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { briefEntryOf, type Entry, type KeptApart, NONE_KEPT } from '../../shared/brief'
import { entriesOfItem, type LinkState } from '../../shared/links'
import { reason } from '../ui/reason'
import { shownWords } from './home'
import { store } from './store'

export interface Brief {
  /** Oldest first. */
  entries: Entry[]
  links: LinkState[]
  /** The entries of the file this app keeps and does not show, counted apart by why. */
  kept: KeptApart
  /** Why the brief is not written, if it is not. */
  refusal: string | null
}

const NONE: Brief & { projectId: string | null } = { projectId: null, entries: [], links: [], kept: NONE_KEPT, refusal: null }

export const briefStore = createStore<Brief & { projectId: string | null }>(() => NONE)

/** The brief of this project; nothing for one that is not the one on show. */
export function useBrief(projectId: string): Brief {
  const held = useZustand(briefStore, (s) => s)
  return held.projectId === projectId ? held : NONE
}

const idOf = (scope: EntryScope): string => (scope.on === 'item' ? scope.item : scope.on === 'link' ? scope.link : '')

/** The entries of one scope, and of no other: an item's are not its links' here. */
export const entriesOn = (entries: Entry[], scope: EntryScope): Entry[] =>
  entries.filter((entry) => entry.scope.on === scope.on && idOf(entry.scope) === idOf(scope))

/**
 * The answers a list has given to a request that still waits, by question text, which its card shows chosen. Asked
 * again at each change of the brief, which every answer is.
 */
export function useChosen(sessionId: string | undefined, requestId: string): Record<string, string> {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  useEffect(() => {
    if (sessionId === undefined) return
    let latest = 0
    const read = (): void => {
      const ask = ++latest
      void window.molda.brief.chosen(sessionId, requestId).then(
        (now) => {
          if (ask === latest) setChosen(now)
        },
        (e: unknown) => console.error(e)
      )
    }
    const off = window.molda.brief.onChange(read)
    read()
    return () => {
      latest = -1
      off()
    }
  }, [sessionId, requestId])
  return chosen
}

/** What a toolkit's UI has of the brief (`UiHost.brief`). */
export const briefActions = {
  /** The entries that apply to the item, its own and its links', as a toolkit is handed them. A copy. */
  of(item: string): BriefEntry[] {
    const { entries, links } = briefStore.getState()
    return entriesOfItem(entries, links, item).map(briefEntryOf)
  },
  /** Told each time `of(item)` gives another set from now on. Returns what stops it. */
  on(item: string, fn: (entries: BriefEntry[]) => void): () => void {
    let last = JSON.stringify(briefActions.of(item))
    return briefStore.subscribe(() => {
      const now = briefActions.of(item)
      const text = JSON.stringify(now)
      if (text === last) return
      last = text
      fn(now)
    })
  },
  /**
   * A new entry of the person's on an item of the project on show. `check` is the entry's check as the brief holds one:
   * the toolkit's host makes it of what the toolkit asked. It rejects with why, in words.
   */
  async add({ item, kind, text }: Parameters<UiHost['brief']['add']>[0], check?: EntryCheck): Promise<BriefEntry> {
    const project = store.getState().project
    if (!project) throw new Error('No project is open.')
    try {
      return briefEntryOf(await window.molda.brief.add(project.id, { kind, scope: { on: 'item', item }, text, ...(check ? { check } : {}) }))
    } catch (e) {
      throw new Error(reason(e))
    }
  },
  /** As the window began: for tests. */
  reset(): void {
    briefStore.setState(NONE, true)
  }
}

/** What main tells of the brief and the links from now on, and what it holds for each project shown. Returns what stops it. */
export function connectBrief(): () => void {
  /** What is on show, numbered, so that an answer for a project that has been left is let go. */
  let shown: string | undefined
  let showing = 0
  /** Whether main has told each since the project was shown: that holds what an answer on its way would say, or more. */
  let told = { entries: false, links: false }
  let stateAsked = 0

  const log = (e: unknown): void => console.error(e)

  /** What changes with the entries and is not told with them. */
  const readState = (projectId: string): void => {
    const ask = ++stateAsked
    void window.molda.brief.state(projectId).then((state) => {
      if (ask === stateAsked && projectId === shown) briefStore.setState({ refusal: state.refusal === null ? null : shownWords(state.refusal), kept: state.apart ?? NONE_KEPT })
    }, log)
  }

  const offEntries = window.molda.brief.onChange(({ projectId, entries }) => {
    if (projectId !== shown) return
    told.entries = true
    briefStore.setState({ entries })
    readState(projectId)
  })
  const offLinks = window.molda.links.onChange(({ projectId, links }) => {
    if (projectId !== shown) return
    told.links = true
    briefStore.setState({ links })
  })

  const follow = (): void => {
    const id = store.getState().project?.id
    if (id === shown) return
    shown = id
    const ask = ++showing
    stateAsked++
    told = { entries: false, links: false }
    // Nothing of the project that is left.
    briefStore.setState({ ...NONE, projectId: id ?? null }, true)
    if (id === undefined) return
    void window.molda.brief.list(id).then((entries) => {
      if (ask === showing && !told.entries) briefStore.setState({ entries })
    }, log)
    void window.molda.links.list(id).then((links) => {
      if (ask === showing && !told.links) briefStore.setState({ links })
    }, log)
    readState(id)
  }
  const offStore = store.subscribe(follow)
  follow()

  return () => {
    offEntries()
    offLinks()
    offStore()
    showing++
    stateAsked++
    briefActions.reset()
  }
}
