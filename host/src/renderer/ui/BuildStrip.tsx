// The history of an item's builds at the foot of its page: folded, one line with a sentence about the newest and a bar
// for each of the last twenty at its right; opened by a press, a table of every build under it, grouped by day, the
// newest at the top. Whether it is open is this computer's, for every item of the kind (`shared/columns.ts`). The rules
// are `buildHistory.ts`'s.

import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { type BuildState, progressWords } from '../../shared/builds'
import { stripKey } from '../../shared/columns'
import type { BuildSummary } from '../../shared/compare'
import type { ItemState } from '../../shared/items'
import { pressed } from '../../shared/keys'
import { buildActions, useBuilds } from '../state/builds'
import { columnActions, useColumns } from '../state/columns'
import { navActions } from '../state/nav'
import { byDay, type Day, dayWords, historyKey, newestSaid, pendingBuild, trailOf } from './buildHistory'
import { BuildMark, BuildRow, builtWhen, comparedWith, toneOf } from './BuildRow'
import { Chevron } from './Chevron'
import { useBuildSummaries, useGoBackQuestion } from './useBuildRows'

export interface BuildTableProps {
  item: string
  /** The name of the item's toolkit. */
  toolkit: string
  /** Newest first. */
  builds: readonly BuildSummary[]
  /** The number of the build that runs and has no record yet. */
  pending: number | null
  state: BuildState
  onCompare: (from: number, to: number) => void
  onGoBack: (number: number, anchor: HTMLElement | null) => void
  /** "Cancel" of a long build that runs. */
  onCancel: () => void
  now: number
}

/** The build that runs, which has no record to draw a `BuildRow` of. */
function RunningCells({ item, number, state, onCancel, now }: Pick<BuildTableProps, 'item' | 'state' | 'onCancel' | 'now'> & { number: number }) {
  const since = builtWhen(state.startedAt, now)
  return (
    <>
      <td className="build-cell-number num">#{number}</td>
      <td>
        <BuildMark tone="running" />
        <p className="build-row-head">
          <span data-status="building">building</span>
          {state.progress && `: ${progressWords(state.progress)}`}
        </p>
      </td>
      <td />
      <td />
      <td className="build-cell-when">{since !== '' && <span className="item-note num">{`since ${since}`}</span>}</td>
      <td />
      <td className="build-cell-actions">
        {state.long && (
          <button type="button" className="molda-button molda-button-quiet" aria-label={`Cancel the build of ${item}`} onClick={onCancel}>
            Cancel
          </button>
        )}
      </td>
    </>
  )
}

