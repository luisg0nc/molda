import { describe, expect, test } from 'vitest'
import {
  AGENT_KINDS,
  type BriefFile,
  briefEntryOf,
  type Entry,
  keptApart,
  keptWords,
  KIND_WORDS,
  mayChange,
  PERSON_KINDS,
  readBriefFile,
  readBriefState,
  referenceWarning,
  scopeWords,
  writeBriefFile,
  writeBriefState
} from './brief'

const AT = '2026-01-01T10:00:00.000Z'
const MiB = 1024 * 1024

const entry = (over: Partial<Entry> = {}): Entry => ({ id: 'E7', kind: 'decision', scope: { on: 'project' }, text: 'Keep it small', by: 'agent', madeAt: AT, ...over })
const question = (state: 'open' | 'answered' | 'dropped', over: Partial<NonNullable<Entry['question']>> = {}, more: Partial<Entry> = {}): Entry =>
  entry({ kind: 'question', question: { options: ['Yes', 'No'], multi: false, state, ...over }, ...more })

const stored = (over: Partial<Entry> = {}): BriefFile['entries'][number] => ({ ...entry(over), seq: 1 })
const fileWith = (entries: unknown[], more: Record<string, unknown> = {}): string => `${JSON.stringify({ format: 1, next: 9, seq: 4, entries, ...more }, null, 2)}\n`

const read = (text: string) => {
  const got = readBriefFile(text)
  if (!got.ok) throw new Error(got.problem)
  return got
}

