import type { EntryScope } from '@molda/sdk'
import { describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../shared/brief'
import { linesUp, type Placed } from '../../shared/linkChecks'
import { HostDomain } from '../hostDomain'
import { BRIEF_LINE_LIMIT, briefLine, briefPrompt, MOST_NAMED, scopeId } from './promptLine'

const AT = '2026-01-01T10:00:00.000Z'
const words = scopeId({ items: new Set(['box', 'arm']), links: new Set(['buttons-in-box']) })
const onBox: EntryScope = { on: 'item', item: 'box' }

const entry = (n: number, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'decision', scope: onBox, text: `Entry ${n}`, by: 'person', madeAt: AT, ...over })
const answered = (n: number, text: string, answer: string): Entry => entry(n, { kind: 'question', by: 'agent', text, question: { options: ['a', 'b'], multi: false, state: 'answered', answer, where: 'list' } })
const open = (n: number): Entry => entry(n, { kind: 'question', by: 'agent', question: { options: ['a', 'b'], multi: false, state: 'open' } })
const checked = (n: number, state: 'passing' | 'failing' | 'unchecked', said = 'x'): Entry =>
  entry(n, { kind: 'requirement', scope: { on: 'link', link: 'buttons-in-box' }, check: { test: 'clearance', a: 'a/slot', b: 'b/tab', mm: 1 }, verdict: { state, words: said, checkedAt: AT } })

const nothing = { changed: [], answered: [] }
const BRIEF = 'mcp__molda__brief has them all.'

describe("the brief's line", () => {
  test('is nothing for a brief with no entries', () => {
    expect(briefLine(nothing, [], words)).toBe('')
  })

  test('says in order what was answered, what is new, what is open, what fails, and the count', () => {
    const a = answered(12, 'Lid with screws or a snap fit?', 'Snap fit')
    const fresh = entry(31, { kind: 'requirement', text: 'The lid\nopens by hand' })
    const failing = checked(9, 'failing', '0.84 mm off')
    const all = [a, fresh, open(20), open(21), failing, checked(32, 'passing'), checked(33, 'passing'), checked(34, 'unchecked')]
    expect(briefLine({ answered: [a], changed: [fresh] }, all, words)).toBe(
      'Answered since your last prompt: E12 "Lid with screws or a snap fit?": "Snap fit" (in the list). ' +
        'New from the person: E31 requirement on box: "The lid opens by hand". ' +
        'Open questions: E20, E21. ' +
        'Failing: E9 on buttons-in-box (0.84 mm off). ' +
        `Brief: 8 entries, 2 passing, 1 failing, 1 not checked; ${BRIEF}`
    )
  })

  test('under "Failing" does not say it again of each, whatever a verdict\'s words begin with', () => {
    const faces = (n: number, mm: number): Entry => {
      const at = (y: number): Placed => ({ ref: 'a/face', features: [{ type: 'point', at: [0, y, 0] }], frame: { position: [0, 0, 0], rotation: [0, 0, 0] } })
      return checked(n, 'failing', linesUp(at(0), at(mm), 0.3).words)
    }
    const line = briefLine(nothing, [faces(9, 2), checked(10, 'failing', 'Failing: the note does not say "tea"'), checked(11, 'failing', 'Too thin by 1 mm')], words)
    expect(line).toContain(
      'Failing: E9 on buttons-in-box (2.00 mm off (0.30 allowed)), E10 on buttons-in-box (the note does not say "tea"), E11 on buttons-in-box (Too thin by 1 mm). '
    )
  })

  test('names a scope by its id, and says one that is gone', () => {
    expect(words({ on: 'project' })).toBe('the whole project')
    expect(words({ on: 'link', link: 'buttons-in-box' })).toBe('buttons-in-box')
    expect(words({ on: 'item', item: 'lid' })).toBe('lid (gone)')
  })

  test('with nothing new, failing or open it is the count alone', () => {
    expect(briefLine(nothing, [entry(1)], words)).toBe(`Brief: 1 entry, 0 passing, 0 failing, 0 not checked; ${BRIEF}`)
  })

  test('names MOST_NAMED of a list and counts the rest', () => {
    const line = briefLine(nothing, Array.from({ length: 12 }, (_, i) => open(i + 1)), words)
    expect(MOST_NAMED).toBe(8)
    expect(line).toContain('Open questions: E1, E2, E3, E4, E5, E6, E7, E8 and 4 more. ')
  })

  test('cuts texts before it names fewer, and never inside a word', () => {
    const long = `Meets a/very-long-ref-of-the-slot ${'and then more of it '.repeat(40)}`
    const two = [entry(1, { text: long }), entry(2, { text: long })]
    const line = briefLine({ changed: two, answered: [] }, two, words)
    expect(line).toContain('E1 decision on box: "Meets a/very-long-ref-of-the-slot and then')
    expect(line).toContain('…"')
    const eight = Array.from({ length: 8 }, (_, i) => entry(i + 1, { text: long }))
    const tight = briefLine({ changed: eight, answered: [] }, eight, words)
    expect(tight.length).toBeLessThanOrEqual(BRIEF_LINE_LIMIT)
    // A ref that does not fit whole is left out whole.
    expect(tight).not.toMatch(/a\/very(?!-long-ref-of-the-slot)/)
  })

  // Review Focus 5.
  test('with 2000 entries, 300 new and 40 answered it fits, answers first, ends with the count, and cuts no id', () => {
    const wordy = 'A rather long text that goes on and on about the thing '.repeat(8)
    const all: Entry[] = []
    const news = { changed: [] as Entry[], answered: [] as Entry[] }
    for (let i = 0; i < 2000; i++) {
      const n = 100000 + i
      let one: Entry
      if (i < 40) news.answered.push((one = answered(n, wordy, wordy)))
      else if (i < 340) news.changed.push((one = entry(n, { text: wordy })))
      else if (i < 700) one = open(n)
      else if (i < 900) one = checked(n, 'failing', wordy)
      else one = checked(n, 'passing')
      all.push(one)
    }
    const line = briefLine(news, all, words)
    expect(line.length).toBeLessThanOrEqual(BRIEF_LINE_LIMIT)
    expect(line.startsWith('Answered since your last prompt: E100000 "')).toBe(true)
    expect(line.endsWith(`Brief: 2000 entries, 1100 passing, 200 failing, 0 not checked; ${BRIEF}`)).toBe(true)
    const ids = new Set(all.map((one) => one.id))
    for (const [id] of line.matchAll(/E\d+/g)) expect(ids).toContain(id)
    expect(line).not.toContain('\n')
    // What it leaves out is counted: every list adds up.
    for (const [from, to, total] of [['New from the person', 'Open questions', 300], ['Open questions', 'Failing', 360], ['Failing', 'Brief', 200]] as const) {
      const part = line.slice(line.indexOf(`${from}: `), line.indexOf(`${to}: `))
      const named = [...part.matchAll(/E\d{6}/g)].length
      const more = Number(/(\d+) (?:more|of them)/.exec(part)?.[1] ?? 0)
      expect(named + more).toBe(total)
    }
  })

  test('fits with the longest ids there are in every list', () => {
    const long = `${'a'.repeat(19)}-${'b'.repeat(20)}`
    const all = Array.from({ length: 40 }, (_, i) => ({ ...checked(100000000 + i, 'failing', 'w '.repeat(500)), scope: { on: 'item' as const, item: long } }))
    const line = briefLine({ changed: all, answered: [] }, all, scopeId({ items: new Set([long]), links: new Set() }))
    expect(line.length).toBeLessThanOrEqual(BRIEF_LINE_LIMIT)
    for (const [scope] of line.matchAll(/a{19}-b*/g)) expect(scope).toBe(long)
  })
})

