// X, Y and Z in the lower left of a scene, as they lie for the camera. It is a picture alone: it says nothing that the
// cube does not, and takes no pointer.

import { useRef } from 'react'
import { axesOnScreen, FIRST_VIEW, type Turned } from '../scene/facing'
import { useTurned } from './useTurned'

/** How long an arm is that lies flat, and how far out its letter stands, in the picture's units. */
const ARM = 22
const LETTER = 31

type Axis = ReturnType<typeof axesOnScreen>[number]

const end = ({ x, y }: Axis): { x2: string; y2: string } => ({ x2: (x * ARM).toFixed(2), y2: (y * ARM).toFixed(2) })
/** The letter's middle stands at the end of its arm; 4 puts its baseline under it. */
const letter = ({ x, y }: Axis): { x: string; y: string } => ({ x: (x * LETTER).toFixed(2), y: (y * LETTER + 4).toFixed(2) })

export function AxisMarker({ scene }: { scene?: Turned | null }) {
  const marker = useRef<SVGSVGElement>(null)
  useTurned(scene, (view) => {
    // The farthest first, so that a nearer arm is painted over it.
    for (const one of axesOnScreen(view)) {
      const arm = marker.current!.querySelector(`[data-axis="${one.axis}"]`)!
      for (const [name, value] of Object.entries(end(one))) arm.querySelector('line')!.setAttribute(name, value)
      for (const [name, value] of Object.entries(letter(one))) arm.querySelector('text')!.setAttribute(name, value)
      marker.current!.appendChild(arm)
    }
  })
  return (
    <svg ref={marker} className="axis-marker" viewBox="-40 -40 80 80" aria-hidden="true">
      {axesOnScreen(FIRST_VIEW).map((one) => (
        <g key={one.axis} data-axis={one.axis}>
          <line x1="0" y1="0" {...end(one)} />
          <text {...letter(one)}>{one.axis.toUpperCase()}</text>
        </g>
      ))}
    </svg>
  )
}
