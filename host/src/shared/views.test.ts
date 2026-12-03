import { expect, test } from 'vitest'
import { parseView } from './views'

const items = [
  { id: 'box', views: ['scene', 'text'] },
  { id: 'buttons', views: [] }
]

test('reads the two views of the project', () => {
  expect(parseView('map', items)).toEqual({ kind: 'map' })
  expect(parseView('assembly', [])).toEqual({ kind: 'assembly' })
})

test('reads an item, and a view of one', () => {
  expect(parseView('box', items)).toEqual({ kind: 'item', item: 'box', view: null })
  expect(parseView('box/text', items)).toEqual({ kind: 'item', item: 'box', view: 'text' })
  expect(parseView('buttons', items)).toEqual({ kind: 'item', item: 'buttons', view: null })
})

test('names the items there are for one that is not', () => {
  expect(parseView('lid', items)).toEqual({ problem: 'There is no item "lid". The items are box, buttons.' })
  expect(parseView('lid/text', items)).toEqual({ problem: 'There is no item "lid". The items are box, buttons.' })
  expect(parseView('lid', [])).toEqual({ problem: 'There is no item "lid". The project has no items.' })
})

test.each(['', 'Map', 'map/text', 'assembly/'])('takes %j for no view of the project', (view) => {
  expect(parseView(view, items)).toHaveProperty('problem')
})

test("names an item's views for one it does not have", () => {
  expect(parseView('box/wiring', items)).toEqual({ problem: 'box has no view "wiring". Its views are scene, text.' })
  expect(parseView('box/', items)).toEqual({ problem: 'box has no view "". Its views are scene, text.' })
  expect(parseView('box/text/2', items)).toEqual({ problem: 'box has no view "text/2". Its views are scene, text.' })
  expect(parseView('buttons/text', items)).toEqual({ problem: 'buttons has no view "text". It has no views.' })
})
