import { breakOn, pathOf, type Point, saddleOn, type Side } from './wirePath'

export type CableState = 'passing' | 'failing' | 'unchecked'

const DESCRIBED: Record<CableState, string> = {
  passing: 'Cable: passing',
  failing: 'Cable: failing',
  unchecked: 'Cable: not checked yet'
}

export interface CableRunProps {
  /** From its port on a card to its port on a tag, with each corner between. */
  points: readonly Point[]
  /** The sides those two ports are on. */
  from: Side
  to: Side
  state: CableState
  /** Where it goes under another, which it is not drawn through. */
  gaps?: readonly Point[]
  /** Every crossing of its, over or under: no clip and no break is drawn on one. */
  crossed?: readonly Point[]
  /** No way was found for it: a straight line over what it crosses. */
  straight?: boolean
  /** Lit with what is pointed at. */
  lit?: boolean
  /** What tells it from the others, for whoever looks for it. */
  wire?: string
}

/** A rectangle at a port, from `near` to `far` the way out of its side, and `across` wide. */
function off(port: Point, side: Side, near: number, far: number, across: number): { x: number; y: number; width: number; height: number } {
  const level = side === 'left' || side === 'right'
  const start = side === 'right' || side === 'bottom' ? near : -far
  return level
    ? { x: port.x + start, y: port.y - across / 2, width: far - near, height: across }
    : { x: port.x - across / 2, y: port.y + start, width: across, height: far - near }
}

/**
 * A cable on the pegboard, from a card into a tag, in an `<svg>` laid over them whose units are the px of its points;
 * its look is `styles/map.css`'s. How it stands shows in what is drawn as well as in colour: passing is a solid jacket
 * with a band on its plug, failing has two bands and a break, and one not checked is a thin dashed run with open plugs.
 */
export function CableRun({ points, from, to, state, gaps = [], crossed = gaps, straight, lit, wire }: CableRunProps) {
  if (points.length < 2) return null
  const d = pathOf(points, gaps)
  const port = points[0]!
  const end = points.at(-1)!
  const solid = state !== 'unchecked'
  const saddle = straight ? null : saddleOn(points, crossed)
  const broken = state === 'failing' ? breakOn(points, crossed) : null
  return (
    <g className="molda-cable" data-state={state} data-wire={wire} data-straight={straight || undefined} data-lit={lit || undefined} role="img" aria-label={DESCRIBED[state]}>
      <path className="molda-cable-jacket" d={d} />
      {solid && <path className="molda-cable-shine" d={d} />}
      {saddle && (
        <g transform={`translate(${saddle.x} ${saddle.y}) rotate(${saddle.upright ? 0 : 90})`}>
          <rect className="molda-cable-saddle" x={-14} y={-6} width={28} height={12} rx={6} />
          <circle className="molda-cable-screw" cx={-9} cy={0} r={2} />
          <circle className="molda-cable-screw" cx={9} cy={0} r={2} />
        </g>
      )}
      <rect className="molda-cable-plug" {...off(port, from, -3, 9, 18)} rx={4} />
      <rect className="molda-cable-plug" {...off(end, to, 0, 10, 22)} rx={4} />
      {solid && <rect className="molda-cable-band" {...off(end, to, 3, 7, 14)} rx={2} />}
      {state === 'failing' && <rect className="molda-cable-band" {...off(port, from, 2, 6, 12)} rx={2} />}
      {broken && (
        <g className="molda-cable-break" transform={`translate(${broken.x} ${broken.y}) rotate(${broken.angle})`}>
          <rect className="molda-cable-break-cut" x={-5} y={-8} width={10} height={16} />
          <path className="molda-cable-break-edge" d="M -8 8 L -2 -8 M 2 8 L 8 -8" />
        </g>
      )}
    </g>
  )
}
