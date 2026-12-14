import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { Entry } from '../../shared/brief'
import type { ItemState } from '../../shared/items'
import type { LinkState } from '../../shared/links'
import { plainText } from '../../test/plainText'
import { MapPage, type MapPageProps } from './MapPage'

const nothing = async (): Promise<boolean> => true
const NOTE = { toolkit: 'example', toolkitName: 'Example', kind: 'note', name: 'Note', how: 'plain' as const }
const BRIEF: MapPageProps['brief'] = { entries: [], links: [], refusal: null, onAddLink: async () => LINK, onEditLink: () => {} }
const briefOf = (entries: Entry[], links: LinkState[] = []): MapPageProps['brief'] => ({ ...BRIEF, entries, links })
const entry = (n: number, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'decision', scope: { on: 'item', item: 'box' }, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...over })
const asked = (n: number, over: Partial<Entry> = {}): Entry => entry(n, { kind: 'question', by: 'agent', question: { options: ['Yes', 'No'], multi: false, state: 'open' }, ...over })
const LINK: LinkState = { id: 'box-lamp', a: 'box', b: 'lamp', says: 'holds', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
/** The items' tags, in order; the rows of what waits are no tags. */
const tags = (html: string): string[] => html.split('<li ').slice(1).filter((one) => one.startsWith('class="molda-tag')).map((one) => one.split('</li>')[0]!)
/** The tags of these items, in the order asked, wherever each stands on the board. */
const tagsOf = (html: string, ...ids: string[]): string[] => ids.map((id) => tags(html).find((one) => one.includes(`data-item="${id}"`))!)
const draw = (over: Partial<MapPageProps> = {}): string =>
  // A server render says beforehand which pictures to fetch, which the window's own never does.
  markupOf(<MapPage projectId="p1" brief={BRIEF} items={[]} kinds={[]} making={false} problem={null} builds={{}} onRebuild={() => {}} loadBuilds={async () => []} onCompare={() => {}} onOpen={() => {}} onWaiting={() => {}} onSay={() => {}} onCreate={nothing} {...over} />)
const markupOf = (page: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(page).replace(/<link rel="preload"[^>]*\/>/g, '')
const read = (html: string): string => plainText(html.replace(/<\/(p|h2|li|span|label|option|button|small|h3|a)>/g, ' ')).replace(/\s+/g, ' ')

const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...over
})

