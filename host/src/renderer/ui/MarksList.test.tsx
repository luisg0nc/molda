import type { Mark } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import { CarriedMarks, MarksList } from './MarksList'

const mark = (id: string, over: Partial<Mark> = {}): Mark => ({
  id, item: 'todo', kind: 'pin', note: `note ${id}`, status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: 'todo/title', point: [0, 0, 0] }, ...over
})
const draw = (marks: Mark[], items = ['todo'], problem: string | null = null): string =>
  renderToStaticMarkup(<MarksList marks={marks} items={items} problem={problem} onNote={() => {}} onResolve={() => {}} />)

describe('the list of marks', () => {
  test('is not there with no mark open', () => {
    expect(draw([])).toBe('')
    expect(draw([mark('1', { status: 'resolved' })])).toBe('')
  })

  test('says of each its number, where it is and its note, with a way to resolve it', () => {
    const html = draw([mark('3'), mark('4', { anchor: { in: 'view', view: 'todo/text', data: {} } }), mark('5', { status: 'resolved' })])
    expect(plainText(html)).toContain('#3 todo/title')
    expect(plainText(html)).toContain('note 3')
    expect(plainText(html)).toContain('#4 todo/text')
    expect(plainText(html)).not.toContain('#5')
    expect(html).toContain('aria-label="Resolve mark #3"')
    expect(html).not.toContain('<input')
  })

  test('gives a draft a field for its note, and says when it goes', () => {
    const html = draw([mark('3', { status: 'draft', by: 'person', note: 'move it' })])
    expect(html).toMatch(/<input[^>]*aria-label="Note of mark #3"[^>]*maxLength="2000"[^>]*value="move it"/i)
    expect(plainText(html)).toContain('Goes with your next prompt')
  })

  test('says of a mark of an item that is gone that it is missing', () => {
    expect(plainText(draw([mark('3')], []))).toContain('missing item')
    expect(plainText(draw([mark('3')]))).not.toContain('missing item')
  })

  test('says of a mark that was brought over who wrote it, and which toolkit brought it', () => {
    const html = draw([{ ...mark('3'), adopted: 'example' } as Mark, { ...mark('4', { by: 'person' }), adopted: 'example' } as Mark, mark('5')])
    // With no toolkit listed to name it, its id is what there is.
    expect(plainText(html)).toContain('Claude, brought from example')
    expect(plainText(html)).toContain('You, brought from example')
    expect(html.match(/brought from/g)).toHaveLength(2)
  })

  test('says why a change was refused, with no mark open too', () => {
    expect(plainText(draw([], [], 'A project holds at most 500 marks, and this one has them all.'))).toContain('at most 500 marks')
  })
})

describe('the marks a prompt carried', () => {
  const carried = (ids: string[], marks: Mark[]): string => renderToStaticMarkup(<CarriedMarks ids={ids} marks={marks} />)

  test('are named by their notes', () => {
    const html = carried(['3', '4'], [mark('3', { note: 'move it' }), mark('4', { note: '' }), mark('5')])
    expect(plainText(html)).toContain('#3 move it')
    expect(plainText(html)).toContain('#4')
    expect(plainText(html)).not.toContain('#5')
  })

  test('are named by number where the mark is not at hand, and are nothing for a prompt with none', () => {
    expect(plainText(carried(['9'], [])).trim()).toBe('#9')
    expect(carried([], [])).toBe('')
  })
})
