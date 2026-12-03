import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import mark from '../../assets/molda-16.svg'
import { TitleBar } from './TitleBar'

/** The bar as it is drawn on this platform. */
const drawnOn = (platform: string): string => {
  vi.stubGlobal('window', { molda: { platform } })
  const html = renderToStaticMarkup(<TitleBar />)
  vi.unstubAllGlobals()
  return html
}

describe("the window's buttons", () => {
  test('are drawn by MOLDA on Linux, and the bar leaves no room for any other', () => {
    const html = drawnOn('linux')
    expect(html).toContain('class="window-controls"')
    expect(html).toContain('<header class="title-row" data-region="title">')
  })

  test("are the Mac's own on a Mac: no WindowControls, and the lights' room at the bar's left", () => {
    const html = drawnOn('darwin')
    expect(html).not.toContain('window-control')
    expect(html).toContain('<header class="title-row title-row-mac" data-region="title">')
  })

  test("have their room in the sheet: past the lights, and the theme's button off the window's edge", () => {
    const css = readFileSync(resolve(__dirname, '../styles/frame.css'), 'utf8')
    expect(css).toMatch(/\.title-row-mac \{[^}]*padding-left:\s*86px/)
    expect(css).toMatch(/\.title-row\.title-row-mac \.molda-theme-toggle \{[^}]*margin-right:\s*0/)
  })
})

describe("the bar's brand", () => {
  const html = drawnOn('linux')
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
