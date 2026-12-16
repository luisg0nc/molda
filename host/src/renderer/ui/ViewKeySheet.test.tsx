import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { KEYS } from '../../shared/keys'
import { plainText } from '../../test/plainText'
import { ViewStage } from './ViewBar'
import { ViewKeySheet } from './ViewKeySheet'

const draw = (): string => renderToStaticMarkup(<ViewKeySheet onClose={() => {}} />)

describe('the sheet of keys', () => {
  test('is a dialog with its name and a way to close it', () => {
    const html = draw()
    expect(html).toMatch(/<section[^>]*role="dialog" aria-modal="true" aria-label="Keys"/)
    expect(html).toContain('aria-label="Close"')
  })

  // The handlers ask the table which key was pressed, so what the table has of a view is what a view answers.
  test('lists every key a view answers, with what it does', () => {
    const listed = KEYS.filter((row) => row.scope === 'view')
    expect(listed.map((row) => row.keys[0])).toEqual(expect.arrayContaining(['V', 'P', 'Esc', '1', '2', '3', '4', 'F', 'O', 'L', '?']))
    expect(plainText(draw())).toContain('The tree of parts, or in the Assembly of items: fold it or open it')
    expect(plainText(draw())).toContain('with Select in hand, back from Show only')
    const html = draw()
    for (const row of listed) {
      expect(html).toContain(`<dt><kbd>${row.keys[0]}</kbd></dt><dd>`)
      expect(plainText(html)).toContain(row.does)
    }
    expect(html.match(/<dt><kbd>/g)).toHaveLength(listed.length)
  })

  test('says what the pointer does too', () => {
    expect(plainText(draw())).toContain('Double click')
  })

  test('has a button at the end of the bar of tools, and is away until asked for', () => {
    const html = renderToStaticMarkup(<ViewStage><div /></ViewStage>)
    expect(html).toMatch(/<button[^>]*aria-label="Keys"[^>]*aria-keyshortcuts="\?"[^>]*aria-haspopup="dialog"/)
    expect(html).not.toContain('role="dialog"')
    expect(html.indexOf('aria-label="Keys"')).toBeGreaterThan(html.indexOf('data-group="toolkits"'))
  })
})
