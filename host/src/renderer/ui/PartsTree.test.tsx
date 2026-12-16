import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test } from 'vitest'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import type { ScenePart } from '../scene/parts'
import { onlyShown } from '../state/onlyShown'
import { pointed } from '../state/pointed'
import { partsView } from '../state/partsView'
import { PartsTree, showAll } from './PartsTree'

beforeEach(() => {
  partsView.reset()
  onlyShown.reset()
  pointed.reset()
})

const part = (ref: string, over: Partial<ScenePart> = {}): ScenePart => ({ ref, item: ref.split('/')[0]!, name: ref.split('/')[1]!, above: [], covered: false, ...over })

interface Drawn {
  hidden?: Record<string, string[]>
  selected?: string[]
}

function draw(parts: ScenePart[], { hidden = {}, selected = [] }: Drawn = {}): string {
  const controls = Object.fromEntries(Object.entries(hidden).map(([id, list]) => [id, { clip: null, offsets: {}, hidden: list }]))
  return renderToStaticMarkup(<PartsTree projectId="p1" scene="todo" parts={parts} controls={controls} selected={selected} onHidden={() => {}} onSelect={() => {}} onFrame={() => {}} />)
}

const placed = (id: string, over: Partial<ItemState> = {}): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...over })

/** The tree as the Assembly has it. */
function drawAssembly(parts: ScenePart[], items: ItemState[], { hidden = {}, selected = [], switched = new Map() }: Drawn & { switched?: Map<string, boolean> } = {}): string {
  const controls = Object.fromEntries(Object.entries(hidden).map(([id, list]) => [id, { clip: null, offsets: {}, hidden: list }]))
  return renderToStaticMarkup(
    <PartsTree projectId="p1" scene="assembly" assembly={{ items, switched }} parts={parts} controls={controls} selected={selected} onHidden={() => {}} onSelect={() => {}} onFrame={() => {}} />
  )
}

