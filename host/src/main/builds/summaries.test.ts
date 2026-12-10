import type { BuildRecord } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { PromptRow } from '../../shared/chat'
import { PROMPT_SAID_MOST } from '../../shared/compare'
import { buildSummaries } from './summaries'

const record = (number: number, over: Partial<BuildRecord> = {}): BuildRecord => ({
  item: 'box',
  number,
  status: 'ok',
  verdict: `made ${number}`,
  startedAt: '2026-03-01T10:00:00.000Z',
  endedAt: `2026-03-01T10:00:0${number}.000Z`,
  problems: [],
  sources: { 'part.txt': 'aa' },
  kept: true,
  counts: { error: 0, warning: 0, info: 0 },
  ...over
})

const prompt = (number: number, id: string, text: string): PromptRow => ({ conversation: 'c1', id, number, text, at: number })

describe('the builds of an item as the window lists them', () => {
  test('say when each ended and what changed, with the count past the ones named', () => {
    const [listed] = buildSummaries([record(2, { changed: ['a.txt', 'sub/b.txt'], changedMore: 7 })], [])
    expect(listed).toMatchObject({ number: 2, endedAt: '2026-03-01T10:00:02.000Z', changed: ['a.txt', 'sub/b.txt'], changedMore: 7 })
  })

  test('tell nothing changed from a record that does not say', () => {
    const [same, unknown] = buildSummaries([record(2, { changed: [] }), record(1)], [])
    expect(same.changed).toEqual([])
    expect('changed' in unknown).toBe(false)
  })

  test("have the prompt's number and its first words from the chat's log", () => {
    const long = `Round the corners of the lid\n\nand then ${'make it taller '.repeat(20)}`
    const [listed] = buildSummaries([record(1, { cause: { by: 'agent', turn: { prompt: 'u7' } } })], [prompt(12, 'u7', long)])
    expect(listed.prompt).toBe(12)
    expect(listed.promptSaid!.startsWith('Round the corners of the lid and then make it taller')).toBe(true)
    expect(listed.promptSaid!.length).toBeLessThanOrEqual(PROMPT_SAID_MOST + 1)
    expect(listed.promptSaid!.endsWith('…')).toBe(true)
  })

  test('have no words where the log has no such prompt, whatever the record holds', () => {
    // No record has a prompt's words: one that was made to is not believed.
    const cause = { by: 'agent', turn: { prompt: 'gone', text: 'from the record' }, text: 'from the record' } as never
    const [listed] = buildSummaries([record(1, { cause })], [prompt(1, 'u1', 'another')])
    expect(listed.prompt).toBeUndefined()
    expect(listed.promptSaid).toBeUndefined()
  })

  test('have no words of a prompt that is empty', () => {
    const [listed] = buildSummaries([record(1, { cause: { by: 'agent', turn: { prompt: 'u1' } } })], [prompt(1, 'u1', '  \n ')])
    expect(listed).toMatchObject({ prompt: 1 })
    expect('promptSaid' in listed).toBe(false)
  })

  test("have the version of the toolkit that made each, where the record's line says one", () => {
    const [newer, older] = buildSummaries([record(2), record(1)], [], (number) => (number === 2 ? '1.1.0' : undefined))
    expect(newer.toolkitVersion).toBe('1.1.0')
    expect('toolkitVersion' in older).toBe(false)
  })

  test('say a build ran in a container, by its image, where the newest good build did not run in that one', () => {
    const where: Record<number, string> = { 4: 'native', 3: 'container:0123456789ab', 2: 'container:0123456789ab', 1: 'native' }
    const listed = buildSummaries([record(4), record(3, { status: 'failed' }), record(2), record(1)], [], () => undefined, (n) => where[n])
    expect(listed.map((one) => one.container)).toEqual([undefined, '0123456789ab', '0123456789ab', undefined])
    // Where the newest good one ran in it too, none says so; a line with none says nothing.
    const same = buildSummaries([record(3, { status: 'failed' }), record(2), record(1)], [], () => undefined, (n) => where[n])
    expect(same.map((one) => one.container)).toEqual([undefined, undefined, undefined])
    expect(buildSummaries([record(2), record(1)], []).map((one) => 'container' in one)).toEqual([false, false])
  })

  describe('say which item a build was made because of', () => {
    const reads = { by: 'reads' as const }
    const of = (records: BuildRecord[]) => buildSummaries(records, [])[0].readsChanged

    test('the ones it read a newer build of than the build before did, and the ones it did not read before', () => {
      expect(of([record(2, { cause: reads, reads: { a: 4, b: 2, c: 1 } }), record(1, { reads: { a: 3, b: 2 } })])).toEqual(['a', 'c'])
    })

    test('looking past a build before that read nothing, such as one the host recorded for a fault', () => {
      expect(of([record(3, { cause: reads, reads: { a: 4, b: 2 } }), record(2, { status: 'failed' }), record(1, { reads: { a: 4, b: 1 } })])).toEqual(['b'])
    })

    test('the one it reads no more, when none of the others is newer', () => {
      expect(of([record(2, { cause: reads, reads: { a: 4 } }), record(1, { reads: { a: 4, b: 2 } })])).toEqual(['b'])
    })

    test('none where the record read nothing', () => {
      expect(of([record(2, { status: 'failed', cause: reads }), record(1, { reads: { a: 4 } })])).toBeUndefined()
    })

    test('of no other cause', () => {
      expect(of([record(2, { cause: { by: 'person' }, reads: { a: 5 } }), record(1, { reads: { a: 4 } })])).toBeUndefined()
    })
  })
})