describe('brief.json', () => {
  test('read and written gives the same text, with the unknown keys of the file and of an entry', () => {
    const text = fileWith(
      [
        { ...stored({ id: 'E1' }), colour: 'blue', scope: { on: 'item', item: 'a', side: 'left' } },
        { ...stored({ id: 'E2', kind: 'requirement' }), check: { test: 'lines-up', a: 'a/slot', b: 'b/tab', mm: 0.3, note: 'x' } },
        { ...stored({ id: 'E3' }), by: 'person', from: { by: 'agent', at: AT, turn: { prompt: 'p1' } }, changedAt: AT, was: [{ text: 'old', at: AT }] }
      ],
      { later: { a: [1, 2] } }
    )
    const got = read(text)
    expect(got.problems).toEqual([])
    expect(got.file.entries.map((one) => one.id)).toEqual(['E1', 'E2', 'E3'])
    expect(got.file.extra).toEqual({ later: { a: [1, 2] } })
    expect(writeBriefFile(got.file)).toBe(text)
  })

  test('keeps an entry it cannot read, written back in its place', () => {
    const sketch = { id: 'E2', kind: 'sketch', scope: { on: 'project' }, strokes: [[1, 2]] }
    const elsewhere = { ...stored({ id: 'E4' }), scope: { on: 'group', group: 'g' } }
    const text = fileWith([stored({ id: 'E1' }), sketch, stored({ id: 'E3' }), elsewhere])
    const got = read(text)
    expect(got.file.entries.map((one) => one.id)).toEqual(['E1', 'E3'])
    expect(got.file.kept).toMatchObject([
      { at: 1, value: sketch, why: { reason: 'newer' } },
      { at: 3, value: elsewhere, why: { reason: 'newer' } }
    ])
    expect(got.problems).toEqual([
      'E2 is of a newer MOLDA (its kind is "sketch"); it is kept as it is and not shown.',
      'E4 is of a newer MOLDA (its scope is "group"); it is kept as it is and not shown.'
    ])
    expect(writeBriefFile(got.file)).toBe(text)
    // One before them gone: they keep their order, as near their places as there is room.
    const less = { ...got.file, entries: got.file.entries.slice(1) }
    expect(JSON.parse(writeBriefFile(less)).entries.map((one: { id: string }) => one.id)).toEqual(['E3', 'E2', 'E4'])
  })

  test.each<[string, Record<string, unknown>]>([
    ['a check of a newer test', { kind: 'requirement', check: { test: 'parallel', a: 'a/x', b: 'b/y' } }],
    ['no text', { text: undefined }],
    ['a question with nothing of one', { kind: 'question' }],
    ['a reference file that leads out of its folder', { kind: 'reference', reference: { file: 'brief/files/../../molda.json', name: 'x.png', type: 'image', bytes: 1 } }],
    ['a reference file somewhere else', { kind: 'reference', reference: { file: 'marks.json', name: 'x.png', type: 'image', bytes: 1 } }],
    ['an id taken already', { id: 'E1' }]
  ])('keeps an entry with %s, and does not show it', (_name, over) => {
    const odd = JSON.parse(JSON.stringify({ ...stored({ id: 'E2' }), ...over })) as unknown
    const got = read(fileWith([stored({ id: 'E1' }), odd]))
    expect(got.file.entries.map((one) => one.id)).toEqual(['E1'])
    expect(got.file.kept).toMatchObject([{ at: 1, value: odd }])
  })

  test.each<[string, Record<string, unknown>, 'newer' | 'twice' | 'unreadable', string | RegExp]>([
    ['a check of a newer test', { kind: 'requirement', check: { test: 'parallel' } }, 'newer', 'E2 is of a newer MOLDA (its check is "parallel"); it is kept as it is and not shown.'],
    ['an id taken already', { id: 'E1' }, 'twice', 'E1 appears twice in brief.json; the second is kept as it is and not shown.'],
    ['no text', { text: undefined }, 'unreadable', /^E2 cannot be read \(text: .+\); it is kept as it is and not shown\.$/],
    ['a kind that is no word', { kind: 7 }, 'unreadable', /^E2 cannot be read \(kind: /],
    ['an id that is none', { id: 'two' }, 'unreadable', /^entries\[1\] cannot be read \(id: /]
  ])('says of an entry with %s why it is kept', (_name, over, reason, words) => {
    const got = read(fileWith([stored({ id: 'E1' }), { ...stored({ id: 'E2' }), ...over }]))
    expect(got.file.kept.map((one) => one.why.reason)).toEqual([reason])
    expect(got.problems).toEqual([typeof words === 'string' ? words : expect.stringMatching(words)])
  })

  test('counts what is kept apart by why, and words each', () => {
    const got = read(fileWith([stored({ id: 'E5' }), stored({ id: 'E5' }), stored({ id: 'E6' }), stored({ id: 'E6' }), stored({ id: 'E6' }), { id: 'E7', kind: 'sketch' }, { ...stored({ id: 'E8' }), text: 4 }]))
    const apart = keptApart(got.file.kept)
    expect(apart).toEqual({ newer: 1, unreadable: 1, twice: ['E5', 'E6', 'E6'] })
    expect(keptWords(apart)).toEqual([
      'E5 appears twice in brief.json; the second is kept as it is and not shown.',
      'E6 appears 3 times in brief.json; only the first is shown, and the others are kept as they are.',
      '1 entry of a newer MOLDA is kept, not shown.',
      '1 entry that MOLDA cannot read is kept as it is, not shown.'
    ])
    expect(keptWords({ newer: 2, unreadable: 2, twice: [] })).toEqual(['2 entries of a newer MOLDA are kept, not shown.', '2 entries that MOLDA cannot read are kept as they are, not shown.'])
  })

  test('has no verdict, and drops one found in it', () => {
    const got = read(fileWith([{ ...stored({ id: 'E1' }), verdict: { state: 'passing', words: 'Passing', checkedAt: AT } }]))
    expect(got.file.entries[0]).not.toHaveProperty('verdict')
  })

  test('gives no id and no seq again, whatever the file says is next', () => {
    const got = read(`${JSON.stringify({ format: 1, next: 1, seq: 0, entries: [stored({ id: 'E3' }), { id: 'E12', kind: 'sketch' }] })}`)
    expect(got.file.next).toBe(13)
    expect(got.file.seq).toBe(1)
  })

  test.each([
    ['{', 'not JSON'],
    ['[]', 'not a JSON object'],
    ['{"next":1,"seq":0,"entries":[]}', 'no format'],
    ['{"format":"2","next":1,"seq":0,"entries":[]}', 'format'],
    ['{"format":0,"next":1,"seq":0,"entries":[]}', 'format'],
    ['{"format":1,"seq":0,"entries":[]}', 'next'],
    ['{"format":1,"next":1,"seq":0,"entries":{}}', 'entries'],
    ['{"format":1,"next":1,"seq":0,"entries":[7]}', 'entries']
  ])('cannot read %j (%s), and does not call it newer', (text) => {
    const got = readBriefFile(text)
    expect(got.ok).toBe(false)
    expect(got).not.toHaveProperty('newer')
  })

  test('of a newer format says which', () => {
    expect(readBriefFile('{"format":2,"anything":true}')).toMatchObject({ ok: false, newer: 2 })
  })
})

describe('brief-state.json', () => {
  const state = { format: 1 as const, verdicts: { E1: { state: 'passing' as const, words: 'Passing, 0.12 mm', value: 0.12, checkedAt: AT } }, told: { E3: 'a1b2' }, untold: ['E2'] }

  test('is read as written', () => {
    expect(readBriefState(writeBriefState(state))).toEqual(state)
  })

  test.each(['{', '[]', '{"format":2,"verdicts":{},"told":{},"untold":[]}', '{"format":1,"verdicts":{"E1":{"state":"maybe"}},"told":{},"untold":[]}', '{"format":1,"verdicts":{},"toldUpTo":3,"untold":[]}'])('that is %j is no state', (text) => {
    expect(readBriefState(text)).toBeNull()
  })
})

describe('who may change an entry', () => {
  const person = { by: 'person' } as const
  const agent = { by: 'agent' } as const
  const changes = ['edit', 'remove', 'adopt', 'answer', 'drop', 'move'] as const
  const THEIRS = "E7 is the person's: Claude never changes the person's entries. Add one of your own, or ask them."
  const TAKEN = 'E7 was yours and the person made it theirs.'

  test("Claude changes none of the person's", () => {
    for (const what of ['edit', 'remove', 'adopt', 'drop', 'move'] as const) expect(mayChange(entry({ by: 'person' }), agent, what)).toBe(THEIRS)
    expect(mayChange(question('open', {}, { by: 'person' }), agent, 'move')).toBe(THEIRS)
  })

  test('nor one that was its own and the person took over', () => {
    const taken = entry({ by: 'person', from: { by: 'agent', at: AT } })
    for (const what of ['edit', 'remove', 'adopt', 'drop', 'move'] as const) expect(mayChange(taken, agent, what)).toBe(TAKEN)
  })

  test('Claude edits, removes, drops and moves its own, and adopts nothing', () => {
    expect(mayChange(entry(), agent, 'edit')).toBeNull()
    expect(mayChange(entry(), agent, 'remove')).toBeNull()
    expect(mayChange(question('open'), agent, 'drop')).toBeNull()
    expect(mayChange(question('open'), agent, 'move')).toBeNull()
    expect(mayChange(entry(), agent, 'adopt')).toBe('Only the person makes an entry theirs.')
  })

  test('Claude does not edit its own question once it is answered, wherever it was', () => {
    for (const where of ['chat', 'list', 'agent', undefined] as const) {
      const done = question('answered', { answer: 'Yes', ...(where ? { where } : {}) })
      expect(mayChange(done, agent, 'edit')).toBe("E7 has the person's answer, so its words stay as they were asked. Ask a new question.")
    }
    expect(mayChange(question('open'), agent, 'edit')).toBeNull()
    expect(mayChange(question('dropped'), agent, 'edit')).toBeNull()
    // One the person took over is theirs to word.
    expect(mayChange(question('answered', { answer: 'Yes' }, { by: 'person' }), person, 'edit')).toBeNull()
  })

  test('the person edits their own, and takes over or removes what is Claude\'s', () => {
    expect(mayChange(entry(), person, 'edit')).toBe("E7 is Claude's: make it yours first.")
    expect(mayChange(entry(), person, 'remove')).toBeNull()
    expect(mayChange(entry(), person, 'adopt')).toBeNull()
    expect(mayChange(entry({ by: 'person' }), person, 'edit')).toBeNull()
    expect(mayChange(entry({ by: 'person' }), person, 'remove')).toBeNull()
    expect(mayChange(entry({ by: 'person' }), person, 'adopt')).toBe('E7 is yours already.')
  })

  test("the person does not take over a question, which stays Claude's: they answer, move or remove it", () => {
    for (const state of ['open', 'answered', 'dropped'] as const) {
      const asked = question(state, state === 'answered' ? { answer: 'Yes' } : {})
      expect(mayChange(asked, person, 'adopt')).toBe("E7 is a question, which stays Claude's: answer it, move it or remove it.")
      expect(mayChange(asked, person, 'edit')).toBe("E7 is Claude's question: answer it, move it or remove it.")
      expect(mayChange(asked, person, 'remove')).toBeNull()
      expect(mayChange(asked, person, 'move')).toBeNull()
    }
    expect(mayChange(question('open'), person, 'answer')).toBeNull()
  })

  test('anyone answers a question that is open, whoever wrote it, and only a question is answered or dropped', () => {
    for (const who of [person, agent]) {
      expect(mayChange(question('open'), who, 'answer')).toBeNull()
      expect(mayChange(question('open', {}, { by: 'person' }), who, 'answer')).toBeNull()
      expect(mayChange(entry(), who, 'answer')).toBe('E7 is not a question: only a question is answered or dropped.')
    }
    expect(mayChange(entry(), agent, 'drop')).toBe('E7 is not a question: only a question is answered or dropped.')
    expect(mayChange(question('open'), person, 'drop')).toBeNull()
  })

  test.each([
    ['chat', 'Already answered in the chat: "Yes".'],
    ['list', 'Already answered in the list: "Yes".'],
    ['agent', 'Already answered in the chat: "Yes".'],
    [undefined, 'Already answered: "Yes".']
  ] as const)('a question answered (%s) says so', (where, words) => {
    const done = question('answered', { answer: 'Yes', ...(where ? { where } : {}) })
    for (const what of ['answer', 'drop'] as const) expect(mayChange(done, agent, what)).toBe(words)
  })

  test('a dropped question takes no answer', () => {
    expect(mayChange(question('dropped'), person, 'answer')).toBe('E7 was dropped, so it takes no answer.')
    expect(mayChange(question('dropped'), agent, 'drop')).toBe('E7 was dropped already.')
  })

  test("the person moves a question of Claude's, open or not, and nothing else of Claude's", () => {
    for (const state of ['open', 'answered', 'dropped'] as const) expect(mayChange(question(state), person, 'move')).toBeNull()
    expect(mayChange(entry(), person, 'move')).toBe('Only a question is moved to something else: E7 is not one.')
    expect(mayChange(entry(), agent, 'move')).toBe('Only a question is moved to something else: E7 is not one.')
  })

  test('every change has an answer for every one', () => {
    for (const what of changes) for (const who of [person, agent]) expect(() => mayChange(entry(), who, what)).not.toThrow()
  })
})

describe('the words of a scope', () => {
  const links = [{ id: 'buttons-in-box', a: 'buttons', b: 'box', says: 'sits in' }]
  const items = new Set(['box', 'buttons'])

  test('name the item, the link or the project, and say what is gone', () => {
    expect(scopeWords({ on: 'project' }, links, items)).toBe('the whole project')
    expect(scopeWords({ on: 'item', item: 'box' }, links, items)).toBe('box')
    expect(scopeWords({ on: 'link', link: 'buttons-in-box' }, links, items)).toBe('buttons sits in box')
    expect(scopeWords({ on: 'item', item: 'b' }, links, items)).toBe('b (gone)')
    expect(scopeWords({ on: 'link', link: 'old' }, links, items)).toBe('old (gone)')
  })
})

describe('a large reference', () => {
  const told = 'A reference is kept with the project, in .molda/brief/files/, and goes wherever the project goes.'

  test('is said before the yes, over 10 MiB', () => {
    expect(referenceWarning([{ name: 'photo.png', size: 9 * MiB }])).toBeNull()
    expect(referenceWarning([{ name: 'photo.png', size: 10 * MiB }])).toBeNull()
    expect(referenceWarning([{ name: 'photo.png', size: 24 * MiB }])).toBe(`photo.png is 24 MB. ${told}`)
  })

  test('is the largest named, and the others counted', () => {
    const small = { name: 'a.pdf', size: MiB }
    const big = { name: 'b.step', size: 12 * MiB }
    const bigger = { name: 'c.png', size: 30 * MiB }
    expect(referenceWarning([small, big, bigger])).toBe(`c.png is 30 MB, and 1 other file is over 10 MB. ${told}`)
    expect(referenceWarning([big, bigger, { ...big, name: 'd.step' }])).toBe(`c.png is 30 MB, and 2 other files are over 10 MB. ${told}`)
    expect(referenceWarning([])).toBeNull()
  })
})

test('the kinds a person reads, and who writes which', () => {
  expect(KIND_WORDS).toEqual({ words: 'Your words', requirement: 'Requirement', decision: 'Decision', question: 'Question', reference: 'Reference' })
  expect(AGENT_KINDS).toEqual(['requirement', 'decision', 'question', 'reference'])
  expect(PERSON_KINDS).toEqual(['words', 'requirement', 'decision', 'reference'])
})

test('a toolkit is handed an entry without what is the host\'s', () => {
  const full = question('answered', { answer: 'Yes', answeredAt: AT, where: 'list' }, {
    changedAt: AT,
    turn: { prompt: 'p1', conversation: 'c1' },
    from: { by: 'agent', at: AT },
    was: [{ text: 'before', at: AT }],
    verdict: { state: 'unchecked', words: 'Not checked yet', checkedAt: AT }
  })
  const handed = briefEntryOf({ ...full, seq: 3, colour: 'blue' } as Entry)
  expect(handed).toEqual({
    id: 'E7',
    kind: 'question',
    scope: { on: 'project' },
    text: 'Keep it small',
    by: 'agent',
    madeAt: AT,
    changedAt: AT,
    verdict: full.verdict,
    question: { options: ['Yes', 'No'], multi: false, state: 'answered', answer: 'Yes' }
  })
  handed.question!.options.push('Maybe')
  expect(full.question!.options).toEqual(['Yes', 'No'])
})
