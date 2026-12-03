import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import { ShowOffer, ShowPill } from './ShowPill'

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button)>/g, ' ')).replace(/\s+/g, ' ').trim()

describe('what Claude shows', () => {
  test('the pill names it, with the way back', () => {
    const html = renderToStaticMarkup(<ShowPill showing="todo/title" onBack={() => {}} />)
    expect(read(html)).toBe('Claude is showing todo/title Back to my view')
    expect(html).toContain('role="status"')
  })

  // Yellow words would not read on the pill, which is light in the dark theme: the ref is a yellow chip of its own.
  test('the ref is set in --on-accent on a fill of --accent, in the pill and in the offer', () => {
    const pill = renderToStaticMarkup(<ShowPill showing="todo/title" onBack={() => {}} />)
    const offer = renderToStaticMarkup(<ShowOffer offer={{ view: 'assembly', ref: 'todo/title', how: 'frame' }} onShow={() => {}} onNotNow={() => {}} />)
    for (const html of [pill, offer]) expect(html).toContain('<span class="show-ref num">todo/title</span>')

    const css = readFileSync(resolve(__dirname, '../styles/frame.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    // Every rule that reaches the chip: tokens only, which change with the theme, so one rule holds in both.
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /\.show-ref\b/.test(m[1]!))
    expect(rules.map((m) => m[1]!.trim())).toEqual(['.show-ref'])
    expect(rules[0]![2]).toMatch(/(?<![-a-z])background:\s*var\(--accent\);/)
    expect(rules[0]![2]).toMatch(/(?<![-a-z])color:\s*var\(--on-accent\);/)
  })

  test('there is no pill when nothing is shown', () => {
    expect(renderToStaticMarkup(<ShowPill showing={null} onBack={() => {}} />)).toBe('')
  })

  test('an offer names the ref, or the view when there is none, with Show and Not now', () => {
    const draw = (ref: string | null) => read(renderToStaticMarkup(<ShowOffer offer={{ view: 'assembly', ref, how: 'frame' }} onShow={() => {}} onNotNow={() => {}} />))
    expect(draw(null)).toBe('Claude wants to show assembly Show Not now')
    expect(draw('todo/title')).toBe('Claude wants to show todo/title Show Not now')
    expect(renderToStaticMarkup(<ShowOffer offer={null} onShow={() => {}} onNotNow={() => {}} />)).toBe('')
  })
})
