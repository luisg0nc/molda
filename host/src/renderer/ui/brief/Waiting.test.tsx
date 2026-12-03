import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import { drive, elements } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { Answers } from './Answers'
import { Waiting, type WaitingEntry, WaitingSlip } from './Waiting'

const OPEN = { options: ['Up', 'Down'], multi: false, state: 'open' as const }
const question = (n: number, over: Partial<WaitingEntry> = {}): WaitingEntry => ({
  id: `E${n}`, kind: 'question', scope: { on: 'item', item: 'a' }, text: `Question ${n}?`, by: 'agent', madeAt: '2026-03-01T10:00:00.000Z', question: OPEN, projectName: 'lamp', dir: '/x/lamp', ...over
})
const read = (html: string): string => plainText(html.replace(/<\/(h3|p|span|button|li|div)>/g, ' ')).replace(/\s+/g, ' ').trim()
const draw = (entries: Entry[]): string => renderToStaticMarkup(<Waiting entries={entries} onAnswer={() => {}} onOpen={() => {}} />)

describe('what waits for the person, in the Projects room', () => {
  test('is not there when nothing does', () => {
    expect(draw([])).toBe('')
    expect(draw([question(1, { question: { ...OPEN, state: 'answered', answer: 'Up' } }), question(2, { kind: 'decision', question: undefined })])).toBe('')
  })

  test('is a column of slips with its count, one for each open question in the order given, each saying where it is, with its options and Open', () => {
    const html = draw([question(12), question(1, { projectName: 'desk', dir: '/x/desk', scope: { on: 'project' } }), question(4, { question: { ...OPEN, state: 'dropped' } })])
    expect(html).toContain('aria-label="Waiting for you"')
    expect(read(html)).toMatch(/Waiting for you 2/)
    expect(read(html)).toMatch(/lamp · a Question 12\? Up Down Open desk · the whole project Question 1\? Up Down Open/)
    expect(html).not.toContain('<input')
    expect(html.match(/class="waiting-slip"/g)).toHaveLength(2)
  })

  test('says the scope it is given, else the id of what it is on', () => {
    expect(read(draw([question(1, { scopeLabel: 'a sits in b' })]))).toContain('lamp · a sits in b Question 1?')
    expect(read(draw([question(1, { scope: { on: 'link', link: 'a-b' } })]))).toContain('lamp · a-b Question 1?')
  })

  test('hands the answer back with its question', () => {
    const onAnswer = vi.fn()
    const one = question(1)
    drive(WaitingSlip<WaitingEntry>, { entry: one, onAnswer }, [(tree) => elements(tree).find((element) => element.type === Answers)!.props.onAnswer('Down')])
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith(one, 'Down')
  })
})
