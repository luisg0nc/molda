import { describe, expect, test } from 'vitest'
import { type Block, proseOf, proseSize } from './prose'

const p: Block = { kind: 'p', text: 'x' }
const list: Block = { kind: 'list', items: ['a'] }

describe('the paragraphs and lists of a line', () => {
  test('are told at blank lines and at lines that begin with "- "', () => {
    expect(proseOf('One.\n\nTwo:\n- a\n- b\n\nThree.')).toEqual([
      { kind: 'p', text: 'One.' },
      { kind: 'p', text: 'Two:' },
      { kind: 'list', items: ['a', 'b'] },
      { kind: 'p', text: 'Three.' }
    ])
  })

  test('are none for no words', () => {
    expect(proseOf('')).toEqual([])
    expect(proseOf('\n\n \n\n')).toEqual([])
  })

  test('keep the text as it is, markup too', () => {
    expect(proseOf('<b>x</b> & y')).toEqual([{ kind: 'p', text: '<b>x</b> & y' }])
  })

  test('make a list of a paragraph that is only items, and a paragraph again after it', () => {
    expect(proseOf('- a\n- b\nafter')).toEqual([{ kind: 'list', items: ['a', 'b'] }, { kind: 'p', text: 'after' }])
  })

  test('take a dash with no space after it for text', () => {
    expect(proseOf('-a\n-')).toEqual([{ kind: 'p', text: '-a\n-' }])
  })
})

describe('the size of a line', () => {
  test('counts the characters, the paragraphs and the lists', () => {
    expect(proseSize('x'.repeat(1532), [p, p, p, p, p, p, list])).toBe('1,532 characters, 6 paragraphs and a list')
  })

  test('says one paragraph, a list and several lists', () => {
    expect(proseSize('x'.repeat(40), [list])).toBe('40 characters and a list')
    expect(proseSize('x'.repeat(40), [p, p])).toBe('40 characters, 2 paragraphs')
    expect(proseSize('x'.repeat(40), [p, list, list])).toBe('40 characters, 1 paragraph and 2 lists')
  })
})
