import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { ItemState } from '../../shared/items'
import { ItemPicker, type PickerItem } from './ItemPicker'

const row = (id: string): PickerItem => {
  const item: ItemState = { id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }] }
  return { item, tone: 'plain', words: 'Note', last: '' }
}

const draw = (behind: string[] = []) =>
  renderToStaticMarkup(<ItemPicker items={[row('todo'), row('ideas')]} behind={new Set(behind)} current="ideas" anchor={null} onGo={() => {}} onClose={() => {}} />)

/** The opening tags that have a role, as they stand in the page. */
const withRole = (html: string, role: string): string[] => [...html.matchAll(/<[a-z0-9]+ [^>]*>/g)].map((m) => m[0]).filter((tag) => tag.includes(`role="${role}"`))
const attr = (tag: string, name: string): string | undefined => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]

// The focus stays in the field: what a screen reader says of the row chosen is what these roles tell it.
describe("the item picker's list, to a screen reader", () => {
  test('is the listbox the field controls', () => {
    const html = draw()
    const [list] = withRole(html, 'listbox')
    expect(attr(list!, 'aria-label')).toBe('Items')
    expect(attr(withRole(html, 'combobox')[0]!, 'aria-controls')).toBe(attr(list!, 'id'))
  })

  test('has each row as an option under its name, the chosen one selected and named by the field', () => {
    const html = draw()
    const options = withRole(html, 'option')
    expect(options.map((one) => [attr(one, 'aria-label'), attr(one, 'aria-selected')])).toEqual([
      ['example todo', 'true'],
      ['example ideas', 'false']
    ])
    expect(attr(withRole(html, 'combobox')[0]!, 'aria-activedescendant')).toBe(attr(options[0]!, 'id'))
  })

  test('has nothing between the listbox and its options but groups, each under its heading', () => {
    expect(withRole(draw(), 'group').map((one) => attr(one, 'aria-label'))).toEqual(['example'])
    const html = draw(['ideas'])
    expect(withRole(html, 'group').map((one) => attr(one, 'aria-label'))).toEqual(['Not in the row: example', 'In the row: example'])
    // A list's own roles would stand between them, and the headings would be read twice.
    for (const [tag] of html.matchAll(/<(ul|li|p class="item-picker-part"|h3)\b[^>]*>/g)) expect(tag).toMatch(/role="presentation"|aria-hidden="true"/)
  })
})
