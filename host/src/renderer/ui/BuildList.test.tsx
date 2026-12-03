import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { BuildSummary } from '../../shared/compare'
import { plainText } from '../../test/plainText'
import { BuildPicker, pickedFirst, togglePick } from './BuildList'

const build = (number: number, over: Partial<BuildSummary> = {}): BuildSummary => ({ number, status: 'ok', verdict: `made ${number}`, kept: true, ...over })
const builds = [build(4, { status: 'failed', verdict: 'No model' }), build(3), build(2), build(1, { kept: false })]

const draw = (picked: number[], list = builds): string =>
  renderToStaticMarkup(<BuildPicker item="box" toolkit="Kit" builds={list} picked={picked} onPick={() => {}} onCompare={() => {}} />)
const ticked = (html: string): string[] => [...html.matchAll(/<input[^>]*aria-label="Build #(\d+) of box"[^>]*checked=""[^>]*>/g)].map((m) => m[1])
const compareButton = (html: string): string => /<button[^>]*>Compare<\/button>/.exec(html)![0]

describe("the Map's list of an item's builds", () => {
  test('has each build, newest first, with how it ended, and says which is not kept', () => {
    const words = plainText(draw([2, 3]).replace(/<\/li>/g, ' '))
    expect(words.indexOf('#4 failed: No model')).toBeLessThan(words.indexOf('#3 ok: made 3'))
    expect(words).toContain('#1 ok: made 1 (not kept)')
    expect(words).not.toContain('made 3 (not kept)')
  })

  test('reads the counts of one made with errors, as its last build line does, and it can be compared as a good one', () => {
    const badly = [build(2, { counts: { error: 3, warning: 1, info: 0 } }), build(1, { counts: { error: 0, warning: 2, info: 0 } })]
    const words = plainText(draw([], badly).replace(/<\/li>/g, ' '))
    expect(words).toContain('#2 made, 3 errors, 1 warning: made 2')
    expect(words).toContain('#1 ok: made 1')
    expect(pickedFirst(badly)).toEqual([1, 2])
  })

  test("says why each was made and what changed, in the strip's row", () => {
    const made = [build(2, { cause: { by: 'toolkit', note: 'wall set to 2' }, changed: ['part.py'] }), build(1)]
    const words = plainText(draw([], made).replace(/<\/li>/g, ' '))
    expect(words).toContain('Kit: wall set to 2')
    expect(words).toContain('Changed part.py')
    expect(draw([], made)).not.toContain('aria-label="Compare #')
  })

  test('begins with the newest good one and the good one before it picked', () => {
    expect(pickedFirst(builds)).toEqual([2, 3])
    expect(pickedFirst([build(1)])).toEqual([1])
    expect(pickedFirst([])).toEqual([])
    const html = draw(pickedFirst(builds))
    expect(ticked(html)).toEqual(['3', '2'])
    expect(compareButton(html)).not.toContain('disabled')
  })

  test('holds two picks: a third takes the place of the one picked first, and a pick is taken back', () => {
    expect(togglePick([2, 3], 4)).toEqual([3, 4])
    expect(togglePick([2, 3], 2)).toEqual([3])
    expect(togglePick([], 4)).toEqual([4])
  })

  test('compares only two builds', () => {
    const html = draw([3])
    expect(compareButton(html)).toContain('disabled')
    expect(plainText(html)).toContain('Pick two builds to compare.')
  })

  test('refuses in words a build whose folder is gone', () => {
    const html = draw([1, 3])
    expect(compareButton(html)).toContain('disabled')
    expect(plainText(html)).toContain('#1 is no longer kept: the newest 5 and the newest good one are')
  })

  test('hands over the two, the older first', () => {
    const asked: number[][] = []
    const picker = BuildPicker({ item: 'box', toolkit: 'Kit', builds, picked: [3, 2], onPick: () => {}, onCompare: (from, to) => void asked.push([from, to]) })
    const button = [picker.props.children].flat(3).find((child) => child?.type === 'button')
    button.props.onClick()
    expect(asked).toEqual([[2, 3]])
  })
})
