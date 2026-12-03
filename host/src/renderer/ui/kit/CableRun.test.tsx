import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { CableRun, type CableRunProps, type CableState } from './CableRun'
import { pathOf } from './wirePath'

// Out of a card's right side, down, and into the left side of a tag.
const points = [
  { x: 144, y: 216 },
  { x: 264, y: 216 },
  { x: 264, y: 336 },
  { x: 312, y: 336 }
]
const draw = (state: CableState, over: Partial<CableRunProps> = {}): string => renderToStaticMarkup(<CableRun points={points} from="right" to="left" state={state} {...over} />)
const described = (html: string): string => /<g[^>]*role="img"[^>]*aria-label="([^"]*)"/.exec(html)![1]!
/** The names of the parts a cable is drawn with. */
const parts = (html: string): string[] => [...new Set([...html.matchAll(/class="molda-cable-([a-z-]+)"/g)].map((m) => m[1]!))].sort()

const STATES: CableState[] = ['passing', 'failing', 'unchecked']

describe('a cable run', () => {
  test('each state has its own accessible description', () => {
    expect(STATES.map((state) => described(draw(state)))).toEqual(['Cable: passing', 'Cable: failing', 'Cable: not checked yet'])
  })

  test.each(STATES)('runs where it is routed, and says it is %s', (state) => {
    const html = draw(state)
    expect(html).toContain(`data-state="${state}"`)
    expect(html).toContain(`d="${pathOf(points)}"`)
  })

  // A state is told by what is drawn, not by its colour: the parts of the three differ.
  test('passing is a jacket with filled plugs and a band on the one in the tag', () => {
    expect(parts(draw('passing'))).toEqual(['band', 'jacket', 'plug', 'saddle', 'screw', 'shine'])
  })

  test('failing is a jacket with filled plugs, two bands, and a break', () => {
    const html = draw('failing')
    expect(parts(html)).toEqual(['band', 'break', 'break-cut', 'break-edge', 'jacket', 'plug', 'saddle', 'screw', 'shine'])
    expect(html.match(/class="molda-cable-band"/g)).toHaveLength(2)
    expect(draw('passing').match(/class="molda-cable-band"/g)).toHaveLength(1)
  })

  test('not checked is a thin run with open plugs: no shine, no band, no break', () => {
    expect(parts(draw('unchecked'))).toEqual(['jacket', 'plug', 'saddle', 'screw'])
  })

  test('the plugs are at its two ends, the one at the card first, each standing off the side it is on', () => {
    const plugs = (html: string) => [...html.matchAll(/<rect class="molda-cable-plug" x="([-\d.]+)" y="([-\d.]+)" width="(\d+)" height="(\d+)"/g)].map((m) => m.slice(1).map(Number))
    // [x, y, width, height]: 3 into the card and 9 out of it; 10 out of the tag.
    expect(plugs(draw('passing'))).toEqual([[141, 207, 12, 18], [302, 325, 10, 22]])
    const upright = renderToStaticMarkup(<CableRun points={[{ x: 48, y: 96 }, { x: 48, y: 192 }]} from="bottom" to="top" state="passing" />)
    expect(plugs(upright)).toEqual([[39, 93, 18, 12], [37, 182, 22, 10]])
  })

  test('has a gap where it goes under another', () => {
    const gaps = [{ x: 264, y: 264 }]
    expect(draw('passing', { gaps })).toContain(`d="${pathOf(points, gaps)}"`)
  })

  test('one with no way is a straight line in its own look, under the same name', () => {
    const html = draw('failing', { points: [{ x: 144, y: 216 }, { x: 312, y: 336 }], straight: true })
    expect(html).toContain('data-straight="true"')
    expect(html).toContain('d="M 144 216 L 312 336"')
    expect(described(html)).toBe('Cable: failing')
    expect(parts(html)).toContain('break')
  })

  test('draws nothing with less than two ends', () => {
    expect(draw('passing', { points: [{ x: 0, y: 0 }] })).toBe('')
  })
})
