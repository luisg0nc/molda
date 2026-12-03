import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import { alternates } from './alternates'
import { buildActions, buildsStore } from './builds'
import { actions } from './store'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const names = (...all: string[]) => all.map((name) => ({ name, label: name.toUpperCase() }))
const state = (more: Partial<BuildState> = {}): BuildState => ({ item: 'todo', status: 'ok', number: 1, stale: false, good: 1, alternates: names('flat', 'open'), ...more })
const told = (one: BuildState, of = project.id): void => buildsStore.setState({ items: { todo: one }, of })

let heard: Array<[string, string]>

beforeEach(() => {
  actions.openProject(project)
  heard = []
  alternates.subscribe((projectId, itemId) => void heard.push([projectId, itemId]))
  told(state())
})
afterEach(() => {
  alternates.reset()
  buildActions.reset()
  actions.closeProject()
})

describe("which content of an item's own view is chosen", () => {
  test('is the main one until an alternate is chosen, for each project and item, and is told of at each change alone', () => {
    expect(alternates.get('p1', 'todo')).toBeNull()
    alternates.set('p1', 'todo', 'flat')
    alternates.set('p1', 'todo', 'flat')
    expect([alternates.get('p1', 'todo'), alternates.get('p1', 'box'), alternates.get('p2', 'todo')]).toEqual(['flat', null, null])
    alternates.set('p1', 'todo', null)
    alternates.set('p1', 'todo', null)
    expect(alternates.get('p1', 'todo')).toBeNull()
    expect(heard).toEqual([['p1', 'todo'], ['p1', 'todo']])
  })

  test("keeps what an item's own view on screen draws, apart from the choice, until that view goes", () => {
    alternates.set('p1', 'todo', 'flat')
    expect(alternates.onScreen('p1', 'todo')).toBeNull()
    alternates.drawnOnScreen('p1', 'todo', 'flat')
    expect([alternates.onScreen('p1', 'todo'), alternates.onScreen('p1', 'box'), alternates.onScreen('p2', 'todo')]).toEqual(['flat', null, null])
    alternates.drawnOnScreen('p1', 'todo', null)
    expect(alternates.onScreen('p1', 'todo')).toBeNull()
    expect(alternates.get('p1', 'todo')).toBe('flat')
  })

  test('says what of a chosen one the build that is drawn has', () => {
    expect(alternates.drawable('p1', 'todo', 'open')).toBe(true)
    expect(alternates.drawable('p1', 'todo', 'gone')).toBe(false)
    expect(alternates.drawable('p1', 'box', 'open')).toBe(false)
    expect(alternates.drawable('p2', 'todo', 'open')).toBe(false)
  })

  test('stands over a later build that has the name, and one on its way or failed', () => {
    alternates.set('p1', 'todo', 'flat')
    told(state({ status: 'building', number: 2 }))
    told(state({ status: 'failed', number: 2, stale: true }))
    told(state({ number: 3, good: 3, alternates: names('flat') }))
    expect(alternates.get('p1', 'todo')).toBe('flat')
  })

  test.each([
    ['a new good build without the name', state({ number: 2, good: 2, alternates: names('open') })],
    ['one with none', state({ number: 2, good: 2, alternates: undefined })],
    ['one that drew nothing', state({ number: 2, good: 2, alternates: undefined, empty: true })]
  ])('goes back to the main one at %s', (_what, next) => {
    alternates.set('p1', 'todo', 'flat')
    told(next)
    expect(alternates.get('p1', 'todo')).toBeNull()
    expect(heard).toHaveLength(2)
  })

  test('is kept while no build is there to say, as when the folder is gone or the project is not on show', () => {
    alternates.set('p1', 'todo', 'flat')
    told(state({ good: undefined, alternates: undefined }))
    buildActions.reset()
    told(state({ alternates: names('x') }), 'p2')
    expect(alternates.get('p1', 'todo')).toBe('flat')
  })
})
