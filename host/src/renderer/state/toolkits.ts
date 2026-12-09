// The Toolkits room's own part of the window's state, and what it asks of main. Main alone says which toolkits there
// are and how each stands; the store only draws it.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { type ActionLine, type AddHow, type AddResult, type AddSource, MOST_ACTION_LINES, type ToolkitDownload, type ToolkitQuestion, type ToolkitState } from '../../shared/toolkits'
import { reason } from '../ui/reason'
import { shownWords } from './home'

interface ToolkitsState {
  /** As main last listed them; null until it has. */
  list: ToolkitState[] | null
  /** The question to put to the person before a toolkit is added. */
  asked: ToolkitQuestion | null
  /** One is being added: from the choice of what to add until it is loaded. */
  adding: boolean
  /** How far the download of the one being added is; null while nothing is downloaded. */
  downloading: Downloading | null
  /** Why the last one was not added, or not removed. */
  problem: string | null
}

export type Downloading = Exclude<ToolkitDownload, { over: true }>

const FIRST: ToolkitsState = { list: null, asked: null, adding: false, downloading: null, problem: null }

export const toolkitsStore = createStore<ToolkitsState>(() => FIRST)

export const useToolkits = <T>(pick: (s: ToolkitsState) => T): T => useZustand(toolkitsStore, pick)

const say = (e: unknown): void => toolkitsStore.setState({ problem: reason(e) })

/** Each ask for the list is numbered: an answer older than the last ask is let go. */
let listed = 0
/** The asks not answered yet. */
let reading = 0
/** A line was said while one was: the answer may have been made before it, so the list is read once more. */
let missed = false

/** Adds a line to the action it is of; false when the list as held cannot take it. */
function add({ id, actionId, line, n }: ActionLine): boolean {
  const { list } = toolkitsStore.getState()
  const action = list?.find((one) => one.id === id)?.action
  if (!action?.running || action.id !== actionId || n > action.said + 1) return false
  if (n <= action.said) return true
  const next = { ...action, said: n, lines: [...action.lines, line].slice(-MOST_ACTION_LINES) }
  toolkitsStore.setState({ list: list!.map((one) => (one.id === id ? { ...one, action: next } : one)) })
  return true
}

function heard(line: ActionLine): void {
  const taken = add(line)
  if (reading > 0) missed = true
  else if (!taken) void toolkitActions.refresh()
}

/** Each adding is numbered: one the person has cancelled may end after the next has begun, and says nothing then. */
let addings = 0
/** The newest download the person has cancelled: what main told of it before it heard so is let go. */
let cancelled = 0

/** An adding, from its start to what came of it. Undefined when the call itself failed. */
async function adding(add: () => Promise<AddResult | null>): Promise<AddResult | null | undefined> {
  const mine = ++addings
  const current = (): boolean => mine === addings
  toolkitsStore.setState({ adding: true, problem: null })
  try {
    const result = await add()
    if (result && !result.ok && current()) toolkitsStore.setState({ problem: shownWords(result.problem) })
    return result
  } catch (e) {
    if (current()) say(e)
    return undefined
  } finally {
    if (current()) toolkitsStore.setState({ adding: false, asked: null, downloading: null })
  }
}

function downloadSaid(now: ToolkitDownload): void {
  if ('over' in now) {
    if (toolkitsStore.getState().downloading?.download === now.download) toolkitsStore.setState({ downloading: null })
  } else if (now.download > cancelled) toolkitsStore.setState({ downloading: now })
}

export const toolkitActions = {
  async refresh(): Promise<void> {
    const ask = ++listed
    reading++
    await window.molda.toolkits.list().then(
      (list) => {
        if (ask === listed) toolkitsStore.setState({ list })
      },
      (e: unknown) => say(e)
    )
    if (--reading === 0 && missed) {
      missed = false
      await toolkitActions.refresh()
    }
  },
  /** The button of a check's action, and its Cancel. How it goes is told in the list. */
  action(id: string, actionId: string): Promise<void> {
    toolkitsStore.setState({ problem: null })
    return window.molda.toolkits.action(id, actionId).catch(say)
  },
  cancelAction: (id: string): Promise<void> => window.molda.toolkits.cancelAction(id).catch(say),
  /** Where a toolkit's engines run. A change while it builds is answered with the items that build, for the room to ask about. */
  async engineIn(id: string, where: 'native' | 'container', opts?: { stopBuilds?: boolean }): Promise<{ ok: true } | { ok: false; problem: string; building?: string[] }> {
    toolkitsStore.setState({ problem: null })
    const answer = await window.molda.toolkits.setEngineIn(id, where, opts).catch((e: unknown) => ({ ok: false as const, problem: e instanceof Error ? e.message : String(e) }))
    await toolkitActions.refresh()
    return answer
  },
  check: (id: string): Promise<void> => window.molda.toolkits.check(id).catch(say),
  add: (how: AddHow) => adding(() => window.molda.toolkits.add(how)),
  /** Under test, where no dialog is shown. */
  addFrom: (source: AddSource) => adding(() => window.molda.toolkits.addFrom(source)),
  /** Cancels the download under way. The room is free for the next at once: main takes away what it had saved. */
  cancelDownload(): void {
    const { downloading } = toolkitsStore.getState()
    if (!downloading) return
    cancelled = downloading.download
    addings++
    toolkitsStore.setState({ adding: false, asked: null, downloading: null, problem: null })
    window.molda.toolkits.cancelDownload(downloading.download).catch(say)
  },
  answer(yes: boolean): void {
    const { asked } = toolkitsStore.getState()
    if (!asked) return
    toolkitsStore.setState({ asked: null })
    window.molda.toolkits.answer(asked.ask, yes)
  },
  async remove(id: string): Promise<void> {
    toolkitsStore.setState({ problem: null })
    await window.molda.toolkits.remove(id).catch(say)
  },
  async removeOther(id: string, dir: string): Promise<void> {
    toolkitsStore.setState({ problem: null })
    await window.molda.toolkits.removeOther(id, dir).catch(say)
  },
  /** As the window began: for tests. */
  reset(): void {
    cancelled = 0
    toolkitsStore.setState(FIRST, true)
  }
}

/** What main tells of the toolkits, from now on, and what it holds now. Returns what stops it. */
export function connectToolkits(): () => void {
  const offs = [
    window.molda.toolkits.onChange(() => void toolkitActions.refresh()),
    window.molda.toolkits.onAsk((asked) => toolkitsStore.setState({ asked })),
    window.molda.toolkits.onActionLine(heard),
    window.molda.toolkits.onDownload(downloadSaid)
  ]
  void toolkitActions.refresh()
  return () => offs.forEach((off) => off())
}
