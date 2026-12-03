import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import { alternateSaid, asDrawn, ControlsChips } from './SceneView'

const read = (html: string): string => plainText(html.replace(/<\/(li|span|button)>/g, ' ')).replace(/\s+/g, ' ').trim()
const AT = { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }
const chips = (of: string, controls: Parameters<typeof ControlsChips>[0]['controls'], ids = ['todo', 'ideas']) =>
  renderToStaticMarkup(<ControlsChips of={of} ids={ids} controls={controls} onClear={() => {}} />)

describe('which alternate the list of parts says an own view is on', () => {
  const names = [{ name: 'flat', label: 'As printed' }]

  test('is the one that is drawn', () => {
    expect(alternateSaid([{ item: 'todo', name: 'flat', label: 'As printed' }], 'todo', 'flat', [], names)).toEqual({ item: 'todo', label: 'As printed' })
  })

  test('is the chosen one where it cannot be drawn, so that there is a way back from it', () => {
    expect(alternateSaid([], 'todo', 'flat', [{ id: 'todo' }], names)).toEqual({ item: 'todo', label: 'As printed' })
  })

  test('is none on the main content, one that cannot be drawn either, and none in a scene that is no own view', () => {
    expect(alternateSaid([], 'todo', null, [{ id: 'todo' }], names)).toBeUndefined()
    expect(alternateSaid([], 'todo', 'flat', [], names)).toBeUndefined()
    expect(alternateSaid([], null, null, [{ id: 'todo' }], names)).toBeUndefined()
  })
})

describe('the chip of scene controls', () => {
  test("says on an item's own scene what is done to it, with Clear", () => {
    expect(read(chips('todo', { todo: { clip: AT, offsets: {}, hidden: [] } }, ['todo']))).toBe('Cut Clear')
    const all = chips('todo', { todo: { clip: AT, offsets: { 'todo/title': [0, 0, 4] }, hidden: ['todo/body'] } }, ['todo'])
    expect(read(all)).toBe('Cut, Moved apart, Hidden Clear')
    expect(all).toContain('aria-label="Scene controls"')
    expect(all).toContain('aria-label="Clear the controls of todo"')
  })

  test('names the item in a scene of more than its own, one chip for each that has any', () => {
    const html = chips('assembly', { todo: { clip: AT, offsets: {}, hidden: [] }, ideas: { clip: null, offsets: { 'ideas/title': [1, 0, 0] }, hidden: [] } })
    expect(read(html)).toBe('todo: Cut Clear ideas: Moved apart Clear')
  })

  test('says only the cut of an item drawn as an alternate, which nothing else is done to', () => {
    const all = { todo: { clip: AT, offsets: { 'todo/title': [0, 0, 4] as [number, number, number] }, hidden: ['todo/body'] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/body'] } }
    expect(read(chips('assembly', asDrawn(all, [{ item: 'todo' }, { item: 'box' }])))).toBe('todo: Cut Clear ideas: Hidden Clear')
    expect(asDrawn(all, [])).toEqual(all)
  })

  test('is not there for items with none, nor for one the scene does not draw', () => {
    expect(chips('assembly', {})).toBe('')
    expect(chips('todo', { ideas: { clip: AT, offsets: {}, hidden: [] } }, ['todo'])).toBe('')
    expect(chips('todo', { todo: { clip: null, offsets: { 'todo/title': [0, 0, 0] }, hidden: [] } }, ['todo'])).toBe('')
  })
})
