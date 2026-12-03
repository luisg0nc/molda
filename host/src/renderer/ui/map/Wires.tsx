// The Map's wires, drawn as they were routed (`router.ts`): the lines of what the items read and stand on in one svg,
// and the cables in another over it. Where two cross, one shows a gap: a solid cable is over a dashed one, a dashed one
// over a line of what is read, and of two alike the level one is over.
//
// A line of what is read is dotted with a head at what is read: no plug, no tag and nothing to press, so that it is not
// taken for a link. Its words are its name and its title.

import type { LinkState } from '../../../shared/links'
import { CableRun, type CableState } from '../kit/CableRun'
import { pathOf, type Point, toward } from '../kit/wirePath'
import type { MapLayout, MapRead } from './ranks'

const OVER: Record<CableState, number> = { unchecked: 2, passing: 3, failing: 3 }
const HEAD = { long: 8, wide: 6 }

const stateOf = (links: readonly LinkState[], id: string): CableState => links.find((one) => one.id === id)?.cable ?? 'unchecked'

/** The gaps of each wire that goes under another somewhere. */
export function gapsOf(layout: MapLayout, links: readonly LinkState[]): Map<string, Point[]> {
  const weight = new Map<string, number>(layout.cables.map((one) => [one.key, OVER[stateOf(links, one.link)]]))
  const gaps = new Map<string, Point[]>()
  for (const { at, level, upright } of layout.crossings) {
    // A line of what is read has no weight of its own: it is under any cable.
    const under = (weight.get(level) ?? 1) < (weight.get(upright) ?? 1) ? level : upright
    gaps.set(under, [...(gaps.get(under) ?? []), at])
  }
  return gaps
}

/** The head at a line's end, having come the way of its last run. */
function headOf(from: Point, end: Point): string {
  const back = toward(end, from, HEAD.long)
  const [across, down] = [((end.x - back.x) / HEAD.long) * HEAD.wide, ((end.y - back.y) / HEAD.long) * HEAD.wide]
  return `M ${back.x - down} ${back.y + across} L ${end.x} ${end.y} L ${back.x + down} ${back.y - across} Z`
}

function ReadLine({ read, gaps, lit }: { read: MapRead; gaps: Point[]; lit?: boolean }) {
  const { points, straight } = read.run
  const end = points.at(-1)!
  const before = points.at(-2)!
  // It stops short, under its head.
  const d = pathOf([...points.slice(0, -1), toward(end, before, HEAD.long)], gaps)
  return (
    <g className="map-read" role="img" aria-label={read.words} data-wire={read.key} data-straight={straight || undefined} data-lit={lit || undefined}>
      <title>{read.words}</title>
      {/* Wider than what is drawn, so that the pointer finds the title. */}
      <path className="map-read-hit" d={d} />
      <path className="map-read-line" d={d} />
      <path className="map-read-head" d={headOf(before, end)} />
    </g>
  )
}

/** Those with no way last, so that they are drawn over what they cross. */
const straightLast = <T extends { run: { straight: boolean } }>(wires: readonly T[]): T[] => [...wires].sort((a, b) => Number(a.run.straight) - Number(b.run.straight))

export function Wires({ layout, links, lit }: { layout: MapLayout; links: readonly LinkState[]; /** The keys of the wires that are lit. */ lit?: ReadonlySet<string> }) {
  const gaps = gapsOf(layout, links)
  const crossedAt = (key: string): Point[] => layout.crossings.filter((one) => one.level === key || one.upright === key).map((one) => one.at)
  const { x, y, width, height } = layout.bounds
  // Laid over the board from its corner, in the layout's own px.
  const frame = { width, height, viewBox: `${x} ${y} ${width} ${height}`, style: { left: x, top: y } }
  return (
    <>
      {layout.reads.length > 0 && (
        <svg className="map-reads" {...frame}>
          {straightLast(layout.reads).map((read) => (
            <ReadLine key={read.key} read={read} gaps={gaps.get(read.key) ?? []} lit={lit?.has(read.key)} />
          ))}
        </svg>
      )}
      {layout.cables.length > 0 && (
        <svg className="map-cables" {...frame}>
          {straightLast(layout.cables).map((cable) => (
            <CableRun
              key={cable.key}
              wire={cable.key}
              points={cable.run.points}
              from={cable.run.from}
              to={cable.run.to}
              straight={cable.run.straight}
              state={stateOf(links, cable.link)}
              gaps={gaps.get(cable.key)}
              crossed={crossedAt(cable.key)}
              lit={lit?.has(cable.key)}
            />
          ))}
        </svg>
      )}
    </>
  )
}
