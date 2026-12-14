import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import { partsFoldKey } from '../../shared/columns'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import type { ScenePart } from '../scene/parts'
import { columnsStore } from '../state/columns'
import { sceneParts } from '../state/sceneParts'
import { ItemPage } from './ItemPage'

const item = (over: Partial<ItemState> = {}): ItemState => ({
  id: 'todo', toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready',
  views: [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }], ...over
})
const draw = (over: Partial<ItemState> = {}, view: string | null = null): string =>
  renderToStaticMarkup(<ItemPage item={item(over)} view={view} onView={() => {}} onMap={() => {}} />)

describe("an item's page", () => {
  test("has the item's views as tabs, the first one on show", () => {
    const html = draw()
    expect(html).toContain('aria-label="Item todo"')
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>3D</)
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*>Text</)
    expect(html).toContain('role="tabpanel"')
    expect(plainText(html)).toContain('Back to the map')
    expect(html).toContain('class="molda-tabs item-tabs"')
    expect(plainText(html)).toContain('Note')
  })

  test('has the column of what applies to the item, which says that nothing does yet', () => {
    for (const html of [draw(), draw({ views: [] }), draw({ state: 'toolkit-off', problem: 'Example is switched off in this project.' })]) {
      expect(html).toMatch(/<aside class="applies" aria-label="Applies to /)
      expect(plainText(html)).toMatch(/Nothing applies to \S+ yet\./)
    }
  })

  test('shows the view it is told to, and the first when the item has no such view', () => {
    expect(draw({}, 'text')).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Text</)
    expect(draw({}, 'gone')).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>3D</)
  })

  test('of an item with no view says why it is empty', () => {
    const gone = draw({ state: 'toolkit-missing', problem: 'The toolkit "example" is not here.', views: [] })
    expect(plainText(gone)).toContain('The toolkit &quot;example&quot; is not here.')
    expect(gone).not.toContain('role="tab"')
    expect(plainText(draw({ views: [] }))).toContain('This item has no views.')
  })

  test("draws the app's own 3D view as a scene of this item alone, with how to move in it", () => {
    const html = draw()
    expect(html).toContain('data-scene="item todo"')
    expect(plainText(html)).toContain('Drag turns, right drag pans, scroll zooms')
    expect(draw({ views: [{ id: 'text', name: 'Text' }] })).not.toContain('data-scene')
  })
})

describe('the tools of a view', () => {
  const head = (html: string): string => html.slice(html.indexOf('class="item-page-head"'), html.indexOf('class="item-page-body"'))

  test('are in a bar on the view, in the scene and in a view of a toolkit alike, and not in the head over it', () => {
    for (const view of ['scene', 'text']) {
      const html = draw({}, view)
      expect(head(html)).not.toContain('view-tool')
      // The bar is within what holds the view, which it lies over.
      expect(html).toMatch(new RegExp(`<div class="view-stage"[^>]*><div (?:(?!view-tools).)*data-view="${view}".*<div class="view-tools" role="toolbar" aria-label="Tools of the view"`))
    }
  })

  test('are not there over a view of an item that draws nothing: nothing can be picked or pinned', () => {
    const html = draw({ drawsNothing: true, frame: null, views: [{ id: 'sum', name: 'Sum' }] })
    expect(html).toContain('data-view="sum"')
    for (const none of ['view-tools', 'view-tool', 'role="toolbar"', 'aria-label="Pin"', 'aria-label="Keys"']) expect(html).not.toContain(none)
  })

  test('are not there with no view to use them on', () => {
    expect(draw({ views: [] })).not.toContain('view-tools')
  })
})

describe("an item's panels", () => {
  const panels = [{ id: 'lines', name: 'Lines' }, { id: 'words', name: 'Words' }]

  test('stand in a column beside the view, all at once, each in a box with its name', () => {
    for (const view of ['scene', 'text']) {
      const html = draw({ panels }, view)
      expect(html).toContain('aria-label="Panels"')
      // Each box is a tag.
      for (const [id, name] of [['lines', 'Lines'], ['words', 'Words']]) {
        // The name is the button that folds it, open until the person presses it.
        expect(html).toMatch(new RegExp(`<section class="molda-tag item-panel" aria-label="${name}" data-panel="${id}"><h3 class="item-panel-name"><button type="button" aria-expanded="true" title="Fold ${name}"><svg(?:(?!</svg>).)*</svg><span>${name}</span></button></h3><div class="item-panel-body selectable"></div></section>`))
      }
      // The view is still the one thing a tab shows.
      expect(html.match(/role="tabpanel"/g)).toHaveLength(1)
    }
  })

  test('a folded one is not shown, and the person is told nothing else of it: its element is still there for the view', () => {
    columnsStore.setState({ foldedPanels: ['example/note/lines'] })
    const html = draw({ panels })
    expect(html).toMatch(/aria-expanded="false" title="Open Lines">(?:(?!<\/section>).)*<div class="item-panel-body selectable" hidden=""><\/div>/)
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
    columnsStore.setState({ foldedPanels: [] })
  })

  test('have a handle on the column, with the width it has and the least and greatest of it', () => {
    expect(draw({ panels })).toMatch(/<div class="column-resizer panels-resizer" role="separator" aria-orientation="vertical" aria-label="Panels width" aria-valuenow="236" aria-valuemin="180" aria-valuemax="480"/)
    expect(draw({ panels })).toContain('style="--panels-width:236px"')
    columnsStore.setState({ panelsWidth: 320 })
    expect(draw({ panels })).toContain('style="--panels-width:320px"')
    columnsStore.setState({ panelsWidth: null })
  })

  test('are there with no view too, and not for a kind that has none', () => {
    expect(draw({ views: [], panels })).toContain('data-panel="lines"')
    expect(draw()).not.toContain('aria-label="Panels"')
    expect(draw({ panels: [] })).not.toContain('aria-label="Panels"')
  })

  test('are not drawn for an item that is not ready, whose view already says why', () => {
    expect(draw({ panels, state: 'toolkit-off', problem: 'Example is switched off in this project.' })).not.toContain('aria-label="Panels"')
  })
})

