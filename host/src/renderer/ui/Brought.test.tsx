import { expect, test } from 'vitest'
import type { ToolkitState } from '../../shared/toolkits'
import { broughtWords } from './Brought'

test('a toolkit is said by its name, and by its id when it is not listed', () => {
  const list = [{ id: 'example', name: 'Example' }] as ToolkitState[]
  expect(broughtWords('example', list)).toBe('brought from Example')
  expect(broughtWords('gone', list)).toBe('brought from gone')
  expect(broughtWords('example', null)).toBe('brought from example')
})
