import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { CompareAnswer } from '../../shared/compare'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import { sceneParts } from '../state/sceneParts'
import { CompareFrame } from './ComparePage'

const item = (over: Partial<ItemState> = {}): ItemState => ({
  id: 'box', toolkit: 'kit', kind: 'part', kindName: 'Part', frame: ORIGIN, placedWith: null, state: 'ready',
  views: [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }], ...over
})
const shown: CompareAnswer = { ok: true, from: 1, to: 3, lines: ['Added: lid', 'box: faces 6 → 8'], data: null }
const draw = (answer: CompareAnswer | null, over: Partial<ItemState> = {}, view: string | null = null): string =>
  renderToStaticMarkup(<CompareFrame item={item(over)} from={1} to={3} answer={answer} view={view} onView={() => {}} onMap={() => {}} />)
const count = (html: string, what: RegExp): number => [...html.matchAll(what)].length

describe('the Compare page', () => {
  test('says what it compares, and mounts no view before the diff has answered', () => {
    const html = draw(null)
    expect(html).toContain('aria-label="Compare box"')
    expect(plainText(html)).toContain('Comparing #1 with #3…')
    expect(plainText(html)).toContain('Back to the map')
    expect(html).not.toContain('data-side')
    expect(html).not.toContain('data-scene')
  })

  test('that is refused says why, and mounts no view', () => {
    const html = draw({ ok: false, problem: '#1 is no longer kept: the newest 5 and the newest good one are' })
    expect(html).toContain('role="alert"')
    expect(plainText(html)).toContain('#1 is no longer kept: the newest 5 and the newest good one are')
    expect(html).not.toContain('data-side')
  })

  test("shows the item's first view twice, side by side, each under its build's number, and under them the lines", () => {
    const html = draw(shown)
    expect(html).toMatch(/data-side="from"[^>]*>.*>#1<.*data-side="to"[^>]*>.*>#3</)
    expect(html).toContain('data-scene="compare from"')
    expect(html).toContain('data-scene="compare to"')
    expect(html).toContain('aria-label="What changed"')
    expect(html).toContain('<li>Added: lid</li><li>box: faces 6 → 8</li>')
    expect(html.indexOf('What changed')).toBeGreaterThan(html.indexOf('data-side="to"'))
  })

  test("has no tree of parts on either side, whatever the item's own scene has read", () => {
    sceneParts.show('box', { parts: [{ ref: 'box/lid', item: 'box', name: 'lid', above: [], covered: false }], frame: () => {} })
    try {
      for (const html of [draw(shown), draw(shown, { panels: [{ id: 'lines', name: 'Lines' }] })]) {
        expect(html).not.toContain('parts-list')
        expect(html).not.toContain('aria-label="Parts"')
        expect(html).not.toContain('panels-resizer')
      }
    } finally {
      sceneParts.reset()
    }
  })

  test('shows on both sides the view of the tab that is chosen', () => {
    const html = draw(shown, {}, 'text')
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Text</)
    expect(count(html, /data-view="text"/g)).toBe(2)
    expect(html).not.toContain('data-scene')
  })

  test("stands the item's panels beside the view on each side", () => {
    const html = draw(shown, { panels: [{ id: 'count', name: 'Count' }] })
    expect(count(html, /data-panel="count"/g)).toBe(2)
  })

  test('of an item with no view still says what changed', () => {
    const html = draw(shown, { views: [] })
    expect(plainText(html)).toContain('This item has no views.')
    expect(html).toContain('Added: lid')
  })

  test('with no lines says there is nothing to say', () => {
    expect(plainText(draw({ ...shown, lines: [] }))).toContain('It has nothing to say of what changed.')
  })
})
