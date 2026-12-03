import type { EntryKind, EntryScope } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { Entry } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { appliesOf, isGone, MOST_OF_A_GROUP, questionsOn } from './applies'

const ON_A: EntryScope = { on: 'item', item: 'a' }
const entry = (n: number, kind: EntryKind = 'decision', over: Partial<Entry> = {}): Entry => ({
  id: `E${n}`, kind, scope: ON_A, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z',
  ...(kind === 'question' ? { question: { options: ['Yes', 'No'], multi: false, state: 'open' as const } } : {}),
  ...over
})
const link = (id: string, a: string, b: string): LinkState => ({ id, a, b, says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' })
const failing = { state: 'failing' as const, words: 'Failing, 1.00 mm off', checkedAt: '2026-03-01T10:00:00.000Z' }
const answered = { options: ['Yes', 'No'], multi: false, state: 'answered' as const, answer: 'Yes' }

const ids = (applied: ReturnType<typeof appliesOf>): string[] => applied.groups.flatMap((group) => group.entries.map((one) => one.id))

describe('what applies to an item', () => {
  test("is its own entries and its links', and nothing else's", () => {
    const entries = [
      entry(1),
      entry(2, 'decision', { scope: { on: 'link', link: 'a-b' } }),
      entry(3, 'decision', { scope: { on: 'item', item: 'b' } }),
      entry(4, 'decision', { scope: { on: 'link', link: 'b-c' } }),
      entry(5, 'words', { scope: { on: 'project' } })
    ]
    const applied = appliesOf('a', entries, [link('a-b', 'a', 'b'), link('b-c', 'b', 'c')])
    expect(ids(applied)).toEqual(['E2', 'E1'])
    expect(applied.count).toBe(2)
  })

  // Review Focus 1: the link is still there when its other item is not.
  test("keeps the entries of a link whose other item is gone", () => {
    const gone: LinkState = { ...link('a-b', 'a', 'b'), state: 'item-missing', problem: 'b is not in this project' }
    expect(ids(appliesOf('a', [entry(1, 'decision', { scope: { on: 'link', link: 'a-b' } })], [gone]))).toEqual(['E1'])
  })

  test('is questions, then requirements, decisions, your words and references', () => {
    const entries = [entry(1, 'reference'), entry(2, 'words'), entry(3, 'decision'), entry(4, 'requirement'), entry(5, 'question')]
    expect(appliesOf('a', entries, []).groups.map((group) => group.kind)).toEqual(['question', 'requirement', 'decision', 'words', 'reference'])
  })

  test('has the open questions before the others, and the failing requirements before the others, the newest first within each', () => {
    const entries = [
      entry(1, 'question'),
      entry(2, 'question', { question: answered }),
      entry(3, 'question'),
      entry(4, 'requirement', { verdict: failing }),
      entry(5, 'requirement'),
      entry(6, 'requirement', { verdict: { ...failing, state: 'passing' } }),
      entry(7, 'requirement', { verdict: failing })
    ]
    expect(ids(appliesOf('a', entries, []))).toEqual(['E3', 'E1', 'E2', 'E7', 'E4', 'E6', 'E5'])
  })

  test('has no group for a kind with no entry', () => {
    expect(appliesOf('a', [], [])).toEqual({ groups: [], count: 0 })
  })

  // Review Focus 5.
  test('shows the newest 50 of a group and counts the rest', () => {
    const entries = Array.from({ length: 120 }, (_, i) => entry(i + 1))
    const { groups, count } = appliesOf('a', entries, [])
    expect(MOST_OF_A_GROUP).toBe(50)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.entries).toHaveLength(50)
    expect(groups[0]!.entries[0]!.id).toBe('E120')
    expect(groups[0]!.entries.at(-1)!.id).toBe('E71')
    expect(groups[0]!.more).toBe(70)
    expect(count).toBe(120)
  })

  test('keeps an old open question among the 50, whatever has been answered since', () => {
    const entries = [entry(1, 'question'), ...Array.from({ length: 60 }, (_, i) => entry(i + 2, 'question', { question: answered }))]
    expect(appliesOf('a', entries, []).groups[0]!.entries[0]!.id).toBe('E1')
  })
})

describe('what is gone', () => {
  const links = [link('a-b', 'a', 'b')]
  const there = new Set(['a', 'b'])

  // Review Focus 1.
  test('is an item or a link that is not in the project, and never the project', () => {
    expect(isGone({ on: 'item', item: 'box' }, there, links)).toBe(true)
    expect(isGone({ on: 'link', link: 'old' }, there, links)).toBe(true)
    expect(isGone({ on: 'item', item: 'a' }, there, links)).toBe(false)
    expect(isGone({ on: 'link', link: 'a-b' }, there, links)).toBe(false)
    expect(isGone({ on: 'project' }, there, links)).toBe(false)
  })

  test('is nothing while the items are not read', () => {
    expect(isGone({ on: 'item', item: 'box' }, null, [])).toBe(false)
  })
})

describe('the questions that wait on an item', () => {
  test("are the open ones of its own and its links'", () => {
    const entries = [
      entry(1, 'question'),
      entry(2, 'question', { scope: { on: 'link', link: 'a-b' } }),
      entry(3, 'question', { question: answered }),
      entry(4, 'decision'),
      entry(5, 'question', { scope: { on: 'project' } })
    ]
    expect(questionsOn('a', entries, [link('a-b', 'a', 'b')])).toBe(2)
    expect(questionsOn('b', entries, [link('a-b', 'a', 'b')])).toBe(1)
  })
})