/** The tag of the control with this name. */
const control = (html: string, name: string): string | undefined => new RegExp(`<(?:button|input)[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0]
/** The whole row of a part, or of an item. */
const row = (html: string, ref: string): string => new RegExp(`<div class="parts-row"[^>]*data-(?:ref|item)="${ref}".*?</div>`).exec(html)![0]

const LID = [part('todo/lid'), part('todo/knob', { above: ['todo/lid'], parent: 'todo/lid', colour: '#ff0000' }), part('todo/base', { colour: '#0000ff' })]

describe('the list of parts of an item drawn as an alternate', () => {
  const alternate = { item: 'todo', label: 'As printed', onBack: () => {} }
  const html = (): string =>
    renderToStaticMarkup(<PartsTree projectId="p1" scene="todo" alternate={alternate} parts={[]} controls={{}} selected={[]} onHidden={() => {}} onSelect={() => {}} onFrame={() => {}} />)

  test('says only which is drawn, with the way back to the main content', () => {
    expect(html()).toMatch(/^<div class="parts-list">/)
    expect(plainText(html())).toContain('Showing As printed:')
    expect(html()).toContain('back to todo</button>')
    expect(html()).not.toContain('parts-row')
    expect(html()).not.toContain('Show all')
  })
})

describe('the list of parts', () => {
  test('is its rows alone, with no press or box of its own, and is not there where a scene has no named parts', () => {
    expect(draw([part('todo/body')])).toMatch(/^<div class="parts-list">/)
    expect(draw([part('todo/body')])).not.toContain('aria-expanded')
    expect(draw([])).toBe('')
    expect(draw([part('todo/body', { covered: true })])).toBe('')
  })

  test("has in a part's row its colour, its name to press, its opacity, a way to show it only and a switch that shows it", () => {
    const html = row(draw([part('todo/base', { colour: '#0000ff' })]), 'todo/base')
    expect(html).toMatch(/<span class="parts-swatch" style="background:#0000ff" aria-hidden="true">/)
    expect(control(html, 'Select base')).toContain('aria-pressed="false"')
    expect(control(html, 'Opacity of base')).toMatch(/type="range".*min="0.1" max="1" step="0.05".*value="1"/)
    expect(control(html, 'Show only base')).toBeDefined()
    expect(control(html, 'Show base')).toMatch(/type="checkbox" role="switch".*checked=""/)
  })

  test('says what a part is hidden by, and has the opacity chosen for it', () => {
    partsView.setOpacity('p1', 'todo/base', 0.35)
    const html = draw(LID, { hidden: { todo: ['todo/base'] } })
    expect(control(html, 'Show base')).not.toContain('checked')
    expect(row(html, 'todo/base')).toContain('data-hidden="true"')
    expect(control(html, 'Opacity of base')).toContain('value="0.35"')
    expect(control(html, 'Opacity of base')).toContain('data-set="true"')
  })

  test('has what is within a part under it, which is then a group: it folds, and has no opacity of its own', () => {
    const html = draw(LID)
    const lid = row(html, 'todo/lid')
    expect(control(lid, 'Fold lid')).toContain('aria-expanded="true"')
    expect(control(lid, 'Show only lid')).toBeDefined()
    expect(control(lid, 'Show lid')).toBeDefined()
    expect(lid).not.toContain('type="range"')
    expect(html).toMatch(/data-ref="todo\/lid".*<ul>.*data-ref="todo\/knob".*<\/ul>.*data-ref="todo\/base"/)
    expect(control(row(html, 'todo/base'), 'Fold base')).toBeUndefined()
    partsView.setFolded('p1', 'todo/lid', true)
    const folded = draw(LID)
    expect(control(folded, 'Unfold lid')).toContain('aria-expanded="false"')
    expect(folded).not.toContain('data-ref="todo/knob"')
    expect(folded).toContain('data-ref="todo/base"')
  })

  test('lights the row of what is selected, of a face or an edge of it too', () => {
    const html = draw(LID, { selected: ['todo/base', 'todo/knob/F3'] })
    expect(row(html, 'todo/base')).toContain('data-selected="true"')
    expect(control(html, 'Select base')).toContain('aria-pressed="true"')
    expect(row(html, 'todo/knob')).toContain('data-selected="true"')
    expect(control(html, 'Select knob')).toContain('aria-pressed="false"')
    expect(row(html, 'todo/lid')).not.toContain('data-selected')
  })

  test('with more than one item, names each part by its ref, under its item', () => {
    const html = draw([part('todo/body'), part('ideas/body'), part('under/body', { covered: true })])
    expect(control(html, 'Show todo/body')).toBeDefined()
    expect(control(html, 'Show only ideas/body')).toBeDefined()
    expect(html).toContain('>ideas</h4>')
    // What a follower covers is not drawn, so it has no row.
    expect(html).not.toContain('under/body')
  })

  test('in the Assembly has each item as a group over its parts, which are named by their refs', () => {
    const html = drawAssembly([part('bracket/body'), part('lid/body')], [placed('bracket'), placed('lid')], { selected: ['lid'] })
    expect(html).toMatch(/data-item="bracket".*data-ref="bracket\/body".*data-item="lid".*data-ref="lid\/body"/)
    expect(control(html, 'Show bracket/body')).toBeDefined()
    expect(control(html, 'Fold bracket')).toBeDefined()
    expect(control(html, 'Draw bracket')).toContain('checked=""')
    expect(control(html, 'Select lid')).toContain('aria-pressed="true"')
    expect(row(html, 'lid')).toContain('data-selected="true"')
    expect(row(html, 'bracket')).not.toContain('data-selected')
    // The items are the groups: there is no heading for each beside them.
    expect(html).not.toContain('<h4')
  })

  test('in the Assembly folds an item with all under it, and lights its row then for a part of it that is selected', () => {
    partsView.setFolded('p1', 'bracket', true)
    const html = drawAssembly([part('bracket/body')], [placed('bracket'), placed('s1', { placedWith: 'bracket' })], { selected: ['bracket/body'] })
    expect(control(html, 'Unfold bracket')).toBeDefined()
    expect(html).not.toContain('data-ref="bracket/body"')
    expect(html).not.toContain('data-item="s1"')
    expect(row(html, 'bracket')).toContain('data-selected="true"')
  })

  test('in the Assembly has an item with no parts read as a row with nothing to fold, and one switched off has its parts no more', () => {
    const html = drawAssembly([part('bracket/body')], [placed('bracket'), placed('lid')], { switched: new Map([['lid', false]]) })
    expect(control(html, 'Fold lid')).toBeUndefined()
    expect(control(html, 'Draw lid')).not.toContain('checked')
    expect(row(html, 'lid')).toContain('data-hidden="true"')
    // The tree is there with nothing read yet, and with nothing drawn.
    expect(control(drawAssembly([], [placed('lid')]), 'Draw lid')).toBeDefined()
  })

  test('in the Assembly offers to show all while a part is hidden or an item is not as the Assembly begins', () => {
    const items = [placed('bracket'), placed('s1', { placedWith: 'bracket' })]
    expect(plainText(drawAssembly([part('bracket/body')], items))).not.toContain('Show all')
    expect(plainText(drawAssembly([part('bracket/body')], items, { hidden: { bracket: ['bracket/body'] } }))).toContain('Show all')
    expect(plainText(drawAssembly([], items, { switched: new Map([['bracket', false]]) }))).toContain('Show all')
    // A follower switched on is more drawn than at first, and nothing is left out to show.
    expect(plainText(drawAssembly([], items, { switched: new Map([['s1', true]]) }))).not.toContain('Show all')
  })

  test('in the Assembly gives a reference a switch that begins off, with no Show all for it, and one switched on is drawn', () => {
    const items = [placed('bracket'), placed('rig', { reference: true })]
    const html = drawAssembly([part('bracket/body')], items)
    expect(control(html, 'Draw rig')).not.toContain('checked')
    expect(control(html, 'Draw bracket')).toContain('checked')
    expect(plainText(html)).not.toContain('Show all')
    expect(control(drawAssembly([part('bracket/body')], items, { switched: new Map([['rig', true]]) }), 'Draw rig')).toContain('checked')
  })

  test('offers to show all only while something of it is hidden', () => {
    expect(plainText(draw(LID))).not.toContain('Show all')
    expect(plainText(draw(LID, { hidden: { todo: ['todo/knob'] } }))).toContain('Show all')
    // What a toolkit hides that is no part of the list is not its to show.
    expect(plainText(draw(LID, { hidden: { todo: ['todo/screw'] } }))).not.toContain('Show all')
  })
})

describe('show only, as a toggle', () => {
  test('is off at first, and says it shows that only', () => {
    const html = draw(LID)
    expect(control(html, 'Show only base')).toContain('aria-pressed="false"')
    expect(control(html, 'Show only base')).toContain('title="Show only this"')
  })

  test("is lit on the row shown alone, in the scene it was pressed in only, and says it goes back", () => {
    onlyShown.toggle('p1', { scene: 'todo', ref: 'todo/base', name: 'base' }, () => {})
    const html = draw(LID)
    expect(control(html, 'Show only base')).toContain('aria-pressed="true"')
    expect(control(html, 'Show only base')).toContain('title="Show what was shown before"')
    expect(control(html, 'Show only lid')).toContain('aria-pressed="false"')
    expect(control(drawAssembly([part('todo/base')], [placed('todo')]), 'Show only todo/base')).toContain('aria-pressed="false"')
  })

  test("is an item's in the Assembly too", () => {
    onlyShown.toggle('p1', { scene: 'assembly', ref: 'lid', name: 'lid' }, () => {})
    const html = drawAssembly([], [placed('bracket'), placed('lid')])
    expect(control(html, 'Draw lid only')).toContain('aria-pressed="true"')
    expect(control(html, 'Draw bracket only')).toContain('aria-pressed="false"')
  })
})

describe('Show all', () => {
  test('ends Show only where that left nothing out, so that its chip is never a press that does nothing', () => {
    // The one item of the Assembly, or the one part of an item: shown alone, nothing is drawn otherwise.
    const told: unknown[] = []
    onlyShown.toggle('p1', { scene: 'assembly', ref: 'lid', name: 'lid' }, () => {})
    showAll('p1', [part('lid/top')], () => [], { items: [placed('lid')], switched: new Map([['lid', true]]) }, (hidden) => told.push(hidden))
    expect(onlyShown.of('p1')).toBeNull()
    onlyShown.toggle('p1', { scene: 'lid', ref: 'lid/top', name: 'top' }, () => {})
    showAll('p1', [part('lid/top')], () => [], undefined, (hidden) => told.push(hidden))
    expect(onlyShown.of('p1')).toBeNull()
    expect(told).toEqual([])
  })
})

describe('what is pointed at', () => {
  test("lights the row of the part the pointer is over in the view, and a folded row for what is within it", () => {
    pointed.set({ projectId: 'p1', scene: 'todo', ref: 'todo/knob', from: 'scene' })
    let html = draw(LID)
    expect(row(html, 'todo/knob')).toContain('data-pointed="true"')
    expect(row(html, 'todo/lid')).not.toContain('data-pointed')
    partsView.setFolded('p1', 'todo/lid', true)
    html = draw(LID)
    expect(row(html, 'todo/lid')).toContain('data-pointed="true"')
  })

  test("of another scene lights nothing, and in the Assembly a folded item's row stands for its parts", () => {
    pointed.set({ projectId: 'p1', scene: 'assembly', ref: 'todo/base', from: 'scene' })
    expect(draw(LID)).not.toContain('data-pointed')
    partsView.setFolded('p1', 'todo', true)
    expect(row(drawAssembly(LID, [placed('todo')]), 'todo')).toContain('data-pointed="true"')
  })
})
