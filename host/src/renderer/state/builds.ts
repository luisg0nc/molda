// The builds of the project on show as main tells them, what the window says of them, and "Rebuild". Main alone builds;
// the window asks, and draws what it is told.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { blockedLine, type BuildState, madeWithErrors, waitsAwayWords, waitsWords } from '../../shared/builds'
import { number } from '../../shared/format'
import { reason } from '../ui/reason'
import { actions } from './store'

/** By item id: those whose kind builds. */
export type Builds = Readonly<Record<string, BuildState>>

/** `of` is the project whose builds main has answered: until it has, an item not here may be any way. */
export const buildsStore = createStore<{ items: Builds; of?: string }>(() => ({ items: {} }))

export const useBuilds = <T>(pick: (items: Builds) => T): T => useZustand(buildsStore, (s) => pick(s.items))

/** A build is under way, or about to be again: a cancelled one is followed by another of its number. */
const underWay = ({ status }: BuildState): boolean => status === 'building' || status === 'cancelled'

const started = (state: BuildState): number => Date.parse(state.startedAt ?? '') || 0
const ended = (state: BuildState): number => started(state) + (state.seconds ?? 0) * 1000

const latestBy = (states: BuildState[], when: (state: BuildState) => number): BuildState | undefined =>
  states.reduce<BuildState | undefined>((latest, one) => (latest && when(latest) >= when(one) ? latest : one), undefined)

export interface StatusBuildWords {
  item: string
  words: string
  /** It failed, or was made with errors, and is drawn as such. */
  failed: boolean
}

/** A long build that runs, which the status line shows on its own, with its progress and Cancel (`StatusLongBuilds`). */
export const runsLong = (state: BuildState): boolean => state.status === 'building' && state.long === true

/**
 * The build under way, a long one apart, which is said on its own; with none, an item that waits for others, then one that
 * waits for a turn a build that goes on in a closed project holds; with none, the one that ended last of the items whose
 * last build failed or was made with errors; and with none, an item that is blocked.
 */
export function statusBuild(states: BuildState[]): StatusBuildWords | null {
  const running = latestBy(states.filter((one) => underWay(one) && !one.waitsFor && !runsLong(one)), started)
  if (running) return { item: running.item, words: `Building ${running.item} #${running.number}`, failed: false }
  const waiting = states.find((one) => one.waitsFor)
  if (waiting) return { item: waiting.item, words: `${waiting.item} ${waitsWords(waiting.waitsFor!)}`, failed: false }
  const behind = states.find((one) => one.waitsAway)
  if (behind) return { item: behind.item, words: `${behind.item} ${waitsAwayWords(behind.waitsAway!)}`, failed: false }
  const wrong = latestBy(states.filter((one) => one.status === 'failed' || madeWithErrors(one) !== null), ended)
  if (wrong) return { item: wrong.item, words: `${wrong.item} #${wrong.number} ${madeWithErrors(wrong) ?? 'failed'}`, failed: true }
  const stuck = states.find((one) => one.blocked !== undefined)
  return stuck ? { item: stuck.item, words: blockedLine({ item: stuck.item, words: stuck.blocked! }), failed: false } : null
}

/** Seconds to a tenth, whole from ten. */
const took = (seconds: number): string => number(seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds))

export function lastBuildWords(state: BuildState): string {
  if (state.blocked !== undefined) return state.blocked
  if (state.waitsFor) return waitsWords(state.waitsFor)
  if (state.waitsAway) return waitsAwayWords(state.waitsAway)
  if (underWay(state)) return `#${state.number} building`
  if (state.status === 'failed') return `#${state.number} failed: ${state.verdict}`
  const errors = madeWithErrors(state)
  if (errors !== null) return `#${state.number} ${errors}`
  if (state.status !== 'ok') return 'Not built yet'
  return state.empty ? `#${state.number} ok, nothing built yet` : `#${state.number} ok, ${took(state.seconds ?? 0)} s`
}

/** What a scene says of an item it draws from an older build than the one that failed. */
export function staleWords(state: BuildState | undefined): string | undefined {
  return state?.status === 'failed' && state.stale ? `stale (#${state.number} failed)` : undefined
}

export const buildActions = {
  /** "Rebuild". It does not reject. */
  async rebuild(projectId: string, itemId: string): Promise<void> {
    try {
      await window.molda.builds.request(projectId, itemId)
    } catch (e) {
      actions.notice(reason(e))
    }
  },
  /** "Cancel" of a long build. It does not reject: why it was refused is said. */
  async cancel(projectId: string, itemId: string): Promise<void> {
    try {
      await window.molda.builds.cancel(projectId, itemId)
    } catch (e) {
      actions.notice(reason(e))
    }
  },
  /** As the window began: nothing of a project. */
  reset(): void {
    buildsStore.setState({ items: {} }, true)
  }
}

/** The builds of this project, from now on and as they are now. Returns what stops it and puts them away. */
export function connectBuilds(projectId: string): () => void {
  /** Each ask is numbered: an answer older than the last ask, or for a project since let go, is dropped. */
  let asked = 0
  let gone = false
  const read = (): void => {
    const ask = ++asked
    void window.molda.builds.state(projectId).then(
      (states) => {
        // Main answers in order with what it tells, so an answer holds every change heard before it.
        if (!gone && ask === asked) buildsStore.setState({ items: Object.fromEntries(states.map((one) => [one.item, one])), of: projectId })
      },
      (e: unknown) => console.error(e)
    )
  }
  const offs = [
    window.molda.builds.onChange(({ projectId: of, state }) => {
      if (of === projectId) buildsStore.setState(({ items }) => ({ items: { ...items, [state.item]: state } }))
    }),
    // An item made or deleted, or a toolkit switched: which items are built may be another.
    window.molda.items.onChange(read)
  ]
  read()
  return () => {
    gone = true
    for (const off of offs) off()
    buildActions.reset()
  }
}
