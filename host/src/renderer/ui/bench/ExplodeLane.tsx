// Explode's lane of the bench: the way (out from the middle, or along one axis) and the amount. In the Assembly it moves
// items, on an item's page its parts; where nothing can move apart it says why.

import type { ExplodeWay } from '../../state/partsExplode'

const WAYS: ReadonlyArray<{ way: ExplodeWay; words: string; label: string }> = [
  { way: 'middle', words: 'From the middle', label: 'Out from the middle' },
  { way: 'x', words: 'X', label: 'Along X' },
  { way: 'y', words: 'Y', label: 'Along Y' },
  { way: 'z', words: 'Z', label: 'Along Z' }
]

export interface ExplodeLaneProps {
  way: ExplodeWay
  amount: number
  /** What it moves, for the amount's name: `items` or `parts`. */
  moves: 'items' | 'parts'
  /** Why nothing moves apart; null where something does. */
  nothing: string | null
  onWay(way: ExplodeWay): void
  onAmount(amount: number): void
}

export function ExplodeLane({ way, amount, moves, nothing, onWay, onAmount }: ExplodeLaneProps) {
  return (
    <div className="bench-lane bench-explode" role="group" aria-label="Explode">
      <h4>Explode</h4>
      <div className="bench-seg bench-ways" role="group" aria-label="Way">
        {WAYS.map((one) => (
          <button key={one.way} type="button" aria-label={one.label} aria-pressed={way === one.way} onClick={() => onWay(one.way)}>
            {one.words}
          </button>
        ))}
      </div>
      {nothing !== null ? (
        <p className="bench-note" role="status">
          {nothing}
        </p>
      ) : (
        <label className="bench-amount">
          <input
            type="range"
            aria-label={`How far the ${moves} move apart`}
            min={0}
            max={1}
            step={0.01}
            value={amount}
            onChange={(e) => onAmount(Number(e.currentTarget.value))}
          />
          <span className="num">{Math.round(amount * 100)} %</span>
        </label>
      )}
    </div>
  )
}
