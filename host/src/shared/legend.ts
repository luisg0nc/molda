// A scene's legend (`Legend` of the SDK): the rules main holds an answer to before it keeps it, and what the window
// (`ui/SceneLegend.tsx`) and a picture (`scene/picture.ts`) have to say and place alike.

import type { Legend } from '@molda/sdk'

const LABEL_LIMIT = 40
const UNIT_LIMIT = 12
const FEWEST_STOPS = 2
const MOST_STOPS = 16
const MOST_MARKS = 4
const MARK_LABEL_LIMIT = 24
const NOTE_LIMIT = 80
/** The most characters of a colour that is none that the words repeat. */
const SAID_LIMIT = 20

const COLOUR = /^#[0-9a-f]{6}$/i
/** What ends a line: the controls that do, and the two separators of Unicode. */
const LINE_BREAK = /[\n\v\f\r\x85]|\p{Zl}|\p{Zp}/u

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** What is wrong with a line of text that has to be there, said after `whose`, such as "mark 1 with " or nothing. */
function lineProblem(value: unknown, name: string, limit: number, whose = ''): string | null {
  const lacks = whose === '' ? `no ${name}` : `${whose}no ${name}`
  const has = whose === '' ? 'a ' : `${whose}a `
  if (value === undefined || (typeof value === 'string' && value.trim() === '')) return `has ${lacks}`
  if (typeof value !== 'string') return `has ${has}${name} that is not text`
  if (value.length > limit) return `has ${has}${name} of ${value.length} characters; it takes 1 to ${limit}`
  return LINE_BREAK.test(value) ? `has ${has}${name} of more than one line` : null
}

function rampProblem(ramp: unknown): string | null {
  if (!Array.isArray(ramp)) return 'has no ramp'
  if (ramp.length < FEWEST_STOPS || ramp.length > MOST_STOPS) {
    return `has ${ramp.length} ${ramp.length === 1 ? 'stop' : 'stops'}; it needs ${FEWEST_STOPS} to ${MOST_STOPS}`
  }
  let before = 0
  for (const [i, stop] of ramp.entries()) {
    const name = `stop ${i + 1}`
    if (!isObject(stop)) return `has ${name} that is not an object`
    const { at, colour } = stop
    if (!isNumber(at)) return `has ${name} whose at is not a finite number`
    if (i === 0 && at !== 0) return `has ${name} at ${at}; the first must be at 0`
    if (i > 0 && at <= before) return `has ${name} at ${at}, not above the stop before it, at ${before}`
    if (i === ramp.length - 1 && at !== 1) return `has ${name} at ${at}; the last must be at 1`
    before = at
    if (colour === undefined) return `has ${name} with no colour`
    if (typeof colour !== 'string' || !COLOUR.test(colour)) {
      return `has ${name} with the colour ${JSON.stringify(String(colour).slice(0, SAID_LIMIT))}, which is not #rrggbb`
    }
  }
  return null
}

function marksProblem(marks: unknown, min: number, max: number): string | null {
  if (marks === undefined) return null
  if (!Array.isArray(marks)) return 'has marks that are not a list'
  if (marks.length > MOST_MARKS) return `has ${marks.length} marks; it takes at most ${MOST_MARKS}`
  for (const [i, mark] of marks.entries()) {
    const name = `mark ${i + 1}`
    if (!isObject(mark)) return `has ${name} that is not an object`
    const { value, label } = mark
    if (!isNumber(value)) return `has ${name} whose value is not a finite number`
    if (value < min || value > max) return `has ${name} at ${value}, outside ${min} to ${max}`
    const problem = lineProblem(label, 'label', MARK_LABEL_LIMIT, `${name} with `)
    if (problem !== null) return problem
  }
  return null
}

function noteProblem(note: unknown): string | null {
  if (note === undefined) return null
  if (typeof note !== 'string') return 'has a note that is not text'
  if (note.length > NOTE_LIMIT) return `has a note of ${note.length} characters; it takes at most ${NOTE_LIMIT}`
  return LINE_BREAK.test(note) ? 'has a note of more than one line' : null
}

/** The first rule of `Legend` this value breaks, in words that follow "The scene's legend"; null for none. */
export function legendProblem(value: unknown): string | null {
  if (!isObject(value)) return 'is not an object'
  const { label, unit, min, max, ramp, marks, note } = value
  const words = lineProblem(label, 'label', LABEL_LIMIT) ?? lineProblem(unit, 'unit', UNIT_LIMIT)
  if (words !== null) return words
  if (!isNumber(min)) return 'has a min that is not a finite number'
  if (!isNumber(max)) return 'has a max that is not a finite number'
  if (min >= max) return `has min ${min} and max ${max}; min must be below max`
  return rampProblem(ramp) ?? marksProblem(marks, min, max) ?? noteProblem(note)
}

// ---- What is drawn of legends, in the window and in a picture. ----

/** The most legends drawn at once in one scene. */
export const MOST_LEGENDS = 3

/**
 * Where legends are drawn and how large, in the view's pixels. `styles/item.css` says the same of the window's, so that
 * a picture has them where the window does.
 */
export const LEGEND_BOX = {
  /** From the view's lower left corner. */
  left: 12,
  bottom: 28,
  width: 176,
  pad: 10,
  gap: 8,
  /** The bar's height and width. */
  bar: 120,
  barWidth: 14,
  /** A line of text. */
  row: 14
} as const

/** The legends a scene draws: the first of them leftmost, and how many more there are. */
export interface SceneLegends {
  shown: Array<{ id: string; legend: Legend }>
  more: number
}

/** Which of these, given in the order of the project's items, are drawn: the newest first, which is the last. */
export function legendsShown<T>(all: readonly T[]): { shown: T[]; more: number } {
  return { shown: [...all].reverse().slice(0, MOST_LEGENDS), more: Math.max(all.length - MOST_LEGENDS, 0) }
}

/** A value of a legend with 3 significant figures, such as `42.0`; zero is `0`, and 1234 is `1230`. */
export function legendFigure(n: number): string {
  if (n === 0) return '0'
  const rounded = Number(n.toPrecision(3))
  // From a thousand on, `toPrecision` writes a power of ten.
  return Math.abs(rounded) >= 1000 ? String(rounded) : n.toPrecision(3)
}

export const legendTitle = ({ label, unit }: Legend): string => `${label} (${unit})`

/**
 * Each mark of a legend, the highest first: where its line crosses the bar, and where the middle of its label is, both
 * in pixels down from the bar's top. A label is by its line, but a line of text clear of the other labels and of `max`
 * and `min`, which are by the bar's two ends.
 */
export function markPlaces({ min, max, marks = [] }: Legend): Array<{ label: string; line: number; text: number }> {
  const { bar, row } = LEGEND_BOX
  const places = [...marks]
    .sort((a, b) => b.value - a.value)
    .map(({ value, label }) => {
      const line = ((max - value) / (max - min)) * bar
      return { label, line, text: line }
    })
  let above = 0
  for (const place of places) above = place.text = Math.max(place.text, above + row)
  let below: number = bar
  for (const place of [...places].reverse()) below = place.text = Math.min(place.text, below - row)
  return places
}
