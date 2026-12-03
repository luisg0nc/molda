import type { BriefEntry, Verdict } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { entriesOfItem, linkCheckProblem, linkIdProblem, linkStates, MOST_LINKS, saysProblem } from './links'
import type { LinkEntry } from './projectFile'

const link = (id: string, a = 'buttons', b = 'box'): LinkEntry => ({ id, a, b, says: 'sits in', extra: {} })
const items = new Set(['box', 'buttons', 'arm'])

let numbered = 0
const entry = (over: Partial<BriefEntry> = {}): BriefEntry => ({
  id: `E${++numbered}`, kind: 'requirement', scope: { on: 'link', link: 'buttons-in-box' }, text: 'It lines up',
  by: 'person', madeAt: '2026-01-01T00:00:00.000Z', check: { test: 'lines-up', a: 'buttons/face', b: 'box/face', mm: 0.3 }, ...over
})
const verdict = (state: Verdict['state']): Verdict => ({ state, words: state, checkedAt: '2026-01-01T00:00:00.000Z' })

test('a project holds 100 links', () => expect(MOST_LINKS).toBe(100))

test("an item's entries are its own and those of the links it is an end of, in the order given", () => {
  const on = (scope: BriefEntry['scope']): BriefEntry => entry({ scope })
  const all = [
    on({ on: 'link', link: 'buttons-in-box' }),
    on({ on: 'project' }),
    on({ on: 'item', item: 'arm' }),
    on({ on: 'item', item: 'box' }),
    on({ on: 'link', link: 'arm-holds-box' }),
    on({ on: 'link', link: 'gone' })
  ]
  const links = [link('buttons-in-box'), link('arm-holds-box', 'arm', 'box')]
  expect(entriesOfItem(all, links, 'box')).toEqual([all[0], all[3], all[4]])
  expect(entriesOfItem(all, links, 'buttons')).toEqual([all[0]])
})

describe('linkIdProblem', () => {
  test('has nothing to say of an id no link or item has', () => {
    expect(linkIdProblem('buttons-in-box', ['other'], ['box'])).toBeNull()
  })

  test.each(['', 'Box', '2box', 'a b', 'a'.repeat(41)])('says what an id is for %j', (id) => {
    expect(linkIdProblem(id, [], [])).toBe("A link's id is 1 to 40 small letters, digits and hyphens, a letter first.")
  })

  test.each(['map', 'assembly', 'scene', 'builds'])('says %j is a name MOLDA keeps', (id) => {
    expect(linkIdProblem(id, [], [])).toBe(`"${id}" is a name MOLDA keeps, so no item or link can have it.`)
  })

  test('says an id is a link’s or an item’s, each in its words', () => {
    expect(linkIdProblem('x', ['x'], [])).toBe('The id "x" is taken.')
    expect(linkIdProblem('box', [], ['box'])).toBe('"box" is the id of an item.')
  })
})

describe('saysProblem', () => {
  test.each(['a', 'sits in', 'a'.repeat(40)])('takes %j', (says) => expect(saysProblem(says)).toBeNull())

  test.each([undefined, 3, '', '   ', 'a'.repeat(41), 'sits\nin', 'sits\rin', 'sits in', 'sits\tin'])('refuses %j', (says) => {
    expect(saysProblem(says)).toBe('A link says what one item does to the other in 1 to 40 characters on one line.')
  })
})

describe('linkStates', () => {
  test('a link of two items that are there is ok, with no checks and an unchecked cable', () => {
    expect(linkStates([link('buttons-in-box')], items, [])).toEqual([
      { id: 'buttons-in-box', a: 'buttons', b: 'box', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
    ])
  })

  test.each([
    [link('x', 'buttons', 'gone'), 'gone is not in this project'],
    [link('x', 'gone', 'box'), 'gone is not in this project'],
    [link('x', 'gone', 'lost'), 'gone and lost are not in this project']
  ])('names what is not in the project', (one, problem) => {
    expect(linkStates([one], items, [])).toMatchObject([{ state: 'item-missing', problem }])
  })

  test('counts the requirements on the link that have a check, by their verdicts', () => {
    const entries = [
      entry({ verdict: verdict('passing') }),
      entry({ verdict: verdict('passing') }),
      entry({ verdict: verdict('failing') }),
      entry({ verdict: verdict('unchecked') }),
      // Not yet checked.
      entry(),
      // A judgement, a decision, and entries of another scope count for nothing.
      entry({ check: undefined }),
      entry({ kind: 'decision', check: undefined }),
      entry({ scope: { on: 'link', link: 'other' }, verdict: verdict('failing') }),
      entry({ scope: { on: 'item', item: 'buttons-in-box' }, verdict: verdict('failing') }),
      entry({ scope: { on: 'project' }, verdict: verdict('failing') })
    ]
    expect(linkStates([link('buttons-in-box')], items, entries)[0].checks).toEqual({ passing: 2, failing: 1, unchecked: 2 })
  })

  test.each<[Array<Verdict['state']>, string]>([
    [['passing', 'failing', 'unchecked'], 'failing'],
    [['unchecked', 'passing'], 'passing'],
    [['unchecked'], 'unchecked']
  ])('with verdicts %j the cable shows %s', (states, cable) => {
    const entries = states.map((state) => entry({ verdict: verdict(state) }))
    expect(linkStates([link('buttons-in-box')], items, entries)[0].cable).toBe(cable)
  })

  test('a link with an item missing passes and fails nothing, whatever verdict is still held', () => {
    const entries = [entry({ verdict: verdict('passing') }), entry({ verdict: verdict('failing') })]
    expect(linkStates([link('buttons-in-box', 'buttons', 'gone')], items, entries)[0]).toMatchObject({
      checks: { passing: 0, failing: 0, unchecked: 2 },
      cable: 'unchecked'
    })
  })
})

test("a link's check names a ref of each of its two items, either way round; a toolkit's check is no link's to hold", () => {
  const held = [link('buttons-in-box')]
  const check = (a: string, b: string) => ({ test: 'lines-up' as const, a, b, mm: 1 })
  const scope = { on: 'link' as const, link: 'buttons-in-box' }
  expect(linkCheckProblem(check('buttons/face', 'box'), scope, held)).toBeNull()
  expect(linkCheckProblem(check('box/face', 'buttons'), scope, held)).toBeNull()
  const wrong = 'A check on the link buttons-in-box names a ref of buttons and a ref of box.'
  expect(linkCheckProblem(check('buttons/face', 'arm'), scope, held)).toBe(wrong)
  expect(linkCheckProblem(check('box/face', 'box'), scope, held)).toBe(wrong)
  // What else is wrong with a check is the brief's to say.
  expect(linkCheckProblem(check('box', 'buttons'), { on: 'item', item: 'box' }, held)).toBeNull()
  expect(linkCheckProblem(check('box', 'buttons'), { on: 'link', link: 'gone' }, held)).toBeNull()
  expect(linkCheckProblem({ test: 'toolkit', toolkit: 'kit', check: 'x', params: {} }, scope, held)).toBeNull()
  expect(linkCheckProblem(undefined, scope, held)).toBeNull()
})
