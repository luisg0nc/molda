import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LibraryRow, LibrarySection } from '../../../shared/library'
import { named } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { composerInsert } from '../../state/composerInsert'
import type { Searching } from '../../state/library'
import { pressRig } from '../../state/pressRig'
import { actions } from '../../state/store'
import { asked, blocks, LibraryHow, LibraryList, LibraryPane, type LibraryPlace, NEW_PLACE, searchedWords, UseItems, useInBox } from './libraries'

const section = (over: Partial<LibrarySection> = {}): LibrarySection => ({ toolkit: 'alpha', toolkitName: 'Alpha', id: 'screws', name: 'Screws', notReady: null, ...over })
const row = (id: string, group?: string): LibraryRow => ({ id, name: `Entry ${id}`, line: `Line of ${id}`, ...(group ? { group } : {}) })
const found = (entries: LibraryRow[], more = 0, query = ''): Searching => ({ query, answer: { ok: true, entries, more } })
const nothingYet: Searching = { query: null, answer: null }

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|div|li|h1|h2|h3|h4|b)>/g, ' ')).replace(/\s+/g, ' ').trim()
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => read(m[1]!))

describe('a library is asked for entries', () => {
  test('only once something is typed or it is opened', () => {
    expect(asked(section(), NEW_PLACE)).toBeNull()
    expect(asked(section(), { ...NEW_PLACE, query: '   ' })).toBeNull()
    expect(asked(section(), { ...NEW_PLACE, query: 'm5' })).toBe('m5')
    expect(asked(section(), { ...NEW_PLACE, opened: true })).toBe('')
  })

  test('and never while it cannot be used', () => {
    expect(asked(section({ notReady: 'Install it.' }), { ...NEW_PLACE, opened: true })).toBeNull()
  })
})

describe("a library's list", () => {
  const draw = (over: { section?: LibrarySection; place?: Partial<LibraryPlace>; found?: Searching; onOpen?: () => void } = {}): string =>
    renderToStaticMarkup(
      <LibraryList
        section={over.section ?? section()}
        place={{ ...NEW_PLACE, ...over.place }}
        found={over.found ?? nothingYet}
        onOpen={over.onOpen ?? (() => {})}
        row={(entry) => <li key={entry.id}>{entry.name}</li>}
      />
    )

  test('pours no entries in before it is asked: it says whose it is and offers to open it', () => {
    expect(read(draw())).toContain('Screws, from Alpha')
    expect(buttons(draw())).toEqual(['Open the list from its start'])
  })

  test('once asked lists the entries, and says "N more, narrow the search" where the library matched beyond them', () => {
    const html = draw({ place: { opened: true }, found: found([row('a'), row('b')], 12) })
    expect(read(html)).toContain('Entry a Entry b 12 more, narrow the search')
    expect(read(draw({ place: { opened: true }, found: found([row('a')]) }))).not.toContain('narrow the search')
    expect(buttons(html)).toEqual([])
  })

  test('says so when nothing matches, by what was asked', () => {
    expect(read(draw({ place: { query: '  zzz ' }, found: found([], 0, '  zzz ') }))).toContain('No entry matches &quot;zzz&quot;.')
    expect(read(draw({ place: { opened: true }, found: found([]) }))).toContain('This library lists nothing.')
  })

  test('keeps the entries of one heading together under it', () => {
    const html = draw({ place: { opened: true }, found: found([row('a', 'DIN'), row('b', 'DIN'), row('c', 'ISO'), row('d')]) })
    expect(html.match(/shelf-group/g)).toHaveLength(2)
    expect(read(html)).toContain('DIN Entry a Entry b ISO Entry c Entry d')
  })

  test('with a library that is not ready draws why, and nothing to open', () => {
    const html = draw({ section: section({ notReady: 'The catalogue was not found. Install it.' }) })
    expect(read(html)).toContain('The catalogue was not found. Install it.')
    expect(buttons(html)).toEqual([])
  })

  test('with one that does not answer says why, as an alert, and says nothing yet of a search with no answer', () => {
    const html = draw({ place: { query: 'a' }, found: { query: 'a', answer: { ok: false, why: 'not-answering', words: 'Screws did not answer in 5 s.' } } })
    expect(html).toContain('role="alert"')
    expect(read(html)).toContain('Screws did not answer in 5 s.')
    expect(read(draw({ place: { query: 'a' } }))).not.toContain('No entry')
  })
})

test('the blocks are the runs of entries with one heading', () => {
  expect(blocks([row('a', 'X'), row('b', 'X'), row('c'), row('d', 'X')]).map((one) => [one.group, one.entries.map((e) => e.id)])).toEqual([
    ['X', ['a', 'b']],
    [undefined, ['c']],
    ['X', ['d']]
  ])
})

test('a replaced search says nothing, and a failure says its words', () => {
  expect(searchedWords({ query: 'a', answer: { ok: false, why: 'replaced' } })).toBeNull()
  expect(searchedWords({ query: 'a', answer: { ok: true, entries: [], more: 0 } })).toBeNull()
  expect(searchedWords({ query: 'a', answer: { ok: false, why: 'unreachable', words: 'gone' } })).toBe('gone')
})