/** Every build under its day. One row is the keys' stop at a time: the one they last were on, else the newest. */
export function BuildTable({ item, toolkit, builds, pending, state, onCompare, onGoBack, onCancel, now }: BuildTableProps) {
  const body = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<number | null>(null)
  const numbers = [...(pending === null ? [] : [pending]), ...builds.map((one) => one.number)]
  const stop = held !== null && numbers.includes(held) ? held : numbers[0]
  const days: Day[] = byDay(builds, now)
  const runningDay = pending === null ? null : state.startedAt ? dayWords(state.startedAt, now) : 'Today'
  if (runningDay !== null && days[0]?.day !== runningDay) days.unshift({ day: runningDay, builds: [] })
  // The newest is brought into sight as the table opens and as a build lands, and it is left alone between.
  const newest = numbers[0]
  useLayoutEffect(() => {
    body.current!.scrollTop = 0
  }, [newest])

  const keyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const row = (e.target as Element).closest<HTMLElement>('tr[data-number]')
    if (!row || e.defaultPrevented) return
    const at = Number(row.dataset.number)
    const asked = historyKey(e, numbers, at)
    if (asked === null) return
    e.preventDefault()
    if (typeof asked === 'object') {
      body.current!.querySelector<HTMLElement>(`tr[data-number="${asked.to}"]`)?.focus()
      return
    }
    const build = builds.find((one) => one.number === at)
    if (!build) return
    if (asked === 'compare') {
      const older = comparedWith(builds, build)
      if (older !== undefined) onCompare(older, at)
    } else if (build.status === 'ok') onGoBack(at, row.querySelector<HTMLElement>('.build-go-back'))
  }

  const rowProps = (number: number) => ({ className: 'build-row', 'data-number': number, tabIndex: number === stop ? 0 : -1, onFocus: () => setHeld(number) })
  return (
    <div ref={body} className="build-strip-body" onKeyDown={keyDown}>
      <table className="build-table" aria-label={`The history of ${item}, newest first`}>
        <thead>
          <tr>
            {['Build', 'Outcome', 'Why it was made', 'What changed', 'When', toolkit].map((heading) => (
              <th key={heading} scope="col">
                {heading}
              </th>
            ))}
            <th scope="col" aria-label="What can be done" />
          </tr>
        </thead>
        {days.map(({ day, builds: ofDay }, index) => (
          <tbody key={`${day}-${ofDay[0]?.number ?? 'running'}`}>
            <tr className="build-day">
              <th scope="rowgroup" colSpan={7}>
                {day}
              </th>
            </tr>
            {index === 0 && pending !== null && (
              <tr {...rowProps(pending)} data-tone="running">
                <RunningCells item={item} number={pending} state={state} onCancel={onCancel} now={now} />
              </tr>
            )}
            {ofDay.map((build) => {
              const older = comparedWith(builds, build)
              return (
                <tr key={build.number} {...rowProps(build.number)} data-tone={toneOf(build)}>
                  <BuildRow cells item={item} toolkit={toolkit} build={build} compare={older === undefined ? undefined : { with: older, onCompare }} onGoBack={onGoBack} now={now} />
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

export interface BuildStripViewProps {
  item: string
  /** The name of the item's toolkit. */
  toolkit: string
  /** Newest first; null until main has answered. */
  builds: readonly BuildSummary[] | null
  state: BuildState
  open: boolean
  /** Why the builds could not be read. */
  problem: string | null
  onToggle: () => void
  onCompare: (from: number, to: number) => void
  onGoBack: (number: number, anchor: HTMLElement | null) => void
  onCancel: () => void
  now?: number
}

export function BuildStripView({ item, toolkit, builds, state, open, problem, onToggle, onCompare, onGoBack, onCancel, now = Date.now() }: BuildStripViewProps) {
  const pending = pendingBuild(builds, state)
  const said = newestSaid(builds, state, toolkit, now)
  const id = `build-strip-newest-${item}`
  // Escape folds it from anywhere in it, and leaves the focus on the line that opens it again.
  const keyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (!open || e.defaultPrevented || !pressed(e, 'builds.fold')) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLElement>('.build-strip-bar')?.focus()
    onToggle()
  }
  return (
    <section className="build-strip" aria-label={`Build history of ${item}`} onKeyDown={keyDown}>
      <button type="button" className="build-strip-bar" aria-expanded={open} aria-label={`Build history of ${item}`} aria-describedby={id} onClick={onToggle}>
        <Chevron />
        <span className="build-strip-name">Build history</span>
        <span className="build-strip-newest" id={id}>
          {said?.tone && <BuildMark tone={said.tone} />}
          {said !== null && said.head !== '' && (
            <span className="build-strip-head num" data-tone={said.tone}>
              {said.head}
            </span>
          )}{' '}
          {said !== null && (
            <span className="build-strip-said" title={said.rest}>
              {said.rest}
            </span>
          )}
        </span>
        <span className="build-trail" aria-hidden="true">
          {trailOf(builds, pending).map((bar) => (
            <i key={bar.number} className={`build-trail-bar build-trail-${bar.tone}`} title={bar.words} />
          ))}
        </span>
      </button>
      {problem !== null && (
        <p className="item-problem build-strip-problem" role="alert">
          {problem}
        </p>
      )}
      {open && <BuildTable item={item} toolkit={toolkit} builds={builds ?? []} pending={pending} state={state} onCompare={onCompare} onGoBack={onGoBack} onCancel={onCancel} now={now} />}
    </section>
  )
}

function Connected({ projectId, item, state }: { projectId: string; item: ItemState; state: BuildState }) {
  const key = stripKey(item)
  const open = useColumns((columns) => columns.openStrips.includes(key))
  // Read while folded too: the line and its trail say how the newest builds came out.
  const { builds, problem } = useBuildSummaries(state, (itemId) => window.molda.builds.list(projectId, itemId), true)
  const { ask, question } = useGoBackQuestion(projectId, item.id)
  return (
    <>
      <BuildStripView
        item={item.id}
        toolkit={item.owner?.name ?? item.toolkit}
        builds={builds}
        state={state}
        open={open}
        problem={problem}
        onToggle={() => columnActions.openStrip(key, !open)}
        onCompare={(from, to) => navActions.compare(item.id, from, to)}
        onGoBack={ask}
        onCancel={() => void buildActions.cancel(projectId, item.id)}
      />
      {question}
    </>
  )
}

/** The strip of an item's page. An item of a kind that does not build has none. */
export function BuildStrip({ projectId, item }: { projectId: string; item: ItemState }) {
  const state = useBuilds((all) => all[item.id])
  return state ? <Connected key={item.id} projectId={projectId} item={item} state={state} /> : null
}
