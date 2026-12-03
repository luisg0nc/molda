import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { drive, named } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { LinkRemove, LinkTag, linkWords, removalWords } from './LinkTag'

const LINK: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
const CHECK = { test: 'lines-up', a: 'a/face', b: 'b/face', mm: 0.3 } as const
const requirement = (n: number, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'requirement', scope: { on: 'link', link: 'a-b' }, text: `requirement ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', check: CHECK, ...over })
const verdict = (state: 'passing' | 'failing' | 'unchecked', words: string): Entry['verdict'] => ({ state, words, checkedAt: '' })
const read = (html: string): string => plainText(html.replace(/<\/(p|span|button)>/g, ' ')).replace(/\s+/g, ' ').trim()

afterEach(() => vi.unstubAllGlobals())

describe("what a link's tag says", () => {
  test('with no check on it, that there is none, and that it is not checked', () => {
    const entries = [requirement(1, { check: undefined }), requirement(2, { scope: { on: 'link', link: 'other' } })]
    expect(linkWords(LINK, entries)).toEqual({ line: 'No checks on this link yet.', state: 'Not checked yet', tone: 'none' })
  })

  test('the first requirement with a check, and what its verdict says', () => {
    const entries = [requirement(1, { check: undefined }), requirement(2, { verdict: verdict('passing', 'Passing, 0.12 mm') }), requirement(3, { verdict: verdict('passing', 'Passing, 0.20 mm') })]
    expect(linkWords({ ...LINK, cable: 'passing' }, entries)).toEqual({ line: 'requirement 2', state: 'Passing, 0.12 mm', tone: 'pass' })
  })

  test('and one with no verdict yet is not checked yet', () => {
    expect(linkWords(LINK, [requirement(1)])).toEqual({ line: 'requirement 1', state: 'Not checked yet', tone: 'none' })
  })

  test('when one fails, as the cable shows, the one that fails', () => {
    const entries = [requirement(1, { verdict: verdict('passing', 'Passing, 0.12 mm') }), requirement(2, { verdict: verdict('failing', 'Failing, 2.00 mm') })]
    expect(linkWords({ ...LINK, cable: 'failing' }, entries)).toEqual({ line: 'requirement 2', state: 'Failing, 2.00 mm', tone: 'fail' })
  })

  // Review Focus 1.
  test('of a link with an item that is gone, which one, whatever its checks last said', () => {
    const gone: LinkState = { ...LINK, state: 'item-missing', problem: 'b is not in this project' }
    expect(linkWords(gone, [requirement(1, { verdict: verdict('passing', 'Passing, 0.12 mm') })])).toEqual({ line: 'requirement 1', state: 'b is not in this project', tone: 'none' })
  })
})

describe("a link's tag", () => {
  test('is a button under its name, with its line and its state in words', () => {
    const html = renderToStaticMarkup(<LinkTag link={{ ...LINK, cable: 'passing' }} entries={[requirement(1, { verdict: verdict('passing', 'Passing, 0.12 mm') })]} onOpen={() => {}} />)
    expect(html).toMatch(/^<button type="button" class="molda-tag map-link"[^>]*data-link="a-b"/)
    expect(read(html)).toBe('a sits in b requirement 1 Passing, 0.12 mm')
    expect(html).toContain('data-tone="pass"')
  })

  test('opens its link when pressed', () => {
    const onOpen = vi.fn()
    const tree = LinkTag({ link: LINK, entries: [], onOpen })
    ;(tree as { props: { onClick: () => void } }).props.onClick()
    expect(onOpen).toHaveBeenCalledWith({ on: 'link', link: 'a-b' })
  })

  test('stands where it is placed', () => {
    expect(renderToStaticMarkup(<LinkTag link={LINK} entries={[]} at={{ x: 10, y: 20, width: 216, height: 120 }} onOpen={() => {}} />)).toContain('style="left:10px;top:20px;width:216px;height:120px"')
  })
})

describe('removing a link', () => {
  test('says before the yes what goes with it, and how many are of Claude’s', () => {
    expect(removalWords(LINK, { entries: 5, claudes: 3 })).toEqual({ question: 'Remove the link a sits in b?', more: "Its 5 entries go with it, 3 of them Claude's." })
    expect(removalWords(LINK, { entries: 2, claudes: 0 })).toEqual({ question: 'Remove the link a sits in b?', more: 'Its 2 entries go with it.' })
    expect(removalWords(LINK, { entries: 1, claudes: 1 })).toEqual({ question: 'Remove the link a sits in b?', more: "Its 1 entry goes with it, and it is Claude's." })
    expect(removalWords(LINK, { entries: 1, claudes: 0 })).toEqual({ question: 'Remove the link a sits in b?', more: 'Its 1 entry goes with it.' })
    expect(removalWords(LINK, { entries: 0, claudes: 0 })).toEqual({ question: 'Remove the link a sits in b?', more: '' })
  })

  test('asks main what would go, and removes nothing at the press', () => {
    const removal = vi.fn(async () => ({ entries: 5, claudes: 3 }))
    const remove = vi.fn(async () => {})
    vi.stubGlobal('window', { molda: { links: { removal, remove } } })
    const html = drive(LinkRemove, { projectId: 'p1', link: LINK, onRemoved: () => {} }, [(tree) => named(tree, 'Remove link').props.onClick()])
    expect(removal).toHaveBeenCalledWith('p1', 'a-b')
    expect(remove).not.toHaveBeenCalled()
    expect(read(html)).toBe('Remove link')
  })
})
