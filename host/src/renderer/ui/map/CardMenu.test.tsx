import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../../test/plainText'
import { CardMenu, cardMenuItems, LinkMenu } from './CardMenu'

const nothing = (): void => {}
const names = (over: { built: boolean; canLink: boolean }): string[] => cardMenuItems(over).map((one) => one.label)
const read = (html: string): string => plainText(html.replace(/<\/(button|span|kbd)>/g, ' ')).replace(/\s+/g, ' ')

describe('a card’s menu', () => {
  test('has Open, Link to…, Rebuild for what is built, and Remove item', () => {
    expect(names({ built: true, canLink: true })).toEqual(['Open', 'Link to…', 'Rebuild', 'Remove item'])
    expect(names({ built: false, canLink: true })).toEqual(['Open', 'Link to…', 'Remove item'])
  })

  test('has no "Link to…" with no other item to link to', () => {
    expect(names({ built: false, canLink: false })).toEqual(['Open', 'Remove item'])
  })

  test('"Remove item" has no key', () => {
    expect(cardMenuItems({ built: true, canLink: true }).at(-1)).toEqual({ act: 'remove', label: 'Remove item' })
  })

  test('is a menu named after its item, with the keys of the table beside what has one', () => {
    const html = renderToStaticMarkup(<CardMenu itemId="lever" anchor={null} built canLink onChoose={nothing} onClose={nothing} />)
    expect(html).toContain('role="menu" aria-label="Menu of lever"')
    expect(html.match(/role="menuitem"/g)).toHaveLength(4)
    expect(read(html)).toContain('Link to… L')
    expect(read(html)).toContain('Rebuild R')
    // The key is a hint to the eye, and no part of the item's name.
    expect(html).toMatch(/<kbd aria-hidden="true">L<\/kbd>/)
  })
})

describe('the menu of a link’s tag', () => {
  test('opens the link or edits its words, which has a key', () => {
    const html = renderToStaticMarkup(<LinkMenu name="lever turns board" anchor={null} onChoose={nothing} onClose={nothing} />)
    expect(html).toContain('role="menu" aria-label="Menu of lever turns board"')
    expect(read(html).trim()).toBe('Open Edit words F2')
  })
})
