import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { ProjectToolkit } from '../../shared/toolkits'
import { plainText } from '../../test/plainText'
import { ToolkitsButton, toolkitsSummary } from './ToolkitsButton'

const one = (over: Partial<ProjectToolkit> = {}): ProjectToolkit => ({ id: 'a', name: 'A', on: true, state: 'ready', light: 'ok', ...over })
const warn = one({ light: 'warn', state: 'not set up yet' })
const fail = one({ light: 'fail', state: 'did not load' })
const wait = one({ light: 'wait', state: 'checking' })

describe('what the button says of the switches', () => {
  test.each<[string, ProjectToolkit[], number, ProjectToolkit['light'] | null, string]>([
    ['none there', [], 0, null, 'Toolkits: none switched on'],
    ['none on', [one({ on: false, light: 'fail' })], 0, null, 'Toolkits: none switched on'],
    ['all green', [one(), one()], 2, 'ok', 'Toolkits: 2 switched on, ready'],
    ['one checking', [one(), wait], 2, 'wait', 'Toolkits: 2 switched on, checking'],
    ['a warning over a check under way', [wait, warn], 2, 'warn', 'Toolkits: 2 switched on, not set up yet'],
    ['a failure over all', [warn, fail, wait, one()], 4, 'fail', 'Toolkits: 4 switched on, did not load'],
    ['an optional check failed', [one({ light: 'warn' })], 1, 'warn', 'Toolkits: 1 switched on, ready, an optional check failed'],
    ['one switched off does not count', [one(), { ...fail, on: false }], 1, 'ok', 'Toolkits: 1 switched on, ready']
  ])('%s', (_what, list, on, light, words) => {
    expect(toolkitsSummary(list)).toEqual({ on, light, words })
  })
})

describe('the button', () => {
  const nothing = (): void => {}
  const draw = (toolkits: ProjectToolkit[]): string =>
    renderToStaticMarkup(
      <ToolkitsButton toolkits={toolkits} busy={false} problem={null} offerRestart={false} onSet={nothing} onRestart={nothing} onNewChat={nothing} onOpen={nothing} onRoom={nothing} onShow={nothing} />
    )

  test('is an icon, the count and one light, named and with a tooltip by the same words, and lists nothing until pressed', () => {
    const html = draw([one(), warn])
    expect(html).toMatch(/^<button type="button" class="[^"]*session-toolkits[^"]*" aria-label="Toolkits: 2 switched on, not set up yet" title="Toolkits: 2 switched on, not set up yet" aria-haspopup="dialog" aria-expanded="false">/)
    expect(html).toContain('<svg')
    expect(plainText(html).trim()).toBe('2')
    expect(html).toContain('<span class="toolkit-light" data-light="warn" aria-hidden="true"></span>')
    expect(html).not.toContain('<input')
  })

  test('has no light with nothing switched on', () => {
    const html = draw([one({ on: false })])
    expect(html).not.toContain('toolkit-light')
    expect(plainText(html).trim()).toBe('0')
  })
})
