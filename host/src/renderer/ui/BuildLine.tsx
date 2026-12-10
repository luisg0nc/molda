// The builds in the window: what the status line says of them, an item's last build in the Map, and what is said there
// and at the head of its page when an older toolkit made its newest good build, or when the item waits to be asked and
// what it reads has been built since.

import { type BuildState, behindWords, builtWithWords, progressWords } from '../../shared/builds'
import { lastBuildWords, runsLong, statusBuild } from '../state/builds'

/** Each long build that runs, as a long job is shown: what is built, which a click opens, its progress, and Cancel. */
export function StatusLongBuilds({ states, onOpen, onCancel }: { states: BuildState[]; onOpen: (itemId: string) => void; onCancel: (itemId: string) => void }) {
  return (
    <span className="status-jobs">
      {states.filter(runsLong).map(({ item, number, progress }) => (
        <span key={item} className="status-job">
          {/* Announced as it comes; its progress is not, which changes often. */}
          <span className="status-job-name" role="status">
            <button type="button" className="status-build-open" onClick={() => onOpen(item)}>
              Building {item} #{number}
            </button>
          </span>
          {progress && (
            <span className="status-job-line" title={progressWords(progress)}>
              {progressWords(progress)}
            </span>
          )}
          <button type="button" className="status-job-cancel" aria-label={`Cancel the build of ${item}`} onClick={() => onCancel(item)}>
            Cancel
          </button>
        </span>
      ))}
    </span>
  )
}

/** The build under way, or the last that failed or was made with errors; a click opens its item. */
export function StatusBuild({ states, onOpen }: { states: BuildState[]; onOpen: (itemId: string) => void }) {
  const said = statusBuild(states)
  return (
    // There before anything is said, so that what is said later is announced.
    <span className="status-build" role="status">
      {said && (
        <button type="button" className="status-build-open" data-failed={said.failed} onClick={() => onOpen(said.item)}>
          {said.words}
        </button>
      )}
    </span>
  )
}

const rebuildButton = (item: string, onRebuild: () => void) => (
  <button type="button" className="molda-button molda-button-quiet" aria-label={`Rebuild ${item}`} onClick={onRebuild}>
    Rebuild
  </button>
)

/** What is said of an item whose newest good build is out of date, though its sources are not: none for most. */
const outOfDate = (toolkit: string, { builtWith, behind }: BuildState): string[] => [
  ...(builtWith === undefined ? [] : [builtWithWords(toolkit, builtWith)]),
  ...(behind === undefined ? [] : [behindWords(behind)])
]

/** An item's last build on its card, and where its newest good one is out of date, the words that say so. */
export function ItemBuild({ toolkit, state, onRebuild }: { toolkit: string; state: BuildState; onRebuild: () => void }) {
  return (
    <>
      <p className="item-build">
        <span className="item-build-label">Last build</span> <span data-status={state.status}>{lastBuildWords(state)}</span>{' '}
        {rebuildButton(state.item, onRebuild)}
      </p>
      {outOfDate(toolkit, state).map((words) => (
        <p key={words} className="item-built-with">
          {words}
        </p>
      ))}
    </>
  )
}

/** The same words at the head of the item's page, with one Rebuild beside them; nothing of any other item. */
export function BuiltWithHead({ toolkit, state, onRebuild }: { toolkit: string; state: BuildState | undefined; onRebuild: () => void }) {
  const said = state ? outOfDate(toolkit, state) : []
  if (!state || said.length === 0) return null
  return (
    <p className="item-built-with item-page-built-with">
      {said.map((words) => (
        <span key={words}>{words}</span>
      ))}{' '}
      {rebuildButton(state.item, onRebuild)}
    </p>
  )
}
