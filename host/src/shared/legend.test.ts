import type { Legend } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { LEGEND_BOX, legendFigure, legendProblem, legendsShown, markPlaces } from './legend'

const good: Legend = {
  label: 'Height',
  unit: 'mm',
  min: 0,
  max: 42,
  ramp: [{ at: 0, colour: '#1b1f5e' }, { at: 0.5, colour: '#2F8F8A' }, { at: 1, colour: '#f4e76e' }],
  marks: [{ value: 30, label: 'Limit' }],
  note: 'Estimate: from a coarse sample'
}
const stops = (...ats: number[]) => ats.map((at) => ({ at, colour: '#000000' }))
const mark = (value: number, label = 'Limit') => ({ value, label })
const broken = (over: Record<string, unknown>): string | null => legendProblem({ ...good, ...over })

describe('the rules of a legend', () => {
  test('a good one has none broken, nor does one with no marks and no note, nor one at every limit', () => {
    expect(legendProblem(good)).toBeNull()
    const { marks: _marks, note: _note, ...bare } = good
    expect(legendProblem(bare)).toBeNull()
    expect(
      broken({
        label: 'l'.repeat(40),
        unit: 'u'.repeat(12),
        min: -5,
        ramp: stops(0, ...Array.from({ length: 14 }, (_, i) => (i + 1) / 15), 1),
        marks: [mark(-5, 'm'.repeat(24)), mark(0), mark(1), mark(42)],
        note: 'n'.repeat(80)
      })
    ).toBeNull()
    expect(broken({ marks: [], note: '' })).toBeNull()
  })

  test.each<[string, unknown, string]>([
    ['nothing', null, 'is not an object'],
    ['a list', [], 'is not an object'],
    ['words', 'Height', 'is not an object']
  ])('%s is no legend', (_name, value, words) => {
    expect(legendProblem(value)).toBe(words)
  })

  test.each<[string, Record<string, unknown>, string]>([
    ['no label', { label: undefined }, 'has no label'],
    ['a label of spaces', { label: '  ' }, 'has no label'],
    ['a label that is no text', { label: 3 }, 'has a label that is not text'],
    ['a label of 41 characters', { label: 'l'.repeat(41) }, 'has a label of 41 characters; it takes 1 to 40'],
    ['a label of two lines', { label: 'Height\nof it' }, 'has a label of more than one line'],
    ['no unit', { unit: '' }, 'has no unit'],
    ['a unit of 13 characters', { unit: 'u'.repeat(13) }, 'has a unit of 13 characters; it takes 1 to 12'],
    ['a unit of two lines', { unit: `m${String.fromCharCode(0x2028)}m` }, 'has a unit of more than one line'],
    ['a NaN min', { min: Number.NaN }, 'has a min that is not a finite number'],
    ['an endless max', { max: Number.POSITIVE_INFINITY }, 'has a max that is not a finite number'],
    ['a max in words', { max: '42' }, 'has a max that is not a finite number'],
    ['min equal to max', { min: 42 }, 'has min 42 and max 42; min must be below max'],
    ['min above max', { min: 50 }, 'has min 50 and max 42; min must be below max'],
    ['no ramp', { ramp: undefined }, 'has no ramp'],
    ['1 stop', { ramp: stops(0) }, 'has 1 stop; it needs 2 to 16'],
    ['17 stops', { ramp: stops(...Array.from({ length: 17 }, (_, i) => i / 16)) }, 'has 17 stops; it needs 2 to 16'],
    ['a stop that is nothing', { ramp: [null, ...stops(1)] }, 'has stop 1 that is not an object'],
    ['a NaN stop', { ramp: stops(0, Number.NaN, 1) }, 'has stop 2 whose at is not a finite number'],
    ['a first stop past 0', { ramp: stops(0.1, 1) }, 'has stop 1 at 0.1; the first must be at 0'],
    ['a last stop short of 1', { ramp: stops(0, 0.9) }, 'has stop 2 at 0.9; the last must be at 1'],
    ['stops that do not rise', { ramp: stops(0, 0.5, 0.5, 1) }, 'has stop 3 at 0.5, not above the stop before it, at 0.5'],
    ['a colour in words', { ramp: [{ at: 0, colour: 'red' }, ...stops(1)] }, 'has stop 1 with the colour "red", which is not #rrggbb'],
    ['a short colour', { ramp: [{ at: 0, colour: '#fff' }, ...stops(1)] }, 'has stop 1 with the colour "#fff", which is not #rrggbb'],
    ['no colour', { ramp: [{ at: 0 }, ...stops(1)] }, 'has stop 1 with no colour'],
    ['marks that are no list', { marks: {} }, 'has marks that are not a list'],
    ['5 marks', { marks: [1, 2, 3, 4, 5].map((value) => mark(value)) }, 'has 5 marks; it takes at most 4'],
    ['a mark that is nothing', { marks: [null] }, 'has mark 1 that is not an object'],
    ['a NaN mark', { marks: [mark(Number.NaN)] }, 'has mark 1 whose value is not a finite number'],
    ['a mark above', { marks: [mark(1), mark(43)] }, 'has mark 2 at 43, outside 0 to 42'],
    ['a mark below', { marks: [mark(-1)] }, 'has mark 1 at -1, outside 0 to 42'],
    ['a mark with no label', { marks: [{ value: 1 }] }, 'has mark 1 with no label'],
    ['a mark label of 25 characters', { marks: [mark(1, 'm'.repeat(25))] }, 'has mark 1 with a label of 25 characters; it takes 1 to 24'],
    ['a mark label of two lines', { marks: [mark(1, 'a\nb')] }, 'has mark 1 with a label of more than one line'],
    ['a note that is no text', { note: 2 }, 'has a note that is not text'],
    ['a note of 81 characters', { note: 'n'.repeat(81) }, 'has a note of 81 characters; it takes at most 80'],
    ['a note of two lines', { note: 'a\r\nb' }, 'has a note of more than one line']
  ])('refuses %s', (_name, over, words) => {
    expect(broken(over)).toBe(words)
  })

  test('says the first rule broken, and no more', () => {
    expect(broken({ label: '', ramp: stops(0) })).toBe('has no label')
  })

  test('keeps the words short for a colour that is long', () => {
    expect(broken({ ramp: [{ at: 0, colour: 'x'.repeat(500) }, ...stops(1)] })!.length).toBeLessThan(100)
  })
})

