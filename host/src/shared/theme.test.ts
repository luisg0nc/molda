import { expect, it } from 'vitest'
import { nextTheme, THEMES, themeOf } from './theme'

it('is system, light or dark, and anything else reads as system', () => {
  expect(THEMES).toEqual(['system', 'light', 'dark'])
  for (const one of THEMES) expect(themeOf(one)).toBe(one)
  for (const other of [undefined, null, '', 'Dark', 'sepia', 1, {}, ['dark']]) expect(themeOf(other)).toBe('system')
})

it('goes round: system, light, dark and system again', () => {
  expect(nextTheme('system')).toBe('light')
  expect(nextTheme('light')).toBe('dark')
  expect(nextTheme('dark')).toBe('system')
})
