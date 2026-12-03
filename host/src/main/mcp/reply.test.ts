import { describe, expect, test } from 'vitest'
import { capText, refused, text, TOOL_TEXT_LIMIT } from './reply'

describe('how a tool answers', () => {
  test('text and refused say the words; refused says they are an error', () => {
    expect(text('done')).toEqual({ content: [{ type: 'text', text: 'done' }] })
    expect(refused('no')).toEqual({ content: [{ type: 'text', text: 'no' }], isError: true })
  })

  test('a text within the limit is left as it is', () => {
    const whole = 'x'.repeat(TOOL_TEXT_LIMIT)
    expect(capText(whole)).toBe(whole)
  })

  test('a longer text is cut at a line, within the limit, saying how much was left out', () => {
    const long = Array.from({ length: 1000 }, (_, i) => `line ${i}`.padEnd(19, '.')).join('\n')
    const said = (text(long).content[0] as { text: string }).text
    expect(said.length).toBeLessThanOrEqual(TOOL_TEXT_LIMIT)
    const [kept, note] = [said.slice(0, said.lastIndexOf('\n')), said.slice(said.lastIndexOf('\n') + 1)]
    expect(long.startsWith(`${kept}\n`)).toBe(true)
    expect(note).toBe(`(cut: ${long.length - kept.length} more characters)`)
  })

  test('a text with no line to cut at is cut where the room ends', () => {
    expect(capText('x'.repeat(200), 100)).toBe(`${'x'.repeat(60)}\n(cut: 140 more characters)`)
  })
})
