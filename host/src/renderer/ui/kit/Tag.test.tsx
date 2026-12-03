import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Tag } from './Tag'

it('is a card with nothing of its own on it: only what it was given', () => {
  expect(renderToStaticMarkup(<Tag>Words</Tag>)).toBe('<div class="molda-tag">Words</div>')
})

it.each(['waiting', 'failed'] as const)('says the %s tone with a class of its own', (tone) => {
  expect(renderToStaticMarkup(<Tag tone={tone} />)).toBe(`<div class="molda-tag molda-tag-${tone}"></div>`)
})

it('is plain with the plain tone, and takes the element, a class and attributes of whoever hangs it', () => {
  expect(renderToStaticMarkup(<Tag as="li" tone="plain" className="mine" aria-label="One" />)).toBe('<li class="molda-tag mine" aria-label="One"></li>')
})
