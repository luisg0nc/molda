// One build of an item as a person reads it: its number and how it ended, why it was made, what changed, when, and what
// can be done with it. The table of the strip at the foot of the item's page and the Map's build list both draw this,
// the table as cells under its headings. What it says of what a toolkit made is the build's verdict and its note, as
// the toolkit gave them.

import { causeWords } from '../../shared/buildCause'
import { madeWithErrors, outcomeWords } from '../../shared/builds'
import { type BuildSummary, defaultPair } from '../../shared/compare'
import { count } from '../../shared/format'
import { hint } from '../state/keys'

type Changes = Pick<BuildSummary, 'changed' | 'changedShared' | 'changedMore'>

/** `a.py, b.py and 3 more`; empty where none did, null where the record doesn't say. */
function changedFiles({ changed, changedShared = [], changedMore }: Changes): string | null {
  if (!changed) return null
  // The item's own, then the shared files, which are named by their paths from the project's folder.
  const all = [...changed, ...changedShared]
  if (all.length === 0) return ''
  return `${all.join(', ')}${changedMore ? ` and ${count(changedMore)} more` : ''}`
}

/** `Changed a.py, b.py and 3 more`; null where the record doesn't say. */
export function changedWords(build: Changes): string | null {
  const files = changedFiles(build)
  if (files === null) return null
  return files === '' ? 'No file changed' : `Changed ${files}`
}

export type BuildTone = 'ok' | 'errors' | 'failed'

/** How a build came out, as it is drawn. */
export const toneOf = (build: Pick<BuildSummary, 'status' | 'counts'>): BuildTone =>
  build.status === 'failed' ? 'failed' : madeWithErrors(build) === null ? 'ok' : 'errors'

const MARKS: Record<BuildTone | 'running', string> = { ok: '✓', errors: '!', failed: '×', running: '' }

/** How a build came out as a shape as well as a colour. The words beside it say it. */
export function BuildMark({ tone }: { tone: BuildTone | 'running' }) {
  return (
    <span className={`build-mark build-mark-${tone}`} aria-hidden="true">
      {MARKS[tone]}
    </span>
  )
}

