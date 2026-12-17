// The marks of the project on show, as main holds them, and the marking tool the person holds. Main alone changes the
// marks: the window asks, and draws what it is told. The tool is the window's own.

import type { Mark, Ref } from '@molda/sdk'
import type { ViewContext } from '@molda/sdk/ui'
import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { NewMark } from '../../shared/marks'
import { reason } from '../ui/reason'
import { store } from './store'

/** The app's tool in hand: Select (`none`), Pin, or Measure. */
export type Tool = ReturnType<ViewContext['tool']['get']> | 'measure'

/** What a toolkit's view is told of the tool in hand: it knows Select and Pin alone, and Measure is Select to it. */
export const toolkitTool = (tool: Tool): ReturnType<ViewContext['tool']['get']> => (tool === 'measure' ? 'none' : tool)

interface MarksState {
  /** All of them, oldest first. */
  list: Mark[]
  tool: Tool
  /** Why the person's last pin, note or resolve was refused. */
  problem: string | null
  /** The id of a note just pinned with no words yet, whose field takes the keys once it is listed. */
  toWrite: string | null
}

const FIRST: MarksState = { list: [], tool: 'none', problem: null, toWrite: null }

export const marksStore = createStore<MarksState>(() => FIRST)

export const useMarks = <T>(pick: (s: MarksState) => T): T => useZustand(marksStore, pick)

const openId = (): string => {
  const project = store.getState().project
  if (!project) throw new Error('No project is open.')
  return project.id
}

/** A change the person asks for: a refusal is said to them, until the next one is taken. It does not reject. */
async function ofThePerson(ask: () => Promise<unknown>): Promise<void> {
  try {
    await ask()
    if (marksStore.getState().problem !== null) marksStore.setState({ problem: null })
  } catch (e) {
    marksStore.setState({ problem: reason(e) })
  }
}

export const markActions = {
  all: (): Mark[] => marksStore.getState().list,
  of: (item: string): Mark[] => marksStore.getState().list.filter((mark) => mark.item === item),
  /** Told of each change of the marks from now on. Returns what stops it. */
  on(fn: (marks: Mark[]) => void): () => void {
    return marksStore.subscribe((now, was) => {
      if (now.list !== was.list) fn(now.list)
    })
  },
  /** A new pin of the person's. It rejects with why there is none, in words for them. */
  async add(mark: NewMark): Promise<Mark> {
    try {
      return await window.molda.marks.add(openId(), mark)
    } catch (e) {
      throw new Error(reason(e))
    }
  },
  pin: (mark: NewMark): Promise<void> => ofThePerson(() => markActions.add(mark)),
  /** A note on a ref, which main places; its words are then asked for. */
  pinOnRef: (ref: Ref): Promise<void> =>
    ofThePerson(async () => {
      const mark = await window.molda.marks.addOnRef(openId(), ref)
      marksStore.setState({ toWrite: mark.id })
    }),
  /** The field of the note to be written has the keys. */
  writing(): void {
    marksStore.setState({ toWrite: null })
  },
  edit: (id: string, note: string): Promise<void> => ofThePerson(async () => window.molda.marks.edit(openId(), id, note)),
  resolve: (id: string): Promise<void> => ofThePerson(async () => window.molda.marks.resolve(openId(), id)),
  tool: (): Tool => marksStore.getState().tool,
  setTool(tool: Tool): void {
    if (marksStore.getState().tool !== tool) marksStore.setState({ tool })
  },
  /** Told each time the person takes up or puts down a tool. Returns what stops it. */
  onTool(fn: (tool: Tool) => void): () => void {
    return marksStore.subscribe((now, was) => {
      if (now.tool !== was.tool) fn(now.tool)
    })
  },
  /** As the window began: for tests. */
  reset(): void {
    marksStore.setState(FIRST, true)
  }
}

/** What main tells of the marks from now on, and what it holds for each project shown. Returns what stops it. */
export function connectMarks(): () => void {
  /** What is on show, and each thing heard of it, numbered: an answer older than the last of these is let go. */
  let latest = 0
  let shown: string | undefined

  const offMain = window.molda.marks.onChange(({ projectId, marks }) => {
    if (projectId !== shown) return
    latest++
    marksStore.setState({ list: marks })
  })

  const follow = (): void => {
    const id = store.getState().project?.id
    if (id === shown) return
    shown = id
    const ask = ++latest
    // Nothing of the project that is left, the tool put down too.
    marksStore.setState(FIRST)
    if (id === undefined) return
    void window.molda.marks.list(id).then(
      (list) => {
        if (ask === latest) marksStore.setState({ list })
      },
      (e: unknown) => console.error(e)
    )
  }
  const offStore = store.subscribe(follow)
  follow()

  return () => {
    offMain()
    offStore()
  }
}
