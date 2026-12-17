// The sums of the Section's ruler: where a place along the axis is on it, its ticks in millimetres, and the place a
// pointer, a key or typed words ask for. Pure.

/** The room at each end of the ruler, in pixels, so that the needle at an end is not cut. */
export const RULER_PAD = 16
/** Ticks no closer than this, in pixels, and numbered no closer than this. */
const LEAST_TICK_PX = 7
const LEAST_LABEL_PX = 56

export interface RulerScale {
  lo: number
  hi: number
  /** Pixels of one millimetre. */
  k: number
  /** Where a place is, in pixels from the ruler's left. */
  x(at: number): number
  /** The place at a pixel. */
  at(x: number): number
}

/** The ruler of a reach of places over a width in pixels. A reach of nothing is widened to a millimetre about it. */
export function rulerScale(lo: number, hi: number, width: number): RulerScale {
  const [from, to] = hi - lo > 1e-9 ? [lo, hi] : [lo - 0.5, hi + 0.5]
  const k = Math.max(width - RULER_PAD * 2, 1) / (to - from)
  return { lo: from, hi: to, k, x: (at) => RULER_PAD + (at - from) * k, at: (x) => from + (x - RULER_PAD) / k }
}

/** The steps a ruler may have: 1, 2 and 5 of each power of ten. */
function stepAtLeast(mm: number): number {
  const power = 10 ** Math.floor(Math.log10(mm))
  for (const times of [1, 2, 5, 10]) if (power * times >= mm - 1e-12) return power * times
  return power * 10
}

/** The ticks of a ruler: each place, and whether it is numbered. A numbered tick is a whole number of minor steps. */
export function rulerTicks({ lo, hi, k }: RulerScale): Array<{ at: number; label: boolean }> {
  const minor = stepAtLeast(LEAST_TICK_PX / k)
  let major = stepAtLeast(Math.max(LEAST_LABEL_PX / k, minor))
  // A 5 over ticks of 2 would number none of them: the next step up does.
  while (Math.abs(major / minor - Math.round(major / minor)) > 1e-9) major = stepAtLeast(major * 1.01)
  const ticks: Array<{ at: number; label: boolean }> = []
  const first = Math.ceil(lo / minor - 1e-9)
  for (let n = first; n * minor <= hi + 1e-9 && ticks.length < 2000; n++) {
    const at = round(n * minor, minor)
    ticks.push({ at, label: Math.abs(at / major - Math.round(at / major)) < 1e-9 })
  }
  return ticks
}

/** A number of a step's places, with no float noise. */
const round = (at: number, step: number): number => {
  const places = Math.max(0, -Math.floor(Math.log10(step)))
  return Number(at.toFixed(places))
}

/** A place as the ruler writes it: one place after the point. */
export const placeWords = (at: number): string => (Math.abs(at) < 0.05 ? 0 : at).toFixed(1)

/** What a key asks of the needle from a place within a reach; null for a key it does not hear. */
export function keyedPlace(key: string, shift: boolean, at: number, lo: number, hi: number): number | null {
  const step = shift ? 10 : 1
  const held = (to: number): number => Math.min(hi, Math.max(lo, to))
  if (key === 'ArrowRight' || key === 'ArrowUp') return held(at + step)
  if (key === 'ArrowLeft' || key === 'ArrowDown') return held(at - step)
  if (key === 'Home') return lo
  if (key === 'End') return hi
  return null
}

/** A place typed, a comma for the point too, with "mm" or not; null for none. */
export function typedPlace(words: string): number | null {
  const plain = words.trim().replace(/\s*mm$/i, '').replace(',', '.')
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain)) return null
  const at = Number(plain)
  return Number.isFinite(at) ? at : null
}
