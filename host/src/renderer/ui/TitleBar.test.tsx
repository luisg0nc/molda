import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import mark from '../../assets/molda-16.svg'
import { TitleBar } from './TitleBar'

describe("the bar's brand", () => {
  const html = renderToStaticMarkup(<TitleBar />)
  const img = /<img\b[^>]*class="title-mark"[^>]*>/.exec(html)?.[0] ?? ''
  const attr = (name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(img)?.[1]

  test("has MOLDA's mark, drawn for 20 px, under the app's name", () => {
    expect(attr('alt')).toBe('MOLDA')
    expect(mark).toContain('MOLDA%20at%2016%20px')
    // React writes a `data:` address's quotes and marks as entities.
    expect(attr('src')?.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).toBe(mark)
    expect([attr('width'), attr('height')]).toEqual(['20', '20'])
  })

  test('says the name once: the letters beside the mark are for the eye', () => {
    expect(html).toContain('<span class="title-name" aria-hidden="true">MOLDA</span>')
  })
})
