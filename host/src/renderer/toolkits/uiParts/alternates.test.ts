import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { alternates } from '../../state/alternates'
import { buildActions, buildsStore } from '../../state/builds'
import { navStore } from '../../state/nav'
import { actions } from '../../state/store'
import { alternatesPart } from './alternates'
import type { UiPartContext } from './part'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }

let released: boolean
let stops: Array<() => void>
const context: UiPartContext = {
  toolkit: { id: 'example' } as UiPartContext['toolkit'],
  check: () => {
    if (released) throw new Error('released')
  },
  listen: (stop) => (stops.push(stop), stop)
}
const part = () => alternatesPart(context)

beforeEach(() => {
  released = false
  stops = []
  actions.openProject(project)
  buildsStore.setState({ items: { todo: { item: 'todo', status: 'ok', number: 1, stale: false, good: 1, alternates: [{ name: 'flat', label: 'Flat' }] } }, of: 'p1' })
})
afterEach(() => {
  alternates.reset()
  buildActions.reset()
  actions.closeProject()
  navStore.setState({ view: 'map' })
})

describe('UiHost.scene.alternates', () => {
  test('shows an alternate of the build that is drawn, and the main content again, with any view on screen', () => {
    const host = part()
    expect(host.get('todo')).toBeNull()
    host.show('todo', 'flat')
    for (const view of ['map', 'assembly', 'todo@1..2', 'todo']) {
      navStore.setState({ view })
      expect(host.get('todo')).toBe('flat')
    }
    host.show('todo', null)
    expect(host.get('todo')).toBeNull()
  })

  test.each(['gone', '', 3, undefined])('throws, and changes nothing, for %j, which the build has none of', (name) => {
    const host = part()
    host.show('todo', 'flat')
    expect(() => host.show('todo', name as string)).toThrow(`scene.alternates.show: todo has no alternate ${JSON.stringify(name)} to draw`)
    expect(host.get('todo')).toBe('flat')
  })

  test('throws for what is no item id, with no project open and once released', () => {
    const host = part()
    expect(() => host.get('To Do')).toThrow('"To Do" is not an item id')
    actions.closeProject()
    for (const call of [() => host.get('todo'), () => host.show('todo', null), () => host.on('todo', () => {})]) expect(call).toThrow('No project is open.')
    released = true
    for (const call of [() => host.get('todo'), () => host.show('todo', null), () => host.on('todo', () => {})]) expect(call).toThrow('released')
  })

  test("tells whoever listens of each change of that item's choice, the host's own too, until stopped", () => {
    const heard: Array<string | null> = []
    const stop = part().on('todo', (name) => void heard.push(name))
    alternates.set('p1', 'todo', 'flat')
    alternates.set('p1', 'box', 'flat')
    // A good build without it.
    buildsStore.setState({ items: { todo: { item: 'todo', status: 'ok', number: 2, stale: false, good: 2 } }, of: 'p1' })
    navStore.setState({ view: 'assembly' })
    expect(heard).toEqual(['flat', null])
    expect(stops).toHaveLength(1)
    stop()
    alternates.set('p1', 'todo', 'flat')
    expect(heard).toEqual(['flat', null])
  })
})
