import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../../test/plainText'
import { ONE_PART } from '../../state/partsExplode'
import { ExplodeLane, type ExplodeLaneProps } from './ExplodeLane'

const draw = (over: Partial<ExplodeLaneProps> = {}): string =>
  renderToStaticMarkup(<ExplodeLane way="middle" amount={0.25} moves="items" nothing={null} onWay={() => {}} onAmount={() => {}} {...over} />)

describe("Explode's lane", () => {
  test('has the way, one pressed, and the amount in per cent', () => {
    const html = draw()
    expect(html).toContain('aria-label="Explode"')
    expect(html).toMatch(/aria-label="Out from the middle" aria-pressed="true"/)
    expect(html).toMatch(/aria-label="Along Z" aria-pressed="false"/)
    expect(html).toMatch(/<input type="range" aria-label="How far the items move apart"[^>]*value="0.25"/)
    expect(plainText(html)).toContain('25 %')
    expect(draw({ moves: 'parts', way: 'z' })).toMatch(/aria-label="Along Z" aria-pressed="true"/)
    expect(draw({ moves: 'parts' })).toContain('aria-label="How far the parts move apart"')
  })

  test('says why, in the place of the amount, where nothing moves apart', () => {
    const html = draw({ moves: 'parts', nothing: ONE_PART })
    expect(plainText(html)).toContain('One part: nothing to move apart')
    expect(html).not.toContain('type="range"')
  })
})