describe('the Map: the items of a project', () => {
  test('each is listed with its kind and how it stands, and why when it is not ready', () => {
    const html = draw({
      items: [
        item('todo'),
        item('ideas', { state: 'folder-missing', problem: 'The folder ideas is not there.' }),
        item('old', { state: 'toolkit-missing' }),
        item('off', { state: 'toolkit-off' }),
        item('broken', { state: 'toolkit-failed' })
      ]
    })
    const words = read(html)
    for (const line of ['todo Note Entries 0 Ready', 'ideas Note Entries 0 Folder missing', 'The folder ideas is not there.', 'old Note Entries 0 Toolkit missing', 'off Note Entries 0 Toolkit off', 'broken Note Entries 0 Toolkit did not load']) {
      expect(words).toContain(line)
    }
    expect(html).toContain('data-item="todo"')
  })

  test('an item whose kind gave a line has it as a chip after its facts, and one with none has no chip', () => {
    const html = draw({ items: [item('box', { cardLine: '3 things' }), item('lamp')] })
    const [box, lamp] = tagsOf(html, 'box', 'lamp')
    expect(box).toMatch(/<p class="map-fact map-card-line"><span class="molda-chip">3 things<\/span><\/p>/)
    expect(box!.indexOf('map-card-line')).toBeGreaterThan(box!.indexOf('map-fact-entries'))
    expect(lamp).not.toContain('map-card-line')
  })

  test('an item whose newest good build answered a card picture draws it, by its address under the project', () => {
    const html = draw({ items: [item('box'), item('lamp')], builds: { box: { item: 'box', status: 'ok', number: 3, stale: false, good: 3, card: 'example/builds/box/3/card.svg' } } })
    const [box, lamp] = tagsOf(html, 'box', 'lamp')
    expect(box).toContain('src="molda-project://p1/example/builds/box/3/card.svg"')
    expect(lamp).not.toContain('example/builds')
  })

  test('one that stands on another is listed right after it, whatever the order main lists them in', () => {
    const html = draw({ items: [item('bracket'), item('lid'), item('s1', { placedWith: 'bracket', reads: ['bracket'] })] })
    expect([...html.matchAll(/data-item="([^"]*)"/g)].map((m) => m[1])).toEqual(['bracket', 's1', 'lid'])
  })

  test('each that is built has its last build and "Rebuild", and the others neither', () => {
    const html = draw({
      items: [item('box'), item('lamp'), item('todo')],
      builds: {
        box: { item: 'box', status: 'ok', number: 12, seconds: 3, verdict: 'made it', stale: false },
        lamp: { item: 'lamp', status: 'failed', number: 4, seconds: 1, verdict: 'no model', stale: false }
      }
    })
    const lines = html.split('<li ').slice(1).map(read)
    expect(lines[0]).toContain('#12 ok, 3 s')
    expect(lines[1]).toContain('#4 failed: no model')
    expect(lines[0]).toContain('Rebuild')
    expect(lines[2]).not.toContain('Rebuild')
  })

  test('each that is built has its build list, to be opened', () => {
    const html = draw({ items: [item('box'), item('todo')], builds: { box: { item: 'box', status: 'ok', number: 2, seconds: 1, verdict: 'made it', stale: false } } })
    const lines = html.split('<li ').slice(1)
    expect(lines[0]).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-label="Builds of box"[^>]*>Builds<\/button>/)
    expect(lines[1]).not.toContain('Builds of')
  })

  test('each is a tag, hung on the pegboard of the board, by id where nothing joins them', () => {
    const long = 'a-very-long-item-id-of-forty-characters1'
    const ids = [long, ...Array.from({ length: 9 }, (_, i) => `item-${9 - i}`)]
    const html = draw({ items: ids.map((id) => item(id)) })
    expect(html).toMatch(/^<section class="project-items" aria-label="Items">/)
    expect(html).toMatch(/<div class="map-board molda-pegboard"/)
    expect([...html.matchAll(/<li class="molda-tag map-item" data-item="([^"]*)"[^>]*><div class="map-item-body"><div class="map-pic"/g)].map((m) => m[1])).toEqual([...ids].sort())
  })

  test('with nothing joined there are cards alone, and no heading', () => {
    const html = draw({ items: [item('box'), item('lamp'), item('lid')] })
    expect(html).not.toContain('Not joined to anything')
    expect([...html.matchAll(/data-item="([^"]*)"/g)].map((m) => m[1])).toEqual(['box', 'lamp', 'lid'])
  })

  test('what is joined to nothing stands under a heading of its own, after the rest, and the tags after all the cards', () => {
    const html = draw({ items: [item('alone'), item('lamp'), item('box')], brief: briefOf([], [LINK]) })
    const at = (words: string): number => html.indexOf(words)
    const order = [at('data-item="lamp"'), at('data-item="box"'), at('<h3 class="map-loose"'), at('data-item="alone"'), at('data-link="box-lamp"')]
    // "box holds lamp": the lamp is left of the box, so its card comes first.
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(0)
    expect(html).toMatch(/<h3 class="map-loose" style="[^"]*">Not joined to anything<\/h3>/)
    expect(draw({ items: [item('box'), item('lamp')], brief: briefOf([], [LINK]) })).not.toContain('Not joined to anything')
  })

  test('each card and tag stands where it is laid, and the cables of a link and the line of what is read are drawn', () => {
    const html = draw({ items: [item('box'), item('lamp'), item('study', { reads: ['box'] })], brief: briefOf([], [LINK]) })
    expect(html).toMatch(/data-item="box"[^>]*style="left:\d+px;top:\d+px;width:264px;height:288px"/)
    expect(html).toMatch(/data-link="box-lamp"[^>]*style="left:\d+px;top:\d+px;width:216px;height:120px"/)
    expect(html.match(/class="molda-cable"/g)).toHaveLength(2)
    expect(html).toContain('aria-label="study reads box"')
  })

  test('the board takes the focus, says its keys in its name, and has its zoom in its corner', () => {
    const html = draw({ items: [item('box')] })
    expect(html).toMatch(/<div class="map-board molda-pegboard" role="group" aria-label="The board\. Plus and minus zoom, 1 fits all, 0 is 100 %, arrows move\. N makes an item; on a card, L links it, R rebuilds it and Shift\+F10 opens its menu; on a link, F2 edits its words\." tabindex="0"/)
    const zoom = html.slice(html.indexOf('<div class="map-zoom" role="group" aria-label="Zoom">'))
    // Each button's name: its label where it has one, else its words.
    expect([...zoom.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map((m) => /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? m[2])).toEqual(['Zoom out', 'Zoom in', 'Fit all', '100 %'])
    expect(zoom).toContain('>100 %</output>')
  })

  test('the line of the words stands outside the board, and the foot has only what is not made on it', () => {
    const html = draw({ items: [item('box'), item('lamp')], brief: briefOf([asked(1)]), kinds: [NOTE], exportAll: <span>Export all</span> })
    const board = html.slice(html.indexOf('<div class="map-board'), html.indexOf('<div class="map-tools"'))
    expect(board).toContain('data-item="box"')
    expect(board).not.toMatch(/map-words|waiting-row|Assembly|Export all/)
    expect(html.indexOf('map-top')).toBeLessThan(html.indexOf('<div class="map-board'))
    expect(html.slice(html.indexOf('<div class="map-tools"'))).toBe('<div class="map-tools"><span>Export all</span></div></section>')
    // With nothing for it, there is no foot at all.
    expect(draw({ items: [item('box')], kinds: [NOTE] })).not.toContain('map-tools')
  })

  test("a tag whose item's last build failed has the failed tone, and its words say so", () => {
    const html = draw({
      items: [item('box'), item('lamp')],
      builds: {
        box: { item: 'box', status: 'failed', number: 4, seconds: 1, verdict: 'no model', stale: false },
        lamp: { item: 'lamp', status: 'ok', number: 2, seconds: 1, verdict: 'made it', stale: false }
      }
    })
    const [box, lamp] = html.split('<li ').slice(1)
    expect(box).toContain('molda-tag-failed')
    expect(read(box!)).toContain('Last build #4 failed: no model')
    expect(lamp).not.toContain('molda-tag-failed')
  })

  test('each says how it stands in words, with a mark whose tone goes with them', () => {
    const states = ['ready', 'folder-missing', 'toolkit-missing', 'toolkit-off', 'toolkit-failed'] as const
    // The ids put the cards in the order of this list.
    const html = draw({ items: states.map((state, n) => item(`i${n}`, { state })) })
    expect([...html.matchAll(/<span class="map-state" data-tone="([a-z]+)">([^<]*)<\/span>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['ok', 'Ready'],
      ['warn', 'Folder missing'],
      ['warn', 'Toolkit missing'],
      ['off', 'Toolkit off'],
      ['fail', 'Toolkit did not load']
    ])
  })

  test("each has a link to its page", () => {
    const html = draw({ items: [item('todo'), item('ideas')] })
    expect(html).toMatch(/<button[^>]*>todo<\/button>/)
    expect(html).toMatch(/<button[^>]*>ideas<\/button>/)
  })

  test('with none it says so, and nothing before main has said', () => {
    expect(read(draw())).toContain('No items yet.')
    expect(read(draw({ items: null }))).not.toContain('No items yet.')
  })

  test('with a kind that can be made, the board ends its cards with the ghost card "New item", whose form comes at a press', () => {
    const html = draw({ items: [item('box'), item('lamp')], kinds: [NOTE] })
    expect(html).toMatch(/<button type="button" class="map-ghost" aria-haspopup="dialog" aria-expanded="false" style="left:\d+px;top:\d+px;width:264px;height:288px" title="New item \(N\)"><span class="map-ghost-plus" aria-hidden="true">\+<\/span>New item<\/button>/)
    expect(html.indexOf('data-item="lamp"')).toBeLessThan(html.indexOf('class="map-ghost"'))
    expect(html).not.toContain('Id of the new item')
  })

  test('the ghost card comes after the side column and before the links’ tags, as the Tab key takes them', () => {
    const html = draw({ items: [item('alone'), item('lamp'), item('box')], brief: briefOf([], [LINK]), kinds: [NOTE] })
    const order = ['data-item="alone"', 'class="map-ghost"', 'data-link="box-lamp"'].map((words) => html.indexOf(words))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(0)
  })

  test('with only kinds to ask Claude for, the ghost card stays and the page does not offer to add one yourself', () => {
    const html = draw({ kinds: [{ ...NOTE, how: 'claude' }] })
    expect(html).toContain('class="map-ghost"')
    expect(read(html)).toContain('No items yet. Ask Claude in the chat to make what you need.')
  })

  test('with no kind that can be made there is no way to ask for one, and a refusal is said', () => {
    expect(draw()).not.toContain('New item')
    expect(draw({ problem: 'The id "todo" is taken.' })).toContain('role="alert"')
  })

  test('the foot has no "Assembly" button: the bar has the way to it', () => {
    expect(draw()).not.toContain('Assembly')
    expect(draw({ items: [item('todo')] })).not.toMatch(/<button[^>]*>Assembly<\/button>/)
  })
})

describe('a reference on the Map', () => {
  const tags = (html: string): string[] => [...html.matchAll(/<span class="molda-chip molda-chip-reference"[^>]*>(.*?)<\/span>/g)].map((m) => m[1]!)

  test('carries a "Reference" tag beside its kind, and an item that is not one carries none', () => {
    const html = draw({ items: [item('todo'), item('rig', { reference: true })] })
    expect(tags(html)).toEqual(['Reference'])
    expect(read(html)).toContain('rig Note Reference Entries 0 Ready')
    expect(read(html)).toContain('todo Note Entries 0 Ready')
  })

  test('says in its title what a reference is', () => {
    expect(draw({ items: [item('rig', { reference: true })] })).toContain('title="A reference: it exists and is not made here"')
  })

  test('is a card like any other: it builds, and says how it stands', () => {
    const html = draw({ items: [item('rig', { reference: true, state: 'folder-missing', problem: 'The folder rig is not there.' })] })
    expect(read(html)).toContain('rig Note Reference Entries 0 Folder missing')
    expect(read(html)).toContain('The folder rig is not there.')
  })
})

describe('the kind chip of a tag', () => {
  const owner = { name: 'Example', icon: { id: 'example', stamp: 1, light: 'a.svg', small: { light: 's.svg' } } }
  const chip = (over: Partial<ItemState>): string => /<span class="molda-chip">(.*?<\/span>|.*?)(?=<\/div>)/.exec(draw({ items: [item('todo', over)] }))![0]

  test('has its toolkit’s small logo, which carries the toolkit’s name, since the chip says the kind', () => {
    const markup = chip({ owner })
    expect(markup).toMatch(/<img class="toolkit-logo" alt="Example" title="Example" [^>]*src="molda-toolkit:\/\/example\/s\.svg\?v=1"[^>]*\/>Note<\/span>$/)
  })

  test('of a toolkit with no icon has its initial, under its name', () => {
    expect(chip({ owner: { name: 'Example' } })).toMatch(/<span class="toolkit-logo toolkit-logo-neutral" data-initial="E" role="img" aria-label="Example"[^>]*><\/span>Note<\/span>$/)
  })

  test('of an item with no owner told goes by the toolkit’s id, and says no more in words', () => {
    expect(chip({})).toContain('aria-label="example"')
    expect(read(draw({ items: [item('todo')] }))).toContain('todo Note Entries 0 Ready')
  })
})

describe("an item's tag: its picture, its facts and its state line", () => {
  // A picture that is asked for and is not there is an error in the window's log, so none is asked for unless told of.
  test("the picture is the one main has told of, by its version, and the toolkit's logo while it has told of none", () => {
    const builds = { box: { item: 'box', status: 'ok' as const, number: 7, seconds: 1, stale: false } }
    const [box, lamp] = tags(draw({ items: [item('box'), item('lamp')], builds, pictures: { lamp: 'v 2' } }))
    expect(lamp).toContain('src="molda-project://p1/pictures/lamp.png?v=v%202"')
    expect(box).not.toContain('pictures/')
    expect(box).toMatch(/<div class="map-pic"><span class="toolkit-logo/)
  })

  test('the facts are the last build, and how many entries apply, its links’ among them, in the button that opens them', () => {
    const entries = [entry(1), entry(2, { scope: { on: 'link', link: 'box-lamp' } }), entry(3, { scope: { on: 'project' } }), entry(4, { scope: { on: 'item', item: 'lamp' } })]
    const [box, lamp] = tagsOf(draw({ items: [item('box'), item('lamp')], builds: { box: { item: 'box', status: 'ok', number: 12, seconds: 3, stale: false } }, brief: briefOf(entries, [LINK]) }), 'box', 'lamp')
    expect(read(box!)).toContain('Last build #12 ok, 3 s')
    expect(box).toMatch(/<button[^>]*aria-label="2 entries apply to box"[^>]*>2<\/button>/)
    expect(lamp).toMatch(/<button[^>]*aria-label="2 entries apply to lamp"[^>]*>2<\/button>/)
    expect(read(lamp!)).not.toContain('Last build')
  })

  test('with a question waiting, the state line counts them and says they wait for the person', () => {
    const entries = [asked(1), asked(2, { scope: { on: 'link', link: 'box-lamp' } }), asked(3, { question: { options: ['Yes', 'No'], multi: false, state: 'dropped' } })]
    const [box, lamp] = tagsOf(draw({ items: [item('box'), item('lamp')], brief: briefOf(entries, [LINK]) }), 'box', 'lamp')
    expect(box).toContain('<span class="map-state" data-tone="wait">2 questions</span>')
    expect(box).toMatch(/<small[^>]*>Waiting for you<\/small>/)
    expect(lamp).toContain('<span class="map-state" data-tone="wait">1 question</span>')
    expect(box).not.toContain('>Ready<')
  })

  test('one that is not ready says so beside what waits', () => {
    const [box] = tags(draw({ items: [item('box', { state: 'toolkit-off' })], brief: briefOf([asked(1)]) }))
    expect(read(box!)).toContain('Toolkit off')
    expect(read(box!)).toContain('1 question')
  })
})

describe('the top of the Map, and its links', () => {
  test('is the line of the words alone: nothing of what waits is listed there, and nothing opens', () => {
    const entries = [asked(1), asked(2, { scope: { on: 'link', link: 'box-lamp' } })]
    const html = draw({ items: [item('box'), item('lamp')], brief: briefOf(entries, [LINK]) })
    expect(read(html)).toContain('Your words, for the whole project')
    const head = html.slice(html.indexOf('<div class="map-top"'), html.indexOf('<div class="map-surface'))
    expect(head).toContain('class="map-words"')
    expect(head).not.toMatch(/aria-expanded|<form|<textarea|aria-label="Waiting for you"|entry 2/)
    expect(read(head)).toContain('2 waiting for you')
  })

  // Review Focus 5.
  test('of hundreds that wait counts them all in the line’s button', () => {
    const html = draw({ items: [item('box')], brief: briefOf(Array.from({ length: 120 }, (_, i) => asked(i + 1))) })
    expect(read(html)).toContain('120 waiting for you')
    expect(html).not.toContain('data-entry=')
  })

  test('has a tag for each link, and on each card a handle to make one from once there are two items', () => {
    const html = draw({ items: [item('box'), item('lamp')], brief: briefOf([], [LINK]) })
    expect(html).toContain('data-link="box-lamp"')
    expect(html).toMatch(/<button type="button" class="map-handle" tabindex="-1" aria-label="Link box to another item"/)
    expect(draw({ items: [item('box')] })).not.toContain('map-handle')
  })

  test('each link’s tag has its menu too, which the Tab key passes over, and a handle says that L lists every item', () => {
    const html = draw({ items: [item('box'), item('lamp')], brief: briefOf([], [LINK]) })
    expect(html).toMatch(/<button type="button" class="map-menu map-link-menu" tabindex="-1" aria-haspopup="menu" aria-expanded="false" aria-label="Menu of box [^"]+ lamp"/)
    expect(html).toContain('title="Drag onto an item in sight to link box to it. L lists them all."')
  })

  test('each card has its menu, which the Tab key passes over: Shift+F10 opens it', () => {
    expect(draw({ items: [item('box')] })).toMatch(/<button type="button" class="map-menu" tabindex="-1" aria-haspopup="menu" aria-expanded="false" aria-label="Menu of box"/)
  })

  // Review Focus 1.
  test('has the tag of a link whose item is gone, which says so', () => {
    const gone: LinkState = { ...LINK, state: 'item-missing', problem: 'lamp is not in this project' }
    const html = draw({ items: [item('box')], brief: briefOf([], [gone]) })
    expect(html).toContain('data-link="box-lamp"')
    expect(read(html)).toContain('lamp is not in this project')
  })
})

describe('a project with no items', () => {
  test('says what to do next in words, over a board with the ghost card alone', () => {
    const html = draw({ kinds: [NOTE] })
    const words = read(html)
    expect(words).toContain('No items yet. Ask Claude in the chat to make what you need, or add an item yourself.')
    expect(words.indexOf('Ask Claude in the chat')).toBeLessThan(words.indexOf('New item'))
    expect(html).toContain('class="map-ghost"')
  })

  test('with no kind to be made, says only to ask in the chat, and there is no board', () => {
    expect(read(draw())).toContain('No items yet. Ask Claude in the chat to make what you need.')
    expect(draw()).not.toContain('map-board')
  })
})
