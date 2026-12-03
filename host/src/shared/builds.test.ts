import type { BuildProblem } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { longBuildLine, madeWithErrors, outcomeWords, problemLines, progressWords } from './builds'

describe('what a build that runs says it is doing', () => {
  test('reads its line, with how far it is when it said', () => {
    expect(progressWords({ line: 'solving', fraction: 0.5 })).toBe('solving (50%)')
    expect(progressWords({ line: 'solving' })).toBe('solving')
    // Never 100% of what still runs short of the end.
    expect(progressWords({ line: 'solving', fraction: 0.999 })).toBe('solving (99%)')
    expect(progressWords({ line: 'solving', fraction: 0.57 })).toBe('solving (57%)')
    expect(progressWords({ line: 'solving', fraction: 1 })).toBe('solving (100%)')
  })

  const running = { item: 's1', number: 3, startedAt: '2026-03-01T10:00:00.000Z' }
  const at = (seconds: number): number => Date.parse(running.startedAt) + seconds * 1000
  const rest = 'It is a long build: call wait again to keep waiting (120 s each), or go on; the next prompt says how it ended.'

  test('a long build is named with how long it has run, its progress, and that the wait may be called again', () => {
    expect(longBuildLine({ ...running, progress: { line: 'solving', fraction: 0.5 } }, at(150), 'wait')).toBe(`Building: s1 #3, 2 min in: solving (50%). ${rest}`)
    expect(longBuildLine(running, at(42), 'wait')).toBe(`Building: s1 #3, 42 s in. ${rest}`)
  })

  test("a line's own full stop is not doubled, and a line over the room given is cut", () => {
    expect(longBuildLine({ ...running, progress: { line: 'Solving.' } }, at(60), 'wait')).toBe(`Building: s1 #3, 1 min in: Solving. ${rest}`)
    expect(longBuildLine({ ...running, progress: { line: 'x'.repeat(200), fraction: 0.5 } }, at(60), 'wait', 20)).toBe(`Building: s1 #3, 1 min in: ${'x'.repeat(19)}… (50%). ${rest}`)
  })
})

const counts = (error = 0, warning = 0, info = 0) => ({ error, warning, info })

describe('a build that was made with errors', () => {
  test.each([
    [counts(3, 1), 'made, 3 errors, 1 warning'],
    [counts(1), 'made, 1 error'],
    [counts(1, 2, 7), 'made, 1 error, 2 warnings']
  ])('%j reads %s', (of, words) => {
    expect(madeWithErrors({ status: 'ok', counts: of })).toBe(words)
    expect(outcomeWords({ status: 'ok', counts: of })).toBe(words)
  })

  test('is only an ok one with errors: any other reads its status', () => {
    for (const one of [{ status: 'ok', counts: counts(0, 4, 2) }, { status: 'ok' }, { status: 'failed', counts: counts(2) }]) {
      expect(madeWithErrors(one)).toBeNull()
      expect(outcomeWords(one)).toBe(one.status)
    }
  })
})

describe("a build's problems as they are said", () => {
  const problem = (message: string, more: Partial<BuildProblem> = {}): BuildProblem => ({ message, ...more })

  test('errors come first, then warnings, then notes, and each keeps the number it has in the build', () => {
    const problems = [problem('a', { severity: 'info' }), problem('b', { severity: 'warning' }), problem('c'), problem('d', { severity: 'error' })]
    expect(problemLines(problems, 300)).toEqual(['  - problem 3: c', '  - problem 4: d', '  - problem 2: warning: b', '  - problem 1: note: a'])
  })

  test('a build with notes alone says each, with its number, its ref and the view of its place', () => {
    const problems = [problem('the faces went to F2', { severity: 'info', ref: 'box/lid' }), problem('stock unknown', { severity: 'info', at: { view: 'box/layout', data: 1 } })]
    expect(problemLines(problems, 300)).toEqual(['  - problem 1: note: the faces went to F2 (box/lid)', '  - problem 2: note: stock unknown (in box/layout)'])
  })

  test('the notes are inside the same 5, after what is wrong, and how many more counts all that is left', () => {
    const problems = [
      problem('n1', { severity: 'info' }),
      problem('w1', { severity: 'warning' }),
      problem('n2', { severity: 'info' }),
      problem('w2', { severity: 'warning' }),
      problem('broken'),
      problem('n3', { severity: 'info' }),
      problem('n4', { severity: 'info' })
    ]
    expect(problemLines(problems, 300)).toEqual([
      '  - problem 5: broken',
      '  - problem 2: warning: w1',
      '  - problem 4: warning: w2',
      '  - problem 1: note: n1',
      '  - problem 3: note: n2',
      '  - and 2 more'
    ])
  })

  test('at most 5, and how many more there are', () => {
    const problems = [...Array.from({ length: 6 }, (_, i) => problem(`w${i}`, { severity: 'warning' })), problem('broken')]
    const lines = problemLines(problems, 300)
    expect(lines).toHaveLength(6)
    expect(lines[0]).toBe('  - problem 7: broken')
    expect(lines.at(-1)).toBe('  - and 2 more')
  })

  test('each says its ref and the view of its place', () => {
    const at = { view: 'box/layout', data: { n: 1 } }
    expect(problemLines([problem('a', { ref: 'box/lid' }), problem('b', { at }), problem('c', { ref: 'box', at })], 300)).toEqual([
      '  - problem 1: a (box/lid)',
      '  - problem 2: b (in box/layout)',
      '  - problem 3: c (box) (in box/layout)'
    ])
  })

  test('a long message is cut to leave room for where it is, and takes one line', () => {
    const [line] = problemLines([problem(`two\nlines ${'x'.repeat(500)}`, { ref: 'box/lid' })], 100)
    expect(line).toHaveLength(100)
    expect(line).not.toContain('\n')
    expect(line).toMatch(/^ {2}- problem 1: two lines x+… \(box\/lid\)$/)
    expect(problemLines([problem('m', { ref: `box/${'r'.repeat(190)}` })], 100)[0].length).toBeLessThanOrEqual(100)
  })

  test("what a record's file holds that is no problem is passed over, and the numbers stand", () => {
    const problems = [null, 'x', { message: 7 }, problem('real')] as unknown as BuildProblem[]
    expect(problemLines(problems, 300)).toEqual(['  - problem 4: real'])
  })
})
