// What the colours of what a scene draws mean, over its lower left: a card for each legend, and how many more there
// are. A picture has the same (`scene/picture.ts`).

import type { CSSProperties } from 'react'
import { LEGEND_BOX, legendFigure, legendTitle, markPlaces, type SceneLegends } from '../../shared/legend'

export function SceneLegend({ legends: { shown, more } }: { legends: SceneLegends }) {
  if (shown.length === 0) return null
  return (
    <div className="scene-legends">
      {shown.map(({ id, legend }) => {
        const stops = legend.ramp.map(({ at, colour }) => `${colour} ${+(at * 100).toFixed(3)}%`)
        return (
          <figure key={id} className="scene-legend" aria-label={`Legend of ${id}`}>
            <p className="scene-legend-id num">{id}</p>
            <p>{legendTitle(legend)}</p>
            <div className="scene-legend-scale">
              {/* The ramp is the toolkit's own colours, as given. */}
              <span className="scene-legend-bar" style={{ background: `linear-gradient(to top, ${stops.join(', ')})` } as CSSProperties} aria-hidden="true" />
              <span className="scene-legend-text num" style={{ top: 0 }}>{legendFigure(legend.max)}</span>
              {markPlaces(legend).map((mark, i) => (
                <span key={i}>
                  <span className="scene-legend-line" style={{ top: mark.line }} aria-hidden="true" />
                  <span className="scene-legend-text" style={{ top: mark.text }}>{mark.label}</span>
                </span>
              ))}
              <span className="scene-legend-text num" style={{ top: LEGEND_BOX.bar }}>{legendFigure(legend.min)}</span>
            </div>
            {legend.note && <p className="scene-legend-note">{legend.note}</p>}
          </figure>
        )
      })}
      {more > 0 && <p className="scene-legend scene-legend-more">and {more} more</p>}
    </div>
  )
}
