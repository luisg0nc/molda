import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ThemeButton } from './ThemeToggle'

it.each([
  ['system', 'light'],
  ['light', 'dark'],
  ['dark', 'system']
] as const)('says in its name that the theme is %s and that a press makes it %s', (theme, next) => {
  const drawn = renderToStaticMarkup(<ThemeButton theme={theme} onPick={() => {}} />)
  expect(drawn).toContain(`aria-label="Theme: ${theme}. Switch to ${next}"`)
  expect(drawn).toContain('<svg')
  expect(drawn).toContain('aria-hidden="true"')
})
