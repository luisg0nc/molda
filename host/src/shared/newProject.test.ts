import { describe, expect, test } from 'vitest'
import { DEVELOPMENT_TOOLKITS, mayStartOn, startsOn } from './newProject'
import type { ToolkitState } from './toolkits'

const toolkit = (over: Partial<ToolkitState> = {}): ToolkitState =>
  ({ id: 'kit', builtIn: true, status: 'loaded', readiness: { state: 'ready', checks: [] }, ...over }) as ToolkitState

describe('which toolkits a new project starts with', () => {
  test('one that comes with the app, is loaded and is ready starts on', () => {
    expect(mayStartOn(toolkit())).toBe(true)
    expect(startsOn(toolkit())).toBe(true)
  })

  test.each<[string, Partial<ToolkitState>]>([
    ['one the person added', { builtIn: false }],
    ['one that did not load', { status: 'failed' }],
    ['the one for development', { id: 'example' }],
    ['one whose manifest says startsOff', { startsOff: true }]
  ])('%s does not', (_what, over) => {
    expect(mayStartOn(toolkit(over))).toBe(false)
    expect(startsOn(toolkit(over))).toBe(false)
  })

  test('one that is not ready may start on, and does not yet', () => {
    const waiting = toolkit({ readiness: { state: 'needs', checks: [] } })
    expect(mayStartOn(waiting)).toBe(true)
    expect(startsOn(waiting)).toBe(false)
  })

  test('the app itself names the one for development and no other', () => {
    expect(DEVELOPMENT_TOOLKITS).toEqual(['example'])
  })
})
