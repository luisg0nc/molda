import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { ShownIcon } from '../../shared/toolkits'
import { ToolkitLogo, type ToolkitLogoProps } from './ToolkitLogo'

const ICON: ShownIcon = { id: 'sample', stamp: 3, light: 'icons/a.svg', small: { light: 's.svg' } }

const draw = (over: Partial<ToolkitLogoProps> = {}): string => renderToStaticMarkup(<ToolkitLogo name="Sample" icon={ICON} size={32} {...over} />)
const attr = (html: string, tag: string, name: string): string | undefined => new RegExp(`<${tag}\\b[^>]*?\\s${name}="([^"]*)"`, 'i').exec(html)?.[1]

describe("a toolkit's logo", () => {
  test('is a picture from molda-toolkit://, in a square box of its size, and never the SVG itself', () => {
    const html = draw()
    expect(attr(html, 'img', 'src')).toBe('molda-toolkit://sample/icons/a.svg?v=3')
    expect([attr(html, 'img', 'width'), attr(html, 'img', 'height')]).toEqual(['32', '32'])
    expect(attr(html, 'img', 'class')).toBe('toolkit-logo')
    expect(html).not.toContain('<svg')
  })

  test('is the one file in both themes, each name of its path escaped', () => {
    const html = draw({ icon: { id: 'sample', stamp: 1, light: 'icons/a b,2.svg' } })
    expect(attr(html, 'img', 'src')).toBe('molda-toolkit://sample/icons/a%20b%2C2.svg?v=1')
    expect(html).not.toContain('<source')
  })

  test.each([16, 20] as const)('is the small drawing at %d px', (size) => {
    expect(attr(draw({ size }), 'img', 'src')).toBe('molda-toolkit://sample/s.svg?v=3')
  })

  test('above 20 px is the large drawing, and so is one with no small drawing at 16', () => {
    expect(attr(draw({ size: 24 }), 'img', 'src')).toContain('/icons/a.svg')
    expect(attr(draw({ size: 16, icon: { id: 'sample', stamp: 1, light: 'a.svg' } }), 'img', 'src')).toContain('/a.svg')
  })

  test('beside the toolkit’s name it says nothing of its own; where the name is not beside it, the name is its own', () => {
    expect(attr(draw(), 'img', 'alt')).toBe('')
    expect(draw()).not.toContain('title=')
    const named = draw({ named: true })
    expect(attr(named, 'img', 'alt')).toBe('Sample')
    expect(attr(named, 'img', 'title')).toBe('Sample')
  })

  test('is never given a tone, a state or a style but its box', () => {
    expect(draw()).not.toMatch(/data-tone|data-state|opacity|filter/)
  })
})

describe('the neutral mark, of a toolkit with no icon', () => {
  const neutral = (over: Partial<ToolkitLogoProps> = {}): string => draw({ icon: undefined, ...over })

  test.each([['Sample', 'S'], ['lower', 'L'], ['éclair', 'É'], ['  spaced', 'S'], ['𝒜 script', '𝒜']])('is the initial of %j, drawn by the sheet so that it is no text', (name, initial) => {
    const html = neutral({ name })
    expect(attr(html, 'span', 'class')).toBe('toolkit-logo toolkit-logo-neutral')
    expect(attr(html, 'span', 'data-initial')).toBe(initial)
    expect(html).toMatch(/><\/span>$/)
  })

  test('is hidden beside the name, and carries the name where it is not beside it', () => {
    expect(attr(neutral(), 'span', 'aria-hidden')).toBe('true')
    const named = neutral({ named: true })
    expect([attr(named, 'span', 'role'), attr(named, 'span', 'aria-label'), attr(named, 'span', 'title')]).toEqual(['img', 'Sample', 'Sample'])
    expect(named).not.toContain('aria-hidden')
  })

  test('has the box of its size', () => {
    expect(attr(neutral({ size: 16 }), 'span', 'style')).toContain('width:16px;height:16px')
  })
})
