import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import type { Builds } from '../state/builds'
import { assemblyExplode } from '../state/assemblyExplode'
import { assemblySwitches } from '../state/assemblySwitches'
import { columnsStore, columnActions } from '../state/columns'
import { partsView } from '../state/partsView'
import { actions } from '../state/store'
import { assemblyOf, AssemblyPage } from './AssemblyPage'
import { ITEMS_FOLD_KEY } from '../../shared/columns'

beforeEach(() => {
  assemblyExplode.reset()
  assemblySwitches.reset()
  partsView.reset()
  columnActions.reset()
  columnsStore.setState({ foldedPanels: [], panelsWidth: null })
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
})

const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...over })
const built = (id: string, over: Partial<BuildState> = {}): BuildState => ({ item: id, status: 'ok', number: 1, stale: false, ...over })
const draw = (items: ItemState[], builds: Builds = {}): string =>
  renderToStaticMarkup(<AssemblyPage items={items} builds={builds} onPlace={() => {}} onMap={() => {}} />)

describe('the Assembly', () => {
  test('is a scene of the placed items, with how to move in it', () => {
    const html = draw([item('todo'), item('ideas')])
    expect(html).toContain('aria-label="Assembly"')
    expect(html).toContain('data-scene="assembly"')
    expect(plainText(html)).toContain('Drag turns, right drag pans, scroll zooms')
    expect(plainText(html)).toContain('Back to the map')
    expect(plainText(html)).not.toContain('Not placed yet')
    // What applies is said of an item, on its page.
    expect(html).not.toContain('class="applies"')
  })

  test('has the bar of tools on its scene, and none where it draws nothing', () => {
    expect(draw([item('todo')])).toMatch(/<div class="view-stage"[^>]*><div class="item-view item-scene">.*<div class="view-tools" role="toolbar" aria-label="Tools of the view".*aria-label="Pin"/)
    expect(draw([item('lid', { frame: null })])).not.toContain('view-tool')
  })

  test('has an Explode switch in its bar, off at first and with no amount until it is on, for the run and for none else', () => {
    const list = [item('todo'), item('ideas')]
    const off = draw(list)
    expect(off).toMatch(/<button[^>]*data-tool="explode"[^>]*aria-label="Explode"[^>]*aria-pressed="false"/)
    expect(off).not.toContain('aria-label="Explode amount"')
    assemblyExplode.set('p1', { on: true, amount: 0.25 })
    const on = draw(list)
    expect(on).toMatch(/<button[^>]*data-tool="explode"[^>]*aria-pressed="true"/)
    expect(on).toMatch(/<input type="range" aria-label="Explode amount"[^>]*value="0.25"/)
    expect(plainText(on)).toContain('25 %')
    // It is no scene control of an item: nothing says so over the view.
    expect(on).not.toContain('aria-label="Scene controls"')
    // An item's own page has no such switch.
    expect(draw([item('lid', { frame: null })])).not.toContain('data-tool="explode"')
  })

  test('draws the placed items alone', () => {
    const items = [item('todo'), item('lid', { frame: null }), item('ideas')]
    expect(assemblyOf(items).placed.map((one) => one.id)).toEqual(['todo', 'ideas'])
    expect(assemblyOf(items).unplaced.map((one) => one.id)).toEqual(['lid'])
  })

  test('lists those not placed yet, each with a Place button of its own', () => {
    const html = draw([item('todo'), item('lid', { frame: null }), item('ctl', { frame: null, kindName: 'Board' })])
    expect(html).toContain('aria-label="Not placed yet"')
    expect(plainText(html)).toContain('Not placed yet')
    expect(html).toContain('aria-label="Place lid"')
    expect(html).toContain('aria-label="Place ctl"')
    expect(html).not.toContain('aria-label="Place todo"')
    expect(html).toContain('data-scene="assembly"')
  })

  test('lists an item that stands on another under it, with a switch that is off at first, and does not draw it', () => {
    const list = [item('bracket'), item('s1', { placedWith: 'bracket' }), item('s2', { placedWith: 'bracket' })]
    expect(assemblyOf(list).placed.map((one) => one.id)).toEqual(['bracket'])
    const html = draw(list)
    expect(html).toContain('aria-label="What is drawn"')
    expect(plainText(html)).toContain('On bracket')
    expect(html).toContain('aria-label="Draw s1"/>')
    expect(html).toContain('aria-label="Draw s2"/>')
    // The part it stands on is on; they are off.
    expect(html.match(/checked=""/g)).toHaveLength(1)
    // One list for each item that is stood on.
    expect(html.match(/On /g)).toHaveLength(1)
  })

  test("has them as a tree in the one panel of its left column, 'Items', open at first", () => {
    const html = draw([item('bracket'), item('lid'), item('s1', { placedWith: 'bracket' })])
    // The column comes before the view, and holds that panel alone.
    expect(html).toMatch(/<div class="item-page-body"><aside class="item-panels" aria-label="Panels".*<\/aside><div class="view-stage"/)
    expect([...html.matchAll(/class="molda-tag item-panel"/g)]).toHaveLength(1)
    expect(html).toMatch(/<section class="molda-tag item-panel" aria-label="Items" data-panel=":items"><h3 class="item-panel-name"><button type="button" aria-expanded="true" aria-keyshortcuts="L" title="Fold Items \(L\)">/)
    expect(html).toMatch(/<div class="item-panel-body"><div class="parts-list"><section aria-label="What is drawn">/)
    // No card over the view, and no press beside Fit.
    expect(html).not.toMatch(/>Parts<\/button>/)
    expect(html).not.toContain('class="followers"')
    // What stands on another is under it, before the next.
    expect(html).toMatch(/data-item="bracket".*On .*bracket.*data-item="s1".*data-item="lid"/)
  })

  test("keeps that panel folded for this computer, with the handle of the column's width, which an item's page has too", () => {
    columnsStore.setState({ foldedPanels: [ITEMS_FOLD_KEY], panelsWidth: 320 })
    const html = draw([item('bracket')])
    expect(html).toMatch(/aria-expanded="false" aria-keyshortcuts="L" title="Open Items \(L\)">(?:(?!<\/section>).)*<div class="item-panel-body" hidden="">/)
    expect(html).toContain('style="--panels-width:320px"')
    expect(html).toMatch(/role="separator" aria-orientation="vertical" aria-label="Panels width" aria-valuenow="320"/)
  })

  test('has no column where there is nothing to list', () => {
    expect(draw([item('lid', { frame: null })])).not.toContain('aria-label="Panels"')
  })

  test('draws one that is switched on', () => {
    const list = [item('bracket'), item('s1', { placedWith: 'bracket' }), item('s2', { placedWith: 'bracket' })]
    assemblySwitches.set('p1', 's1', true)
    expect(assemblyOf(list, assemblySwitches.of('p1')).placed.map((one) => one.id)).toEqual(['bracket', 's1'])
    expect(assemblyOf(list, assemblySwitches.of('p2')).placed.map((one) => one.id)).toEqual(['bracket'])
    expect(draw(list)).toMatch(/aria-label="Draw s1" checked=""/)
    assemblySwitches.set('p1', 's1', false)
    expect(assemblyOf(list, assemblySwitches.of('p1')).placed.map((one) => one.id)).toEqual(['bracket'])
  })

  test('gives every placed item a switch, on at first, and a way to draw it alone; none to what is not placed', () => {
    const html = draw([item('bracket'), item('lid', { kindName: 'Board' }), item('ctl', { frame: null })])
    for (const id of ['bracket', 'lid']) {
      expect(html).toContain(`aria-label="Draw ${id}" checked=""`)
      expect(html).toMatch(new RegExp(`<button[^>]*aria-label="Draw ${id} only"`))
    }
    expect(html).not.toContain('aria-label="Draw ctl"')
    expect(plainText(html)).not.toContain('Show all')
  })

  test('leaves out one that is switched off, and then offers to show all again', () => {
    const list = [item('bracket'), item('lid')]
    assemblySwitches.set('p1', 'lid', false)
    expect(assemblyOf(list, assemblySwitches.of('p1')).placed.map((one) => one.id)).toEqual(['bracket'])
    // Switched off is not unplaced.
    expect(assemblyOf(list, assemblySwitches.of('p1')).unplaced).toEqual([])
    const html = draw(list)
    expect(html).toContain('aria-label="Draw lid"/>')
    expect(plainText(html)).toContain('Show all')
  })

  describe('with a reference', () => {
    const list = [item('bracket'), item('rig', { reference: true })]

    test('gives it a switch that begins off, and draws it only once it is on', () => {
      expect(assemblyOf(list, assemblySwitches.of('p1')).placed.map((one) => one.id)).toEqual(['bracket'])
      const html = draw(list)
      expect(html).toContain('aria-label="Draw rig"/>')
      expect(html).toContain('aria-label="Draw bracket" checked=""')
      assemblySwitches.set('p1', 'rig', true)
      expect(assemblyOf(list, assemblySwitches.of('p1')).placed.map((one) => one.id)).toEqual(['bracket', 'rig'])
      expect(draw(list)).toContain('aria-label="Draw rig" checked=""')
    })

    test('that begins off is no item the person switched off, so there is nothing to show all of', () => {
      expect(plainText(draw(list))).not.toContain('Show all')
      assemblySwitches.set('p1', 'bracket', false)
      expect(plainText(draw(list))).toContain('Show all')
    })

    test('that is not placed is listed as not placed, with Place', () => {
      const html = draw([item('bracket'), item('room', { reference: true, frame: null })])
      expect(plainText(html)).toContain('Not placed yet')
      expect(html).toContain('aria-label="Place room"')
    })

    test('and nothing else placed says that the references begin switched off, not that the person switched them off', () => {
      const html = draw([item('rig', { reference: true })])
      expect(html).toMatch(/<p class="scene-empty" role="status">Only references are placed, and they begin switched off\.<\/p>/)
    })
  })

  test('with all of them switched off says so over the empty view, and keeps the tree', () => {
    assemblySwitches.set('p1', 'bracket', false)
    const html = draw([item('bracket')])
    expect(html).toMatch(/<p class="scene-empty" role="status">Every placed item is switched off\.<\/p>/)
    expect(html).toContain('aria-label="Draw bracket"')
    // Nothing of an empty view has a camera, or says how to move in it.
    expect(html).not.toContain('aria-label="Camera"')
    expect(plainText(html)).not.toContain('Drag turns')
  })

  test('gives one that stands on another no Place button, and says why it cannot be drawn yet', () => {
    const list = [item('bracket', { frame: null }), item('s1', { frame: null, placedWith: 'bracket' })]
    expect(assemblyOf(list).unplaced.map((one) => one.id)).toEqual(['bracket'])
    const html = draw(list)
    expect(html).toContain('aria-label="Place bracket"')
    expect(html).not.toContain('aria-label="Place s1"')
    expect(html).toMatch(/aria-label="Draw s1"[^>]*disabled=""/)
    expect(plainText(html)).toContain('bracket is not placed')
    // Neither is placed, so there is nothing to draw it alone among.
    expect(html).not.toContain('aria-label="Draw s1 only"')
  })

  test('with nothing placed and nothing built, says so in one line instead of an empty grid', () => {
    const items = [item('lid', { frame: null }), item('ctl', { frame: null })]
    const html = draw(items, { lid: built('lid', { good: 1, empty: true }), ctl: { item: 'ctl', status: 'idle', number: null, stale: false } })
    expect(plainText(html)).toContain('Nothing is placed or built yet.')
    expect(html).not.toContain('data-scene')
    expect(html).toContain('aria-label="Place lid"')
  })

  test('leaves out an item whose kind draws nothing: no Place button, no row, and it counts for nothing built', () => {
    const sum = item('sum', { frame: null, drawsNothing: true })
    const lid = item('lid', { frame: null })
    const html = draw([sum, lid], { sum: built('sum', { good: 1 }), lid: { item: 'lid', status: 'idle', number: null, stale: false } })
    expect(html).toContain('aria-label="Place lid"')
    expect(html).not.toContain('aria-label="Place sum"')
    expect(html).not.toContain('data-item="sum"')
    expect(plainText(html)).toContain('Nothing is placed or built yet.')
    // With no build at all it is no more built than a built one is.
    expect(plainText(draw([sum]))).toContain('Nothing is placed or built yet.')
    expect(plainText(draw([sum]))).not.toContain('Not placed yet')
    expect(assemblyOf([sum, lid]).unplaced.map((one) => one.id)).toEqual(['lid'])
  })

  test('with nothing placed and something built, says that nothing is placed', () => {
    const html = draw([item('lid', { frame: null })], { lid: built('lid', { good: 1 }) })
    expect(plainText(html)).toContain('Nothing is placed yet.')
    expect(html).not.toContain('data-scene')
    // An item whose kind builds nothing has no build to wait for: it draws.
    expect(plainText(draw([item('note', { frame: null })]))).toContain('Nothing is placed yet.')
  })
})
