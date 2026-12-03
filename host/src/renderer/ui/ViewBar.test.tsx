import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ViewStage } from './ViewBar'

const draw = (): string => renderToStaticMarkup(<ViewStage><div className="the-view" /></ViewStage>)
const button = (html: string, name: string): string => new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`).exec(html)?.[0] ?? ''

describe('the tool bar of a view', () => {
  test('stands on the view, vertical, after it', () => {
    expect(draw()).toMatch(/<div class="view-stage" tabindex="-1"><div class="the-view"><\/div><div class="view-tools" role="toolbar" aria-label="Tools of the view" aria-orientation="vertical">/)
  })

  test('has Select, held at first, and Pin: icons, each with its name, its key and a tooltip', () => {
    const html = draw()
    for (const [name, key, pressed] of [['Select', 'V', 'true'], ['Pin', 'P', 'false']] as const) {
      const one = button(html, name)
      expect(one).toContain(`aria-keyshortcuts="${key}"`)
      expect(one).toContain(`aria-pressed="${pressed}"`)
      expect(one).toMatch(/aria-description="[^"]+"/)
      expect(html).toMatch(new RegExp(`<span class="view-tip" aria-hidden="true"><span class="view-tip-name">${name}</span><kbd>${key}</kbd>`))
    }
    expect(html.indexOf('aria-label="Select"')).toBeLessThan(html.indexOf('aria-label="Pin"'))
  })

  test("keeps a place after the host's tools for those of toolkits, empty where it is given none", () => {
    const html = draw()
    expect(html).toContain('<div class="view-tools-group" data-group="toolkits"></div>')
    expect(html.indexOf('data-group="toolkits"')).toBeGreaterThan(html.indexOf('aria-label="Pin"'))
  })
})