describe('the line as a prompt takes it', () => {
  const project = { id: 'p1', dir: '/work/lamp', name: 'lamp' }

  function made(all: Entry[], news: Array<{ changed: Entry[]; answered: Entry[] }> = []) {
    const session = { id: 's1' }
    const brief = { list: () => all, takeNews: vi.fn(() => news.shift() ?? nothing) }
    const line = briefPrompt({ brief, session: () => session.id, scopes: () => ({ items: new Set(['box']), links: new Set<string>() }) })
    return { line, session, brief }
  }

  test('takes the news once', () => {
    const fresh = entry(1, { text: 'New thing' })
    const { line } = made([fresh, open(2)], [{ changed: [fresh], answered: [] }])
    expect(line(project)).toContain('New from the person: E1')
    expect(line(project)).not.toContain('New from the person')
    expect(line(project)).toContain('Open questions: E2')
  })

  test('says the count alone once in a session', () => {
    const { line, session } = made([entry(1)])
    expect(line(project)).toContain('Brief: 1 entry')
    expect(line(project)).toBe('')
    session.id = 's2'
    expect(line(project)).toContain('Brief: 1 entry')
  })

  test('a line that said more counts as the session having had the count', () => {
    const all = [entry(1), open(2)]
    const { line } = made(all)
    expect(line(project)).toContain('Open questions')
    all.pop()
    expect(line(project)).toBe('')
  })

  test('a failing requirement is said in the prompt and holds no turn', async () => {
    const { line } = made([checked(9, 'failing', '0.84 mm off')])
    const domain = new HostDomain({ brief: line, builds: { turnBegins: () => {}, lines: () => '', hold: async () => null, turnBuilds: () => undefined } })
    expect((await domain.promptContext(project, 'p')).text).toContain('Failing: E9 on buttons-in-box (gone) (0.84 mm off)')
    expect(await domain.stopAnswer(project, ['u1'])).toBeNull()
  })
})
