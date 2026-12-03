import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { MakeableKind } from '../../../shared/items'
import { drive, elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { NewItemForm, type NewItemFormProps } from './NewItemForm'

const note: MakeableKind = { toolkit: 'example', toolkitName: 'Example', kind: 'note', name: 'Note', how: 'plain' }
const clip: MakeableKind = { toolkit: 'example', toolkitName: 'Example', kind: 'clip', name: 'Clip', how: 'pick' }
const rig: MakeableKind = { toolkit: 'example', toolkitName: 'Example', kind: 'rig', name: 'Rig', how: 'claude' }

const props = (over: Partial<NewItemFormProps> = {}): NewItemFormProps => ({ kinds: [note, clip], taken: { items: ['todo'], links: ['a-b'] }, draft: { kind: '', id: '' },onDraft: () => {}, making: false, problem: null, onSubmit: () => {}, onCancel: () => {}, ...over })
const draw = (over: Partial<NewItemFormProps> = {}): string => renderToStaticMarkup(<NewItemForm {...props(over)} />)
const read = (html: string): string => plainText(html.replace(/<\/(p|h3|span|label|button|b)>/g, ' ')).replace(/\s+/g, ' ')
const radio = (html: string, name: string): string => new RegExp(`<input[^>]*aria-label="${name.replace(/[()]/g, '\\$&')}"[^>]*>`).exec(html)![0]
const submit = (html: string): string => /<button[^>]*type="submit"[^>]*>Make item<\/button>/.exec(html)![0]

describe('"New item", the form of the ghost card', () => {
  test('offers each kind that can be made, by its toolkit, with its toolkit’s logo, and asks for an id', () => {
    const html = draw()
    expect(html).toMatch(/role="radiogroup" aria-label="Kind of the new item"/)
    expect(radio(html, 'Note (Example)')).toContain('checked=""')
    expect(radio(html, 'Clip (Example), from a file')).not.toContain('checked')
    expect(html.match(/class="toolkit-logo/g)).toHaveLength(2)
    expect(html).toContain('aria-label="Id of the new item"')
    expect(read(html)).toContain('New item')
  })

  test('a kind made from a file says that a file is asked for, once it is the one chosen', () => {
    expect(read(draw())).not.toContain('A file is asked for next.')
    expect(read(draw({ draft: { kind: 'example clip', id: '' } }))).toContain('A file is asked for next.')
  })

  test('a kind to ask Claude for is listed, disabled and in those words, and is never the one chosen', () => {
    for (const draft of [{ kind: '', id: 'x' }, { kind: 'example rig', id: 'x' }]) {
      const html = draw({ kinds: [rig, note], draft })
      expect(radio(html, 'Rig (Example), ask Claude for this one')).toContain('disabled=""')
      expect(radio(html, 'Note (Example)')).toContain('checked=""')
      expect(submit(html)).not.toContain('disabled')
    }
  })

  test('with only kinds to ask Claude for, none is chosen and nothing can be made', () => {
    const html = draw({ kinds: [rig], draft: { kind: '', id: 'x' } })
    expect(html).not.toContain('checked')
    expect(submit(html)).toContain('disabled=""')
    expect(read(html)).toContain('Ask Claude in the chat to make one.')
  })

  test('nothing is made without an id, nor while one is being made', () => {
    expect(submit(draw())).toContain('disabled=""')
    expect(submit(draw({ draft: { kind: '', id: 'x' } }))).not.toContain('disabled')
    expect(submit(draw({ draft: { kind: '', id: 'x' }, making: true }))).toContain('disabled=""')
  })

  test('the rule of an id stands under its field, which it describes', () => {
    const html = draw()
    const rule = /<p class="item-new-note" id="([^"]+)">Small letters, digits and hyphens, a letter first\.<\/p>/.exec(html)!
    expect(html).toMatch(new RegExp(`<input[^>]*aria-describedby="${rule[1]}"[^>]*aria-label="Id of the new item"|<input[^>]*aria-label="Id of the new item"[^>]*aria-describedby="${rule[1]}"`))
    expect(html).not.toContain('role="alert"')
  })

  test.each([
    ['todo', 'The id &quot;todo&quot; is taken.'],
    ['a-b', '&quot;a-b&quot; is the id of a link.'],
    ['map', '&quot;map&quot; is a name MOLDA keeps, so no item or link can have it.'],
    ['Lid', 'An item&#x27;s id is 1 to 40 small letters, digits and hyphens, a letter first.']
  ])('the id %s is refused in words as it is typed, and nothing is made of it', (id, words) => {
    const html = draw({ draft: { kind: '', id } })
    expect(html).toMatch(new RegExp(`role="alert"[^>]*>${words}<`))
    expect(submit(html)).toContain('disabled=""')
  })

  test('while one is being made, its own id is not called taken', () => {
    expect(draw({ draft: { kind: '', id: 'todo' }, making: true })).not.toContain('role="alert"')
  })

  test('why main made nothing is said in the form', () => {
    expect(draw({ draft: { kind: '', id: 'x' }, problem: 'molda.json is not written.' })).toMatch(/role="alert"[^>]*>molda\.json is not written\.</)
  })

  test('a submit asks for the kind chosen and the id typed, and no kind that is Claude’s', () => {
    const onSubmit = vi.fn()
    const send = (over: Partial<NewItemFormProps>): void =>
      void drive(NewItemForm, props({ onSubmit, ...over }), [(tree) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: () => {} })])
    send({ draft: { kind: 'example clip', id: 'words' } })
    expect(onSubmit).toHaveBeenLastCalledWith({ toolkit: 'example', kind: 'clip', id: 'words' })
    onSubmit.mockClear()
    send({ kinds: [rig], draft: { kind: '', id: 'x' } })
    send({ draft: { kind: '', id: '' } })
    send({ draft: { kind: '', id: 'x' }, making: true })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  test('typing and choosing are kept by whoever holds the draft', () => {
    const onDraft = vi.fn()
    drive(NewItemForm, props({ onDraft, draft: { kind: '', id: 'x' } }), [
      (tree) => find(tree, (one) => one.props['aria-label'] === 'Id of the new item').props.onChange({ currentTarget: { value: 'xy' } }),
      (tree) => elements(tree).find((one) => one.props['aria-label'] === 'Clip (Example), from a file')!.props.onChange({ currentTarget: {} })
    ])
    expect(onDraft.mock.calls).toEqual([[{ kind: '', id: 'xy' }], [{ kind: 'example clip', id: 'x' }]])
  })
})
