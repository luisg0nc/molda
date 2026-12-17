import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test } from 'vitest'
import type { SectionBar } from '../../scene/section'
import { section, SECTION_OFF } from '../../state/section'
import { rowsOf } from './Ruler'
import { SectionLane } from './SectionLane'

const BARS: SectionBar[] = [
  { ref: 'lamp/body', name: 'body', colour: '#d0d4d6', from: -20, to: 20 },
  { ref: 'lamp/lid', name: 'lid', colour: '#203040', from: 5, to: 9 }
]

const lane = (over: Partial<typeof SECTION_OFF> = {}, alternate = false): string =>
  renderToStaticMarkup(<SectionLane projectId="p" scene="lamp" state={{ ...SECTION_OFF, on: true, axis: 'z', at: { z: 6 }, ...over }} bars={BARS} alternate={alternate} />)

afterEach(() => section.reset())

describe("the Section's lane", () => {
  test('is a group named Section, with the axis pressed, the place, Flip and Off', () => {
    const html = lane({ flip: true })
    expect(html).toContain('role="group" aria-label="Section"')
    expect(html).toMatch(/aria-pressed="true" aria-label="Across Z"/)
    expect(html).toMatch(/aria-pressed="false" aria-label="Across X"/)
    expect(html).toContain('value="6.0"')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Flip/)
    expect(html).toContain('>Off<')
  })

  test('has a bar for each part, a press that leaves it whole, and says which are', () => {
    const html = lane({ whole: ['lamp/lid'] })
    expect(html).toMatch(/aria-label="body, whole" aria-pressed="false"/)
    expect(html).toMatch(/aria-label="lid, whole" aria-pressed="true"/)
    expect(html).toContain('<span>lid, whole</span>')
    expect(html).toContain('<span>body</span>')
  })

  test('has bars that are no press while an alternate is drawn', () => {
    expect(lane({}, true)).not.toContain('class="bench-bar" data-ref="lamp/body" aria-label')
    expect(lane({}, true)).toContain('<span class="bench-bar" data-ref="lamp/body"')
  })

  test('has the needle as a slider, held within what is drawn', () => {
    const html = lane({ at: { z: 400 } })
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-label="Cut along Z"')
    expect(html).toContain('aria-valuenow="20"')
    expect(html).toContain('aria-valuetext="20.0 mm"')
  })
})

test('a bar takes the first row in which it meets no other', () => {
  expect(rowsOf([{ left: 0, right: 50 }, { left: 20, right: 40 }, { left: 60, right: 80 }, { left: 45, right: 70 }])).toEqual([0, 1, 0, 1])
})
