// The Section's ruler: where each part (in the Assembly each item) begins and ends along the axis, as a bar in its own
// colour, the ticks in millimetres under them, and the needle of the cut. The needle is dragged anywhere on the ruler
// but a bar, or moved by its keys. A bar's press leaves its part whole, or cuts it again.

import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from '@molda/sdk'
import { isLightSurface, themeInks } from '../../scene/ink'
import type { SectionBar } from '../../scene/section'
import { Color, MeshBasicMaterial } from 'three'
import { keyedPlace, placeWords, rulerScale, rulerTicks } from './ruler'

const ROW = 16
/** The ticks and their numbers under the bars. */
const UNDER = 26
/** Room for a label within a bar, by its letters: a bar's row is shared only where the labels do not meet. */
const LETTER = 6.5

export interface RulerProps {
  axis: string
  bars: readonly SectionBar[]
  at: number
  whole: readonly Ref[]
  /** Whether a bar is a press: not while what is drawn is an alternate, which has no whole. */
  toggles: boolean
  onAt(at: number): void
  onWhole(ref: Ref): void
}

/** The row of each bar: the first in which it meets no other, its label counted. */
export function rowsOf(spans: ReadonlyArray<{ left: number; right: number }>): number[] {
  const ends: number[] = []
  return spans.map(({ left, right }) => {
    let row = ends.findIndex((end) => end + 4 <= left)
    if (row < 0) row = ends.push(right) - 1
    else ends[row] = right
    return row
  })
}

/** The words on a bar, as light or dark as its colour wants. */
function wordsInk(colour: string): string {
  const light = isLightSurface(new MeshBasicMaterial({ color: new Color(colour) }))
  const inks = themeInks()
  return light ? inks.onLight : inks.onDark
}

export function Ruler({ axis, bars, at, whole, toggles, onAt, onWhole }: RulerProps) {
  const rule = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = rule.current!
    const sized = (): void => setWidth(el.clientWidth)
    const watched = new ResizeObserver(sized)
    watched.observe(el)
    sized()
    return () => watched.disconnect()
  }, [])

  const lo = Math.min(...bars.map((bar) => bar.from))
  const hi = Math.max(...bars.map((bar) => bar.to))
  const scale = rulerScale(lo, hi, Math.max(width, 64))
  const spans = bars.map((bar) => {
    const left = scale.x(bar.from)
    return { left, right: Math.max(scale.x(bar.to), left + 10 + LETTER * bar.name.length) }
  })
  const order = bars.map((_, i) => i).sort((a, b) => spans[a]!.left - spans[b]!.left)
  const sorted = rowsOf(order.map((i) => spans[i]!))
  const rows: number[] = []
  order.forEach((i, n) => (rows[i] = sorted[n]!))
  const height = (Math.max(0, ...rows) + 1) * ROW + UNDER
  const ticks = rulerTicks(scale)

  const drag = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || (e.target as Element).closest('.bench-bar')) return
    e.preventDefault()
    const el = rule.current!
    const go = (x: number): void => onAt(Math.min(scale.hi, Math.max(scale.lo, scale.at(x - el.getBoundingClientRect().left))))
    go(e.clientX)
    el.setPointerCapture?.(e.pointerId)
    const move = (m: globalThis.PointerEvent): void => go(m.clientX)
    const up = (): void => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    // The needle takes the focus, for its keys after the drag.
    el.querySelector<HTMLElement>('.bench-needle')?.focus({ preventScroll: true })
  }
  const keyed = (e: KeyboardEvent<HTMLDivElement>): void => {
    const next = keyedPlace(e.key, e.shiftKey, at, scale.lo, scale.hi)
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    onAt(next)
  }

  return (
    <div ref={rule} className="bench-rule" style={{ height: height + 4 }} onPointerDown={drag}>
      {bars.map((bar, i) => {
        const left = scale.x(bar.from)
        const isWhole = whole.includes(bar.ref)
        const name = `${bar.name}${isWhole ? ', whole' : ''}`
        const style = {
          left,
          top: rows[i]! * ROW,
          width: Math.max(6, scale.x(bar.to) - left),
          ...(isWhole ? { boxShadow: `inset 0 0 0 2px ${bar.colour}` } : { background: bar.colour, color: wordsInk(bar.colour) })
        }
        return toggles ? (
          <button
            key={bar.ref}
            type="button"
            className="bench-bar"
            data-ref={bar.ref}
            aria-label={`${bar.name}, whole`}
            aria-pressed={isWhole}
            title={isWhole ? `${bar.name} is left whole: press to cut it` : `Press to leave ${bar.name} whole`}
            style={style}
            onClick={() => onWhole(bar.ref)}
          >
            <span>{name}</span>
          </button>
        ) : (
          <span key={bar.ref} className="bench-bar" data-ref={bar.ref} style={style}>
            <span>{name}</span>
          </span>
        )
      })}
      <svg className="bench-ticks" width={width} height={height + 4} aria-hidden="true">
        {ticks.map(({ at: tick, label }) => (
          <g key={tick}>
            <line x1={scale.x(tick)} x2={scale.x(tick)} y1={height - 20} y2={height - (label ? 9 : 14)} />
            {label && (
              <text x={scale.x(tick)} y={height}>
                {placeWords(tick).replace(/\.0$/, '')}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div
        className="bench-needle"
        role="slider"
        tabIndex={0}
        aria-label={`Cut along ${axis.toUpperCase()}`}
        aria-orientation="horizontal"
        aria-valuemin={scale.lo}
        aria-valuemax={scale.hi}
        aria-valuenow={at}
        aria-valuetext={`${placeWords(at)} mm`}
        style={{ left: scale.x(at), height: height - 14 }}
        onKeyDown={keyed}
      >
        <b className="num">{placeWords(at)}</b>
      </div>
    </div>
  )
}
