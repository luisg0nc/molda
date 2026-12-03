import type { EntryKind } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { type Entry, NONE_KEPT } from '../../shared/brief'
import type { LinkState } from '../../shared/links'
import { drive, find } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { aboutOf, AppliesView, type AppliesViewProps, MOST_ICONS } from './AppliesHere'
import { ADD_WORDS } from './brief/EntryForm'

const entry = (n: number, kind: EntryKind = 'decision', over: Partial<Entry> = {}): Entry => ({
  id: `E${n}`, kind, scope: { on: 'item', item: 'a' }, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z',
  ...(kind === 'question' ? { question: { options: ['Yes', 'No'], multi: false, state: 'open' as const } } : {}),
  ...over
})
const LINK: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
const CHECK = { test: 'lines-up' as const, a: 'a/slot', b: 'b/tab', mm: 0.3 }
const verdict = (state: 'passing' | 'failing') => ({ state, words: state === 'passing' ? 'Passing, 0.12 mm' : 'Failing, 0.84 mm off', checkedAt: '2026-03-01T10:00:00.000Z' })

const props = (over: Partial<AppliesViewProps> = {}): AppliesViewProps => ({
  itemId: 'a', entries: [], links: [LINK], items: new Set(['a', 'b']), refusal: null, kept: NONE_KEPT, folded: false, onOpen: () => {}, onFold: () => {}, onAdd: () => {}, ...over
})
const draw = (over: Partial<AppliesViewProps> = {}): string => renderToStaticMarkup(<AppliesView {...props(over)} />)
const read = (html: string): string => plainText(html.replace(/<\/(h3|h4|p|span|button|article|summary|small)>/g, ' ')).replace(/\s+/g, ' ').trim()
const rail = (html: string): Array<{ title: string; tone: string | null }> =>
  [...html.matchAll(/<button[^>]*class="applies-icon"[^>]*>/g)].map((m) => ({ title: /title="([^"]*)"/.exec(m[0])![1]!, tone: /data-tone="([^"]*)"/.exec(m[0])?.[1] ?? null }))

describe('"Applies here", folded to its rail', () => {
  test('has an icon for each entry, with its kind, its state and its words as its title, and its tone', () => {
    const html = draw({
      folded: true,
      entries: [
        entry(1, 'words'),
        entry(2, 'requirement', { check: CHECK, verdict: verdict('passing'), scope: { on: 'link', link: 'a-b' } }),
        entry(3, 'question'),
        entry(4, 'requirement', { check: CHECK, verdict: verdict('failing') }),
        entry(5, 'requirement')
      ]
    })
    expect(rail(html)).toEqual([
      { title: 'Question, waiting for you: entry 3', tone: 'q-wait' },
      { title: 'Requirement, failing: entry 4', tone: 'fail' },
      { title: 'Requirement: entry 5', tone: null },
      { title: 'Requirement, passing: entry 2', tone: 'pass' },
      { title: 'Your words: entry 1', tone: null }
    ])
    expect(html).toContain('aria-label="Question, waiting for you: entry 3. Open what applies to a"')
    expect(html).toContain('data-folded="true"')
    expect(html).not.toContain('<h3')
    expect(html).not.toContain('applies-more')
  })

  test('shows 8 at most, and then how many more there are', () => {
    const html = draw({ folded: true, entries: Array.from({ length: 120 }, (_, i) => entry(i + 1)) })
    expect(MOST_ICONS).toBe(8)
    expect(rail(html)).toHaveLength(8)
    expect(html).toMatch(/<button[^>]*class="applies-more num"[^>]*aria-label="112 more\. Open what applies to a"[^>]*>\+112<\/button>/)
  })

  test('with nothing to show has the one icon that opens it', () => {
    const html = draw({ folded: true })
    expect(rail(html)).toEqual([{ title: 'Applies to a: nothing yet', tone: null }])
    expect(html).toContain('aria-label="Open what applies to a"')
  })

  test('opens at any of its icons', () => {
    const onOpen = vi.fn()
    drive(AppliesView, props({ folded: true, entries: [entry(1)], onOpen }), [(tree) => find(tree, (one) => one.props.className === 'applies-icon').props.onClick()])
    expect(onOpen).toHaveBeenCalledOnce()
  })
})

