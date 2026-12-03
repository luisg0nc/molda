// An item's builds in the Map, to be opened: the person picks two of them to compare. Main says which there are; which
// two begin picked, and what is refused, are Compare's own rules (`shared/compare.ts`).

import { useState } from 'react'
import type { BuildState } from '../../shared/builds'
import { type BuildSummary, defaultPair, notKept } from '../../shared/compare'
import { BuildRow } from './BuildRow'
import { useBuildSummaries, useGoBackQuestion } from './useBuildRows'

/** The builds picked as the list is opened: the two Compare takes unless it is told, or what there is of them. */
export function pickedFirst(builds: readonly BuildSummary[]): number[] {
  const { from, to } = defaultPair(builds)
  return [from, to].filter((number) => number !== undefined)
}

/** The picks with this one added or taken back. Two are held: a third takes the place of the one picked first. */
export const togglePick = (picked: readonly number[], number: number): number[] =>
  picked.includes(number) ? picked.filter((one) => one !== number) : [...picked, number].slice(-2)

export interface BuildPickerProps {
  item: string
  /** The name of the item's toolkit. */
  toolkit: string
  /** Newest first. */
  builds: readonly BuildSummary[]
  /** In the order they were picked. */
  picked: readonly number[]
  onPick: (number: number) => void
  onCompare: (from: number, to: number) => void
  /** "Go back to #12" was pressed on a good build's row; `anchor` is the button. Without it no row offers it. */
  onGoBack?: (number: number, anchor: HTMLElement | null) => void
}

export function BuildPicker({ item, toolkit, builds, picked, onPick, onCompare, onGoBack }: BuildPickerProps) {
  const gone = picked.find((number) => builds.some((one) => one.number === number && !one.kept))
  const why = gone !== undefined ? notKept(gone) : picked.length === 2 ? null : 'Pick two builds to compare.'
  return (
    <div className="build-picker">
      <ul className="build-list" aria-label={`The builds of ${item}`}>
        {builds.map((build) => (
          <li key={build.number} className="build-row">
            <BuildRow item={item} toolkit={toolkit} build={build} pick={{ picked: picked.includes(build.number), onPick: () => onPick(build.number) }} onGoBack={onGoBack} />
          </li>
        ))}
      </ul>
      <button type="button" className="molda-button" disabled={why !== null} onClick={() => onCompare(Math.min(...picked), Math.max(...picked))}>
        Compare
      </button>
      {why !== null && <span className="item-note"> {why}</span>}
    </div>
  )
}

export interface BuildListProps {
  projectId: string
  /** The name of the item's toolkit. */
  toolkit: string
  /** How the item's builds stand: the list is read again when that changes. */
  state: BuildState
  load: (itemId: string) => Promise<BuildSummary[]>
  onCompare: (itemId: string, from: number, to: number) => void
}

/** "Builds": opens and shuts the list. */
export function BuildList({ projectId, toolkit, state, load, onCompare }: BuildListProps) {
  const { item } = state
  const [open, setOpen] = useState(false)
  /** What the person has picked; null while they have picked nothing, and the list picks for them. */
  const [picked, setPicked] = useState<number[] | null>(null)
  const { builds, problem } = useBuildSummaries(state, load, open)
  const { ask, question } = useGoBackQuestion(projectId, item)

  const shown = picked ?? pickedFirst(builds ?? [])
  return (
    <div className="item-builds">
      <button type="button" className="molda-button molda-button-quiet" aria-expanded={open} aria-label={`Builds of ${item}`} onClick={() => setOpen(!open)}>
        Builds
      </button>
      {open && problem !== null && (
        <p className="item-problem" role="alert">
          {problem}
        </p>
      )}
      {open && builds?.length === 0 && <p className="item-note">No builds yet.</p>}
      {open && builds !== null && builds.length > 0 && (
        <BuildPicker
          item={item}
          toolkit={toolkit}
          builds={builds}
          picked={shown}
          onPick={(one) => setPicked(togglePick(shown, one))}
          onCompare={(from, to) => onCompare(item, from, to)}
          onGoBack={ask}
        />
      )}
      {open && question}
    </div>
  )
}