describe("the app's own panel of parts", () => {
  const part = (ref: string, covered = false): ScenePart => ({ ref, item: 'todo', name: ref.split('/')[1]!, above: [], covered })
  /** The scene of the item says what it has read. */
  const read = (...parts: ScenePart[]): void => void sceneParts.show('todo', { parts, frame: () => {} })
  const names = (html: string): string[] => [...html.matchAll(/class="molda-tag item-panel" aria-label="([^"]*)"/g)].map((found) => found[1]!)
  const lines = [{ id: 'lines', name: 'Lines' }]

  beforeEach(() => {
    sceneParts.reset()
    columnsStore.setState({ foldedPanels: [] })
  })
  afterAll(() => {
    sceneParts.reset()
    columnsStore.setState({ foldedPanels: [] })
  })

  test("is the first of the column, named Parts, above the toolkit's panels, and open at first", () => {
    read(part('todo/body'))
    const html = draw({ panels: lines })
    expect(names(html)).toEqual(['Parts', 'Lines'])
    expect(html).toMatch(/<section class="molda-tag item-panel" aria-label="Parts" data-panel=":parts"><h3 class="item-panel-name"><button type="button" aria-expanded="true" aria-keyshortcuts="L" title="Fold Parts \(L\)">(?:(?!<\/section>).)*<div class="item-panel-body"><div class="parts-list">/)
    expect(html).toContain('aria-label="Show body"')
    // No card over the view, and no press beside Fit.
    expect(html).not.toMatch(/>Parts<\/button>/)
  })

  test("says its key on the press that folds it, and no toolkit's panel has one", () => {
    read(part('todo/body'))
    const html = draw({ panels: lines })
    expect(html).toMatch(/<button type="button" aria-expanded="true" aria-keyshortcuts="L" title="Fold Parts \(L\)">/)
    expect([...html.matchAll(/aria-keyshortcuts="L"/g)]).toHaveLength(1)
  })

  test("is the column's one panel where the kind has none of its own", () => {
    read(part('todo/body'))
    const html = draw()
    expect(names(html)).toEqual(['Parts'])
    expect(html).toContain('aria-label="Panels width"')
  })

  test('is there for a scene on an alternate, which has no parts, and says only which it is, with the way back', () => {
    sceneParts.show('todo', { parts: [], frame: () => {}, alternate: { item: 'todo', label: 'As printed', onBack: () => {} } })
    const html = draw()
    expect(names(html)).toEqual(['Parts'])
    expect(html).toContain('<p class="parts-alternate">')
    expect(html).toContain('back to todo</button>')
    expect(html).not.toContain('parts-row')
    expect(names(draw({}, 'text'))).toEqual([])
  })

  test('is not there where the scene has no named part to list, or is not the view on show', () => {
    expect(draw()).not.toContain('aria-label="Panels"')
    read(part('todo/body', true))
    expect(draw()).not.toContain('aria-label="Panels"')
    read(part('todo/body'))
    expect(names(draw({ panels: lines }, 'text'))).toEqual(['Lines'])
    expect(names(draw({ panels: lines, state: 'toolkit-off', problem: 'Example is switched off in this project.' }))).toEqual([])
  })

  test('is folded for every item of the kind, by a key of its own', () => {
    read(part('todo/body'))
    columnsStore.setState({ foldedPanels: [partsFoldKey({ toolkit: 'example', kind: 'note' })] })
    expect(draw()).toMatch(/aria-expanded="false" aria-keyshortcuts="L" title="Open Parts \(L\)">(?:(?!<\/section>).)*<div class="item-panel-body" hidden="">/)
  })

  test("keeps its place and its name before a toolkit's panel called parts, which is there under its own, folded by its own key", () => {
    read(part('todo/body'))
    const theirs = [{ id: 'parts', name: 'Bought parts' }]
    columnsStore.setState({ foldedPanels: ['example/note/parts'] })
    const html = draw({ panels: theirs })
    expect(names(html)).toEqual(['Parts', 'Bought parts'])
    expect(html).toMatch(/aria-label="Parts" data-panel=":parts"><h3 class="item-panel-name"><button type="button" aria-expanded="true" aria-keyshortcuts="L"/)
    expect(html).toMatch(/aria-label="Bought parts" data-panel="parts"><h3 class="item-panel-name"><button type="button" aria-expanded="false"/)
  })
})