describe('how to use an entry', () => {
  const html = (how: Parameters<typeof LibraryHow>[0]['how']): string => renderToStaticMarkup(<LibraryHow how={how} />)

  test('is the words of its description, whole, or that it is being asked, or why not', () => {
    expect(html({ ok: true, words: 'A cap screw.\nTakes size.', use: 'u' })).toContain('A cap screw.\nTakes size.')
    expect(read(html('asking'))).toContain('Asking…')
    expect(read(html({ ok: false, problem: 'There is no entry a.' }))).toContain('There is no entry a.')
    expect(html({ ok: false, problem: 'x' })).toContain('role="alert"')
  })

  test('stands in the room with the entry named, and says a project is needed to use it', () => {
    const pane = renderToStaticMarkup(<LibraryPane section={section()} entry={row('iso-4762')} face={undefined} how={{ ok: true, words: 'w', use: 'u' }} />)
    expect(pane).toContain('<section class="shelf-leaf" aria-label="Entry iso-4762"')
    expect(read(pane)).toContain('Entry iso-4762 iso-4762 Screws of Alpha Open a project to use it in one of its items. Line of iso-4762 How to use it w')
    expect(buttons(pane)).toEqual([])
  })

  test('says that nothing is chosen where nothing is', () => {
    expect(read(renderToStaticMarkup(<LibraryPane section={section()} entry={null} face={undefined} how={null} />))).toContain('Nothing chosen')
  })
})

describe('the "Use in…" of a row', () => {
  const how = { ok: true as const, words: 'w', use: 'u' }
  const draw = (over: Partial<Parameters<typeof UseItems>[0]> = {}) => UseItems({ name: 'Cap screw', how, items: [{ id: 'bracket' }, { id: 'lid' }], problem: null, onUse: () => {}, ...over })
  const html = (over: Partial<Parameters<typeof UseItems>[0]> = {}): string => renderToStaticMarkup(<>{draw(over)}</>)

  test('offers each item of the toolkit as a button, and uses the one pressed', () => {
    expect(buttons(html())).toEqual(['Use in bracket', 'Use in lid'])
    expect(html()).toContain('role="group"')
    expect(html()).toContain('aria-label="Use Cap screw in"')
    expect(html()).not.toContain('menuitem')
    const onUse = vi.fn()
    named(draw({ onUse }), 'Use in bracket').props.onClick()
    expect(onUse).toHaveBeenCalledWith('bracket')
  })

  test('offers none to press until the entry is described, and says why where it cannot be', () => {
    expect(html({ how: 'asking' }).match(/disabled=""/g)).toHaveLength(2)
    expect(read(html({ how: { ok: false, problem: 'No such entry.' } }))).toContain('No such entry.')
    expect(html()).not.toContain('disabled')
  })

  test('says that the project has no item of the toolkit', () => {
    expect(read(html({ items: [] }))).toContain('no item of this toolkit')
  })

  test('says why nothing was put in the box', () => {
    expect(read(html({ problem: 'chat.insert has no box to write in' }))).toContain('has no box to write in')
  })

  test('says why before the buttons, so a long row of them never hides it', () => {
    const drawn = html({ how: { ok: false, problem: 'No such entry.' }, problem: 'No box.' })
    expect(drawn.indexOf('No such entry.')).toBeLessThan(drawn.indexOf('role="group"'))
    expect(drawn.indexOf('No box.')).toBeLessThan(drawn.indexOf('role="group"'))
  })
})

describe('"Use in <item>"', () => {
  const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
  const of = { item: 'bracket', entry: { id: 'iso-4762', name: 'ISO 4762' }, library: 'Screws', toolkit: 'Alpha', use: 'Make an ISO 4762 screw at the size asked.' }
  let box: { text: string[]; focused: number }
  let stop: () => void
  let rig: ReturnType<typeof pressRig>
  /** What `useInBox` says from the handler of a click of the person's. */
  const pressed = (): string | null => {
    let said: string | null = 'not pressed'
    rig.deal('click', () => void (said = useInBox(of)))
    return said
  }
  beforeEach(() => {
    actions.reset()
    actions.openProject(project)
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    rig = pressRig()
    box = { text: [], focused: 0 }
    stop = composerInsert.register({ put: (text) => void box.text.push(text), focus: () => void box.focused++ })
  })
  afterEach(() => {
    stop()
    rig.stop()
    vi.unstubAllGlobals()
  })

  test("puts the host's sentence in the box and takes the keys there; it sends nothing and asks the toolkit nothing", () => {
    // No window at all: a call of the bridge would throw.
    expect(pressed()).toBeNull()
    expect(box).toEqual({ text: ['In bracket, use "ISO 4762" (iso-4762) from the Screws library of Alpha. Make an ISO 4762 screw at the size asked.'], focused: 1 })
  })

  test('says why in words when the box was not written in: the press is over, or there is no box', () => {
    vi.stubGlobal('navigator', { userActivation: { isActive: false } })
    expect(pressed()).toContain("only in the handler of the person's own act")
    vi.stubGlobal('navigator', { userActivation: { isActive: true } })
    expect(useInBox(of)).toContain("only in the handler of the person's own act")
    stop()
    expect(pressed()).toContain('no box to write in')
    expect(box.text).toEqual([])
  })
})
