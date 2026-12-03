// Compare: an item's view twice, side by side, each of one of two builds, with the item's panels, and under them what
// its kind says changed. Main picks and refuses the builds and asks the kind (`main/compare.ts`); no view is mounted
// until it has answered, so that each is mounted with all it is told.

import { useEffect, useMemo, useState } from 'react'
import type { CompareAnswer } from '../../shared/compare'
import type { ItemState } from '../../shared/items'
import type { Compared } from '../toolkits/views'
import { BackToMap, hasPanels, Mounted, Panels, viewShown } from './ItemPage'
import { Tabs } from './kit/Tabs'
import { reason } from './reason'
import { SceneView } from './SceneView'

type Shown = Extract<CompareAnswer, { ok: true }>

/** One side: the build's number, its view, and the item's panels beside it. */
function Side({ item, viewId, side, answer }: { item: ItemState; viewId: string | undefined; side: 'from' | 'to'; answer: Shown }) {
  const build = side === 'from' ? answer.from : answer.to
  const other = side === 'from' ? answer.to : answer.from
  // The same for as long as the answer is, so that no view is mounted again at each drawing of the window.
  const compared = useMemo<Compared>(() => ({ build, compare: { side, other, data: answer.data } }), [build, side, other, answer])
  const items = useMemo(() => [item], [item])
  return (
    <section className="compare-side" aria-label={`Build #${build}`} data-side={side}>
      <h3 className="compare-side-name num">#{build}</h3>
      <div className="item-page-body">
        {hasPanels(item) && <Panels item={item} compared={compared} />}
        {viewId === undefined ? (
          <p className="item-view item-note">{item.problem ?? 'This item has no views.'}</p>
        ) : viewId === 'scene' ? (
          <div className="item-view item-scene" role="tabpanel" data-view="scene">
            <SceneView label={`compare ${side}`} of={`compare ${side}`} items={items} compared={{ side, build }} />
          </div>
        ) : (
          <Mounted item={item} viewId={viewId} compared={compared} />
        )}
      </div>
    </section>
  )
}

export interface CompareFrameProps {
  item: ItemState
  from: number
  to: number
  /** What main answered; null until it has. */
  answer: CompareAnswer | null
  /** The id of the view asked for; null for the first. */
  view: string | null
  onView: (viewId: string) => void
  onMap: () => void
}

export function CompareFrame({ item, from, to, answer, view: asked, onView, onMap }: CompareFrameProps) {
  const view = viewShown(item, asked)
  return (
    <section className="item-page compare-page" aria-label={`Compare ${item.id}`}>
      <div className="item-page-head">
        <BackToMap onMap={onMap} />
        <h2 className="item-page-title num">
          {item.id}: #{from} and #{to}
        </h2>
        {answer?.ok && view && <Tabs label="Views" className="item-tabs" tabs={item.views} current={view.id} onSelect={onView} />}
      </div>
      {answer === null ? (
        <p className="compare-note item-note" role="status">
          Comparing #{from} with #{to}…
        </p>
      ) : !answer.ok ? (
        <p className="compare-note item-problem selectable" role="alert">
          {answer.problem}
        </p>
      ) : (
        <>
          <div className="compare-sides">
            <Side item={item} viewId={view?.id} side="from" answer={answer} />
            <Side item={item} viewId={view?.id} side="to" answer={answer} />
          </div>
          {answer.lines.length > 0 ? (
            <ul className="compare-lines selectable" aria-label="What changed">
              {answer.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="compare-note item-note">It has nothing to say of what changed.</p>
          )}
        </>
      )}
    </section>
  )
}

export interface ComparePageProps {
  projectId: string
  item: ItemState
  from: number
  to: number
  onMap: () => void
}

export function ComparePage({ projectId, item, from, to, onMap }: ComparePageProps) {
  const [answer, setAnswer] = useState<CompareAnswer | null>(null)
  const [view, setView] = useState<string | null>(null)
  // Asked once for this pair, and again when the item stands another way, as after its toolkit was switched on.
  useEffect(() => {
    let current = true
    setAnswer(null)
    window.molda.builds.compare(projectId, { item: item.id, from, to }).then(
      (told) => current && setAnswer(told),
      (e: unknown) => current && setAnswer({ ok: false, problem: reason(e) })
    )
    return () => {
      current = false
    }
  }, [projectId, item.id, item.state, from, to])
  return <CompareFrame item={item} from={from} to={to} answer={answer} view={view} onView={setView} onMap={onMap} />
}
