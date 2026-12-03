import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { drive, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { SelectionChipView } from './SelectionChip'

const draw = (said: Parameters<typeof SelectionChipView>[0]['said']): string => renderToStaticMarkup(<SelectionChipView said={said} onClear={() => {}} />)
const read = (html: string): string => plainText(html.replace(/<\/(span|b|button|div)>/g, ' ')).replace(/\s+/g, ' ').trim()

describe('what the chat says goes with the next message', () => {
  test('is nothing while nothing is selected', () => {
    expect(draw({ entries: [], more: 0 })).toBe('')
  })

  test("says what is selected, in the kind's words, with each ref in the title", () => {
    const html = draw({ entries: [{ ref: 'box/F12', label: 'The top face' }, { ref: 'box/F13', label: 'The front face' }], more: 0 })
    expect(read(html)).toBe('With your message: The top face, The front face')
    expect(html).toContain('title="box/F12 (The top face), box/F13 (The front face)"')
  })

  test('says the ref where the kind has no words for it: none at all, or only the name of its item', () => {
    expect(read(draw({ entries: [{ ref: 'box/F12' }, { ref: 'lamp/base', label: 'lamp' }, { ref: 'todo', label: 'todo' }], more: 0 }))).toBe('With your message: box/F12, lamp/base, todo')
  })

  test('counts what it does not name', () => {
    expect(read(draw({ entries: [{ ref: 'box/F1', label: 'A face' }], more: 3 }))).toBe('With your message: A face, and 3 more')
  })

  test('has a way to clear the selection', () => {
    const onClear = vi.fn()
    const said = { entries: [{ ref: 'box' }], more: 0 }
    expect(draw(said)).toContain('aria-label="Clear the selection"')
    drive(SelectionChipView, { said, onClear }, [(tree) => find(tree, (one) => one.props['aria-label'] === 'Clear the selection').props.onClick()])
    expect(onClear).toHaveBeenCalledOnce()
  })
})