describe('what the window and a picture say of a legend', () => {
  test.each<[number, string]>([
    [0, '0'], [-0, '0'], [42, '42.0'], [1, '1.00'], [-3.14159, '-3.14'], [0.001234, '0.00123'], [999.6, '1000'], [1234, '1230'], [250000, '250000'], [1.5e-9, '1.50e-9']
  ])('writes %f with 3 significant figures', (n, words) => {
    expect(legendFigure(n)).toBe(words)
  })

  test('draws at most 3, the newest item of the list first, and counts the rest', () => {
    expect(legendsShown(['a', 'b'])).toEqual({ shown: ['b', 'a'], more: 0 })
    expect(legendsShown(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['e', 'd', 'c'], more: 2 })
    expect(legendsShown([])).toEqual({ shown: [], more: 0 })
  })

  test("puts each mark's line at its value, and its label there too where there is room", () => {
    const height = LEGEND_BOX.bar
    expect(markPlaces({ ...good, min: 0, max: 100, marks: [mark(50, 'Half')] })).toEqual([{ label: 'Half', line: height / 2, text: height / 2 }])
    expect(markPlaces({ ...good, marks: undefined })).toEqual([])
  })

  test('keeps the labels of marks that are close, or at the ends, clear of each other and of min and max', () => {
    const places = markPlaces({ ...good, min: 0, max: 100, marks: [mark(100, 'a'), mark(99, 'b'), mark(1, 'c'), mark(0, 'd')] })
    // From the top down, as the bar is: the highest value first.
    expect(places.map((one) => one.label)).toEqual(['a', 'b', 'c', 'd'])
    expect(places.map((one) => one.line)).toEqual([0, 1, 99, 100].map((share) => (share / 100) * LEGEND_BOX.bar))
    const texts = [0, ...places.map((one) => one.text), LEGEND_BOX.bar]
    for (let i = 1; i < texts.length; i++) expect(texts[i]! - texts[i - 1]!).toBeGreaterThanOrEqual(LEGEND_BOX.row)
  })
})