describe('"Applies here", the column', () => {
  test('has the count in its heading, the button that adds an entry above the groups, and the groups', () => {
    const html = draw({ entries: [entry(1, 'words'), entry(2, 'decision', { scope: { on: 'link', link: 'a-b' } }), entry(3, 'question'), entry(4, 'decision', { scope: { on: 'item', item: 'b' } })] })
    expect(read(html)).toContain('Applies to a 3 entries')
    expect([...html.matchAll(/data-entry="(E\d+)"/g)].map((m) => m[1])).toEqual(['E3', 'E2', 'E1'])
    // A link's entry says the link; the item's own say nothing of where they are.
    expect(html.match(/class="molda-chip/g)).toHaveLength(1)
    expect(read(html)).toContain('a sits in b entry 2')
    expect(read(html)).toContain(ADD_WORDS)
    expect(html.indexOf('class="entry-add"')).toBeLessThan(html.indexOf('data-entry="E3"'))
    expect(read(draw({ entries: [entry(1)] }))).toContain('Applies to a 1 entry')
  })

  // Review Focus 5.
  test('shows the newest 50 of a group, and says how many more there are', () => {
    const html = draw({ entries: Array.from({ length: 120 }, (_, i) => entry(i + 1)) })
    expect(html.match(/data-entry=/g)).toHaveLength(50)
    expect(read(html)).toContain('Applies to a 120 entries')
    expect(read(html)).toContain('70 more')
  })

  test('says that nothing applies yet, and still takes an entry', () => {
    const html = draw()
    expect(read(html)).toContain('Nothing applies to a yet.')
    expect(read(html)).toContain(ADD_WORDS)
  })

  test('offers a new entry on the item, on each of its links, or on the whole project, the item first', () => {
    expect(aboutOf('a', [LINK, { ...LINK, id: 'b-c', a: 'b', b: 'c' }]).map((one) => one.label)).toEqual(['a', 'a sits in b', 'The whole project'])
  })

  test('of a brief that is not written says why in place of the button that adds', () => {
    const html = draw({ refusal: 'brief.json was written by a newer MOLDA (format 2).', entries: [entry(1)] })
    expect(read(html)).toContain('brief.json was written by a newer MOLDA (format 2).')
    expect(read(html)).not.toContain(ADD_WORDS)
  })

  // Review Focus 2.
  test('says how many entries of a newer MOLDA are kept and not shown', () => {
    expect(read(draw({ kept: { ...NONE_KEPT, newer: 2 } }))).toContain('2 entries of a newer MOLDA are kept, not shown.')
    const twice = read(draw({ kept: { ...NONE_KEPT, twice: ['E5'] } }))
    expect(twice).toContain('E5 appears twice in brief.json; the second is kept as it is and not shown.')
    expect(twice).not.toContain('newer')
  })

  test('can be folded at any width, by the button in its head', () => {
    const onFold = vi.fn()
    expect(draw()).toContain('aria-label="Fold what applies to a"')
    drive(AppliesView, props({ onFold }), [(tree) => find(tree, (one) => one.props.className === 'applies-fold').props.onClick()])
    expect(onFold).toHaveBeenCalledOnce()
  })
})

describe('what the column says it is of', () => {
  test('its head, its name to a screen reader and its rail all say the item, so that it is not read as of what is selected', () => {
    for (const folded of [false, true]) {
      const html = draw({ folded, selected: 'a/slot' })
      expect(html).toContain('aria-label="Applies to a"')
      expect(read(html)).toContain('Applies to a')
      expect(html).not.toContain('Applies here')
    }
  })

  test('with something of the item selected it offers a pinned note there beside the button that adds, for the ref selected', () => {
    const onPinHere = vi.fn()
    const html = draw({ selected: 'a/slot', onPinHere })
    expect(read(html)).toContain(ADD_WORDS)
    expect(html).toMatch(/<button[^>]*class="[^"]*applies-pin[^"]*"[^>]*title="Pin a note on a\/slot"/)
    expect(read(html)).toContain('Pin a note here')
    drive(AppliesView, props({ selected: 'a/slot', onPinHere }), [(tree) => find(tree, (one) => String(one.props.className).includes('applies-pin')).props.onClick()])
    expect(onPinHere).toHaveBeenCalledWith('a/slot')
  })

  test('with nothing of it selected offers no pin', () => {
    expect(read(draw())).not.toContain('Pin a note here')
  })

  // A mark is not the brief's, so a brief that is not written keeps no note off a face.
  test('offers it still where the brief is not written', () => {
    expect(read(draw({ selected: 'a', refusal: 'No.' }))).toContain('Pin a note here')
  })
})
