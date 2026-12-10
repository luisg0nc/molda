import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Confirm } from './Confirm'
import { ItemAsk } from './ItemAsk'
import { LeaveAsk } from './LeaveAsk'

vi.mock('../state/leaveAsk', () => ({
  useLeaveAsk: () => ({ id: 2, label: 'solve is still building. Quit and lose it?', lines: [], accept: 'Quit', cancel: 'Keep building' })
}))

vi.mock('../state/itemAsk', () => ({
  useItemAsk: () => ({ id: 1, label: 'Make the item plate?', lines: ['It is a part.'] }),
  connectItemAsk: () => () => {},
  itemAskActions: { answer: () => {} }
}))

// `Confirm` looks at what has the focus as it is asked, and there is no document here.
beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', { activeElement: null, body: null })
})
afterEach(() => vi.unstubAllGlobals())

/** The classes of the button that says these words. */
const classes = (html: string, said: string): string[] => new RegExp(`<button[^>]*class="([^"]*)"[^>]*>${said}</button>`).exec(html)![1]!.split(' ')

describe('a question’s yes', () => {
  const draw = (tone?: 'ink'): string =>
    renderToStaticMarkup(
      <Confirm label="Sure?" accept="Yes" cancel="No" tone={tone} onAccept={() => {}} onCancel={() => {}}>
        Words.
      </Confirm>
    )

  test('is in the failure’s colour, for what cannot be undone, unless it says another tone', () => {
    expect(classes(draw(), 'Yes')).toEqual(['molda-button', 'confirm-accept'])
  })

  test('is in ink where nothing is destroyed', () => {
    expect(classes(draw('ink'), 'Yes')).toEqual(['molda-button', 'molda-button-ink'])
    expect(classes(draw('ink'), 'No')).toEqual(['molda-button'])
  })

  test('is in the failure’s colour before a quit loses a long build, with main’s words', () => {
    const html = renderToStaticMarkup(<LeaveAsk />)
    expect(html).toContain('solve is still building. Quit and lose it?')
    expect(classes(html, 'Quit')).toEqual(['molda-button', 'confirm-accept'])
    expect(classes(html, 'Keep building')).toEqual(['molda-button'])
  })

  test('is in ink for the item a toolkit’s UI asked for', () => {
    const html = renderToStaticMarkup(<ItemAsk projectId="p1" />)
    expect(classes(html, 'Make it')).toEqual(['molda-button', 'molda-button-ink'])
  })
})
