import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { plainText } from '../../test/plainText'
import { MeterButton, shareUsed } from './UsageMeter'

const draw = (share: number | null): string => renderToStaticMarkup(createElement(MeterButton, { share, shown: false, onPress: () => {} }))

describe('the usage meter', () => {
  it('shows "Usage" and no number with no session', () => {
    const html = draw(shareUsed(undefined))
    expect(plainText(html)).toBe('Usage')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
  })

  it("shows the share of the session's window used", () => {
    expect(plainText(draw(shareUsed({ context: { used: 50_000, window: 200_000 } })))).toBe('Usage 25 %')
  })

  it('draws the share as a bar too, which adds nothing to what the button is called', () => {
    const html = draw(25)
    expect(html).toContain('<span class="usage-meter-bar" aria-hidden="true"><i style="width:25%"></i></span>')
    expect(plainText(html)).toBe('Usage 25 %')
    expect(draw(null)).not.toContain('usage-meter-bar')
  })

  it('shows no number before the CLI has said, and never more than the whole', () => {
    expect(shareUsed({})).toBeNull()
    expect(shareUsed({ context: { used: 1, window: 0 } })).toBeNull()
    expect(shareUsed({ context: { used: 300, window: 200 } })).toBe(100)
  })
})
