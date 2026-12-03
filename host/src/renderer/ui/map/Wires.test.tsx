import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { LinkState } from '../../../shared/links'
import { layoutMap, type MapLayout } from './ranks'
import { gapsOf, Wires } from './Wires'

const link = (id: string, a: string, b: string, cable: LinkState['cable']): LinkState => ({ id, a, b, says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable })
const links = [link('a-b', 'a', 'b', 'passing'), link('c-b', 'c', 'b', 'failing')]
const items = [{ id: 'a', placedWith: null }, { id: 'b', placedWith: null }, { id: 'c', placedWith: null }, { id: 's', placedWith: 'b', reads: ['b'] }]
const laid = layoutMap({ items, links: links.map((one) => ({ ...one, joined: true })) })

describe('the wires of the Map', () => {
  const html = renderToStaticMarkup(<Wires layout={laid} links={links} />)

  test("are one cable from each item into its link's tag, in its link's state", () => {
    expect([...html.matchAll(/class="molda-cable" data-state="([a-z]+)" data-wire="([^"]+)"/g)].map((m) => `${m[2]} ${m[1]}`).sort()).toEqual([
      'a-b a passing',
      'a-b b passing',
      'c-b a failing',
      'c-b b failing'
    ])
  })

  test('are a line for each thing read or stood on, named and titled in words, dotted with a head, with nothing to press', () => {
    const reads = /<svg class="map-reads".*?<\/svg>/.exec(html)![0]
    expect(reads).toContain('<g class="map-read" role="img" aria-label="s stands on b" data-wire="read s b"><title>s stands on b</title>')
    expect(reads).toContain('class="map-read-line" d="M ')
    expect(reads).toContain('class="map-read-head" d="M ')
    expect(reads).not.toMatch(/molda-cable|<button|<rect/)
  })

  test('are nothing where there is nothing to draw', () => {
    expect(renderToStaticMarkup(<Wires layout={layoutMap({ items: [], links: [] })} links={[]} />)).toBe('')
  })

  test('one with no way is drawn over the others', () => {
    const [first, second] = laid.cables
    const straight: MapLayout = { ...laid, cables: [{ ...first!, run: { ...first!.run, straight: true, points: [first!.run.points[0]!, first!.run.points.at(-1)!] } }, second!], reads: [], crossings: [] }
    const order = [...renderToStaticMarkup(<Wires layout={straight} links={links} />).matchAll(/data-wire="([^"]+)"/g)].map((m) => m[1])
    expect(order).toEqual([second!.key, first!.key])
  })
})

describe('which wire shows a gap where two cross', () => {
  const at = { x: 24, y: 48 }
  const crossing = (level: string, upright: string): MapLayout => ({ ...laid, crossings: [{ at, level, upright }] })
  const [passing, dashed, solid] = ['a-b a', 'c-b a', 'a-b b']
  const states = (over: Record<string, LinkState['cable']>) => links.map((one) => ({ ...one, cable: over[one.id] ?? one.cable }))
  const under = (layout: MapLayout, of: LinkState[]) => [...gapsOf(layout, of)].map(([key, gaps]) => [key, gaps])

  test('of two alike, the upright one: the level one is over', () => {
    expect(under(crossing(passing!, solid!), links)).toEqual([[solid, [at]]])
    expect(under(crossing(solid!, passing!), links)).toEqual([[passing, [at]]])
  })

  test('a solid cable is over a dashed one', () => {
    expect(under(crossing(dashed!, passing!), states({ 'c-b': 'unchecked' }))).toEqual([[dashed, [at]]])
  })

  test('a dashed cable is over a line of what is read', () => {
    expect(under(crossing('read s b', dashed!), states({ 'c-b': 'unchecked' }))).toEqual([['read s b', [at]]])
  })
})
