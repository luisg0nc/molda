import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../../test/plainText'
import { EntryWords } from './words'

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|div|li)>/g, ' ')).replace(/\s+/g, ' ').trim()
const draw = (text: string): string => renderToStaticMarkup(<EntryWords text={text} />)

describe('the words of an entry', () => {
  test('are a lede alone, with no "Read all", where there is one paragraph', () => {
    const html = draw('Four holes.')
    expect(html).toContain('class="shelf-lede selectable"')
    expect(html).toContain('shelf-line')
    expect(html).not.toContain('Read all')
    expect(html).not.toContain('shelf-rest')
  })

  test('are a lede, the rest folded and a "Read all" with the size, where there is more', () => {
    const html = draw(`First.\n\nSecond ${'x'.repeat(150)}.\n\nUse:\n- a\n- b`)
    expect(html).toMatch(/<p class="shelf-lede selectable">First\.<\/p>/)
    expect(html).toMatch(/<div id="[^"]+" class="shelf-rest shelf-fade"[^>]*>/)
    expect(html).toContain('<ul class="selectable"><li>a</li><li>b</li></ul>')
    expect(html).toMatch(/<button type="button" class="[^"]*shelf-read-all[^"]*"[^>]*aria-expanded="false"[^>]*><svg class="chevron"[^>]*aria-hidden="true"[^>]*>.*?<\/svg>Read all/)
    expect(html).toMatch(/aria-controls="([^"]+)"/)
    expect(html.match(/aria-controls="([^"]+)"/)![1]).toBe(html.match(/<div id="([^"]+)" class="shelf-rest/)![1])
    expect(read(html)).toContain('Read all 180 characters, 3 paragraphs and a list')
  })

  test('fold the rest out of reach while it is folded', () => {
    const long = `First.\n\n${'More words. '.repeat(20).trim()}`
    const html = draw(long)
    expect(html).toMatch(/<div id="[^"]+" class="shelf-rest shelf-fade" aria-hidden="true" inert="">/)
    expect(html).toContain('Read all')
  })

  test('have no fold where what is left is 160 characters or fewer', () => {
    const rest = 'x'.repeat(160)
    const html = draw(`First.\n\n${rest}`)
    expect(html).not.toContain('Read all')
    expect(html).not.toContain('shelf-fade')
    expect(html).not.toContain('aria-hidden')
    expect(html).toContain(rest)
    expect(draw(`First.\n\n${rest}x`)).toContain('Read all')
    const listed = draw(`First.\n\n- ${'a'.repeat(80)}\n- ${'b'.repeat(80)}`)
    expect(listed).not.toContain('Read all')
  })

  test('draw markup as text', () => {
    const html = draw('<b>x</b>\n\n- <i>y</i>')
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;y&lt;/i&gt;')
    expect(html).not.toContain('<b>')
  })
})
