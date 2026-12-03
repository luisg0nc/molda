// What the Map's build list and the strip at an item page's foot both need to draw an item's build rows: the builds as
// main lists them, read again when they stand another way, and Go back's question.

import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BuildState } from '../../shared/builds'
import type { BuildSummary } from '../../shared/compare'
import { GoBack } from './GoBack'
import { reason } from './reason'

/** The item's builds, newest first, while they are `wanted`: null until main has answered. */
export function useBuildSummaries(state: BuildState, load: (itemId: string) => Promise<BuildSummary[]>, wanted: boolean): { builds: BuildSummary[] | null; problem: string | null } {
  const { item, status, number, good } = state
  const [builds, setBuilds] = useState<BuildSummary[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (!wanted) return
    // An answer to an older ask is dropped.
    let current = true
    load(item).then(
      (list) => {
        if (!current) return
        setBuilds(list)
        setProblem(null)
      },
      (e: unknown) => current && setProblem(reason(e))
    )
    return () => {
      current = false
    }
  }, [wanted, item, status, number, good])

  return { builds, problem }
}

/** `ask` is a row's "Go back to #12"; `question` is what is to be drawn for it. */
export function useGoBackQuestion(projectId: string, item: string): { ask: (to: number, anchor: HTMLElement | null) => void; question: ReactNode } {
  const [back, setBack] = useState<{ to: number; anchor: HTMLElement | null } | null>(null)
  return {
    ask: (to, anchor) => setBack({ to, anchor }),
    // In the document's body: the Map's board is zoomed and clips what is on it, and so does the strip's row.
    question: back !== null && createPortal(<GoBack key={back.to} projectId={projectId} item={item} number={back.to} anchor={back.anchor} onClose={() => setBack(null)} />, document.body)
  }
}