/** Who made a build, beside the words that say it: the person, Claude, or anything else. */
function ByMark({ build }: { build: BuildSummary }) {
  const by = build.backTo !== undefined || build.cause?.by === 'person' ? 'person' : build.cause?.by === 'agent' ? 'agent' : 'other'
  return (
    <svg className={`build-by build-by-${by}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {by === 'person' ? <path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 14c1-4 10-4 11 0" /> : by === 'agent' ? <path d="m4 5 3 3-3 3M8.5 11.5H13" /> : <path d="M3 8a5 5 0 1 0 1.8-3.8M4.5 1.5v3h3" />}
    </svg>
  )
}

/** `14:32` for today, `8 Mar, 22:40` before that, with the year when it is another's; empty for a time that is no time. */
export function builtWhen(at: string | undefined, now: number, locale = 'en-GB'): string {
  const then = new Date(at ?? '')
  if (!Number.isFinite(then.getTime())) return ''
  const today = new Date(now)
  const time = then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (then.toDateString() === today.toDateString()) return time
  const year = then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' as const }
  return `${then.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...year })}, ${time}`
}

/** The build a row's Compare sets it beside: the good one before it. Undefined where the two cannot be compared. */
export function comparedWith(builds: readonly BuildSummary[], { number, status, kept }: BuildSummary): number | undefined {
  return status === 'ok' && kept ? defaultPair(builds, { to: number }).from : undefined
}

export interface BuildRowProps {
  item: string
  /** The name of the item's toolkit. */
  toolkit: string
  build: BuildSummary
  /** Where the list picks builds by ticks. */
  pick?: { picked: boolean; onPick: () => void }
  /** "Compare" on this row alone, with an older build. */
  compare?: { with: number; onCompare: (from: number, to: number) => void }
  /** "Go back to #12" was pressed; `anchor` is the button. Without it the row offers none. */
  onGoBack?: (number: number, anchor: HTMLElement | null) => void
  /** As the cells of a row of the strip's table, which says the day over them and whose version a column's heading names. */
  cells?: boolean
  now?: number
}

/** What is inside a build's place in a list. */
export function BuildRow({ item, toolkit, build, pick, compare, onGoBack, cells = false, now = Date.now() }: BuildRowProps) {
  const { number, status, verdict, kept, endedAt } = build
  const why = causeWords(build, toolkit)
  const changed = changedWords(build)
  const when = builtWhen(endedAt, now)
  const back = onGoBack && status === 'ok'
  // Said only where it differs from the newest good build: most rows of an item ran where it did.
  const ranIn =
    build.container === undefined ? null : (
      <span className="item-note" title={`Its engine ran in a container of the image ${build.container}`}>
        in a container
      </span>
    )
  const outcome = (
    <>
      <span data-status={status}>{outcomeWords(build)}</span>
      {`: ${verdict}`}
      {!kept && <span className="item-note"> (not kept)</span>}
    </>
  )
  const head = (
    <>
      <span className="num">#{number}</span> {outcome}
    </>
  )
  // A cell has the keys of its row to name; the Map's list has none.
  const key = (id: 'builds.compare' | 'builds.back'): string | undefined => (cells ? hint(id) : undefined)
  const actions = (
    <>
      {compare && (
        <button
          type="button"
          className="molda-button molda-button-quiet build-compare"
          aria-label={`Compare #${number} with #${compare.with}`}
          title={`Compare #${number} with #${compare.with}${cells ? ` (${hint('builds.compare')})` : ''}`}
          aria-keyshortcuts={key('builds.compare')}
          onClick={() => compare.onCompare(compare.with, number)}
        >
          Compare
        </button>
      )}{' '}
      {back && (
        // Its sources are in the history, so a build whose folder has gone can be gone back to as well.
        <button type="button" className="molda-button molda-button-quiet build-go-back" aria-keyshortcuts={key('builds.back')} onClick={(e) => onGoBack(number, e.currentTarget)}>
          {`Go back to #${number}`}
        </button>
      )}
    </>
  )
  if (cells) {
    const full = builtWhen(endedAt, now)
    return (
      <>
        <td className="build-cell-number num">#{number}</td>
        <td>
          <BuildMark tone={toneOf(build)} />
          <p className="build-row-head">{outcome}</p>
        </td>
        <td>
          {why !== null && (
            <>
              <ByMark build={build} />
              <p className="build-row-why">{why}</p>
            </>
          )}
        </td>
        <td>{changed !== null && <p className="build-row-changed item-note">{changedFiles(build) || changed}</p>}</td>
        <td className="build-cell-when">
          {full !== '' && (
            <time className="item-note num" dateTime={endedAt} title={full}>
              {full.slice(full.lastIndexOf(' ') + 1)}
            </time>
          )}
        </td>
        <td className="item-note num" data-of={build.toolkitVersion === undefined ? undefined : toolkit}>
          {build.toolkitVersion} {ranIn}
        </td>
        <td className="build-cell-actions">
          <div className="build-row-foot">{actions}</div>
        </td>
      </>
    )
  }
  return (
    <>
      {pick ? (
        <label className="build-row-head">
          <input type="checkbox" aria-label={`Build #${number} of ${item}`} checked={pick.picked} onChange={pick.onPick} />
          {head}
        </label>
      ) : (
        <p className="build-row-head">{head}</p>
      )}{' '}
      {why !== null && <p className="build-row-why">{why}</p>} {changed !== null && <p className="build-row-changed item-note">{changed}</p>}{' '}
      <div className="build-row-foot">
        {when !== '' && (
          <time className="item-note num" dateTime={endedAt}>
            {when}
          </time>
        )}{' '}
        {build.toolkitVersion !== undefined && <span className="item-note num">{`${toolkit} ${build.toolkitVersion}`}</span>}{' '}
        {ranIn}{' '}
        {actions}
      </div>
    </>
  )
}
