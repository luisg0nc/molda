// The Assembly's Explode: a switch in the bar of its view, and while it is on a card with the amount. It moves items,
// not parts: each item that stands by itself goes out from the middle of those and what stands on it goes with it
// (`state/assemblyExplode.ts`). An item's own parts are its toolkit's, which has a tool of its own for them.

import { useSyncExternalStore } from 'react'
import { assemblyExplode } from '../state/assemblyExplode'
import { ViewIcon, ViewTip } from './ViewBar'

const DOES = 'Moves each item that stands by itself out from the middle, and what stands on it with it'
// Four arrows out from a point.
const ICON = 'M8 6.5V1.75M6.25 3.25 8 1.5l1.75 1.75M8 9.5v4.75M6.25 12.75 8 14.5l1.75-1.75M6.5 8H1.75M3.25 6.25 1.5 8l1.75 1.75M9.5 8h4.75M12.75 6.25 14.5 8l-1.75 1.75'

function useExplode(projectId: string) {
  const read = () => assemblyExplode.of(projectId)
  return useSyncExternalStore(assemblyExplode.subscribe, read, read)
}

/** The bar's switch. */
export function ExplodeButton({ projectId }: { projectId: string }) {
  const { on } = useExplode(projectId)
  return (
    <button
      type="button"
      className="view-tool"
      data-tool="explode"
      aria-label="Explode"
      aria-description={DOES}
      aria-pressed={on}
      onClick={() => assemblyExplode.set(projectId, { on: !on })}
    >
      <ViewIcon d={ICON} />
      <ViewTip name="Explode" does={DOES} />
    </button>
  )
}

/** The amount, while the switch is on. */
export function ExplodeCard({ projectId }: { projectId: string }) {
  const { on, amount } = useExplode(projectId)
  if (!on) return null
  return (
    <section className="scene-tool-card explode-card" aria-label="Explode" data-tool="explode">
      <label className="explode-amount">
        <span>Amount</span>
        <input
          type="range"
          aria-label="Explode amount"
          min={0}
          max={1}
          step={0.05}
          value={amount}
          onChange={(e) => assemblyExplode.set(projectId, { amount: Number(e.currentTarget.value) })}
        />
        <span className="num">{Math.round(amount * 100)} %</span>
      </label>
    </section>
  )
}
