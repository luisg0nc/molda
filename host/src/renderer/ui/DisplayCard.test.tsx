import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { plainText } from '../../test/plainText'
import { displayActions } from '../state/display'
import { DisplayCard } from './DisplayCard'

beforeEach(() => {
  vi.stubGlobal('window', { molda: { layout: { setDisplay: vi.fn(async () => {}) } } })
  displayActions.reset()
})

const draw = (note?: string): string => renderToStaticMarkup(<DisplayCard note={note} onClose={() => {}} />)

/** The words of the buttons of one of the card's rows, each with whether it is the one pressed. */
function row(html: string, name: string): Array<[string, boolean]> {
  const start = html.indexOf(`role="group" aria-label="${name.replaceAll('"', '&quot;')}"`)
  expect(start, `the card has a row ${name}`).toBeGreaterThan(-1)
  const rest = html.slice(start)
  const end = rest.indexOf('</div>')
  return [...rest.slice(0, end).matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/g)].map((m) => [plainText(m[2]!).trim(), m[1] === 'true'])
}

describe('the Display card', () => {
  test('is a group of three rows, each with its choices and the one in use pressed', () => {
    const html = draw()
    expect(html).toMatch(/^<div[^>]*role="group" aria-label="Display"/)
    expect(row(html, 'Background')).toEqual([['Floor grid', true], ['Pattern', false], ['Plain', false]])
    expect(row(html, 'Style')).toEqual([['Edges', true], ['Shaded', false], ['See-through', false], ['Wireframe', false]])
    expect(row(html, 'With "Only", the others are')).toEqual([['Ghosts', true], ['Hidden', false]])
  })

  test('says which key steps through the backgrounds, to the eye alone', () => {
    expect(draw()).toMatch(/<h4[^>]*>Background <kbd aria-hidden="true">G<\/kbd><\/h4>/)
  })

  test('presses what the person chose', () => {
    displayActions.set({ ground: 'plain', style: 'see-through', others: 'hidden' })
    const html = draw()
    expect(row(html, 'Background').filter(([, on]) => on)).toEqual([['Plain', true]])
    expect(row(html, 'Style').filter(([, on]) => on)).toEqual([['See-through', true]])
    expect(row(html, 'With "Only", the others are').filter(([, on]) => on)).toEqual([['Hidden', true]])
  })

  test('has a line under Style only where there is something to say', () => {
    expect(draw()).not.toContain('display-note')
    expect(draw('Too detailed for edges, so it is drawn shaded.')).toMatch(/See-through.*<p class="display-note" role="status">Too detailed for edges, so it is drawn shaded\.<\/p>/s)
  })

  test('is no popover, which would keep Escape from the rest of the view', () => {
    expect(draw()).not.toContain('popover')
  })
})
