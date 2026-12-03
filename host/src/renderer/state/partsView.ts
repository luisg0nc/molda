// How the person has the list of parts: the opacity of each part and which rows are folded. Kept for the run, in this
// window, for each project, and in no file. It changes what is drawn and nothing of the project. What is hidden is not
// here: that is the scene controls' (`scene/controls.ts`). Nor is whether the panel is folded, which is kept as every
// panel's is (`columns.ts`).

import type { Ref } from '@molda/sdk'

/** The least a part's slider goes to: one seen through whole is what hiding it is for. */
export const LEAST_OPACITY = 0.1

export interface PartsView {
  /** Of each part drawn to be seen through, by its ref. */
  opacity: Readonly<Record<Ref, number>>
  /** The rows that are folded, by ref. */
  folded: ReadonlySet<string>
}

const FRESH: PartsView = { opacity: {}, folded: new Set() }
/** By project. Nothing in one is changed, so that one read is the same until it is another. */
const kept = new Map<string, PartsView>()
const listeners = new Set<() => void>()

function hold(projectId: string, change: Partial<PartsView>): void {
  kept.set(projectId, { ...partsView.of(projectId), ...change })
  for (const listener of [...listeners]) listener()
}

export const partsView = {
  of(projectId: string): PartsView {
    return kept.get(projectId) ?? FRESH
  },
  setOpacity(projectId: string, ref: Ref, value: number): void {
    const next = Math.min(1, Math.max(LEAST_OPACITY, value))
    const { opacity } = partsView.of(projectId)
    if ((opacity[ref] ?? 1) === next) return
    const { [ref]: _, ...others } = opacity
    hold(projectId, { opacity: next === 1 ? others : { ...others, [ref]: next } })
  },
  setFolded(projectId: string, ref: string, folded: boolean): void {
    const was = partsView.of(projectId).folded
    if (was.has(ref) === folded) return
    const next = new Set(was)
    if (folded) next.add(ref)
    else next.delete(ref)
    hold(projectId, { folded: next })
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
  }
}
