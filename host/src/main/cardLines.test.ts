import type { ItemInfo, KindDef } from '@molda/sdk'
import { beforeEach, describe, expect, test } from 'vitest'
import { CARD_LINE_LIMIT, CardLines, type CardLinesDeps, oneCardLine } from './cardLines'

const project = { id: 'p1', dir: '/p', name: 'p' }

describe('oneCardLine', () => {
  test('makes runs of whitespace one space and trims', () => {
    expect(oneCardLine('a\n\n  b')).toBe('a b')
    expect(oneCardLine('  3 things \t')).toBe('3 things')
  })

  test('cuts to 60 characters, the last being an ellipsis, however long the answer', () => {
    const cut = oneCardLine('word\n'.repeat(2000))!
    expect(cut).toHaveLength(CARD_LINE_LIMIT)
    expect(cut.endsWith('…')).toBe(true)
    expect(oneCardLine('x'.repeat(60))).toBe('x'.repeat(60))
  })

  test('is null for nothing, and for what is no text', () => {
    for (const none of ['', '  ', '\n\t', null, undefined, 3, {}, ['a'], true]) expect(oneCardLine(none)).toBeNull()
  })
})

describe('CardLines', () => {
  let kinds: Map<string, KindDef>
  let logged: string[]
  let told: string[]
  let lines: CardLines
  const make = (over: Partial<CardLinesDeps> = {}): CardLines => {
    const made = new CardLines({
      find: async (projectId, itemId) => {
        const kind = kinds.get(itemId)
        if (!kind) return null
        const item: ItemInfo = { id: itemId, toolkit: itemId.split('-')[0], kind: kind.kind, dir: `/p/${itemId}` }
        return { project: { ...project, id: projectId }, item, kind }
      },
      log: (toolkit, line) => void logged.push(`${toolkit}: ${line}`),
      ...over
    })
    made.onChange((projectId, itemId) => void told.push(`${projectId}/${itemId}`))
    return made
  }
  const kind = (cardLine: KindDef['cardLine'], name = 'note'): KindDef => ({ kind: name, name, cardLine })

  beforeEach(() => {
    kinds = new Map()
    logged = []
    told = []
    lines = make()
  })

  test('an ask keeps the kind\'s line and tells once; the same line again tells nothing', async () => {
    kinds.set('t-a', kind(() => '3 things'))
    expect(lines.of('p1', 't-a')).toBeUndefined()
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBe('3 things')
    expect(told).toEqual(['p1/t-a'])
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(told).toEqual(['p1/t-a'])
  })

  test('a changed line is told again, and a null one drops the line and tells', async () => {
    let answer: string | null = 'one'
    kinds.set('t-a', kind(() => answer))
    lines.ask('p1', 't-a')
    await lines.settled()
    answer = '  two\n words '
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBe('two words')
    answer = null
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(told).toHaveLength(3)
  })

  test('the kind is given the item, the project and a signal', async () => {
    const seen: unknown[] = []
    kinds.set('t-a', kind((item, ctx) => (seen.push(item.id, ctx.project.id, ctx.signal.aborted), 'x')))
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(seen).toEqual(['t-a', 'p1', false])
  })

  test('an item that is not ready, or whose kind has no cardLine, has none', async () => {
    kinds.set('t-b', { kind: 'note', name: 'Note' })
    lines.ask('p1', 't-b')
    lines.ask('p1', 'nobody')
    await lines.settled()
    expect(lines.of('p1', 't-b')).toBeUndefined()
    expect(told).toEqual([])
    expect(logged).toEqual([])
  })

  test('an item that is no longer ready loses its line, and that is told', async () => {
    kinds.set('t-a', kind(() => 'x'))
    lines.ask('p1', 't-a')
    await lines.settled()
    kinds.delete('t-a')
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(told).toEqual(['p1/t-a', 'p1/t-a'])
  })

  test('a kind that throws, answers what is no text, or is slow keeps no line, and is logged once for the toolkit and kind', async () => {
    const slow = make({ timeoutMs: 20 })
    let signal: AbortSignal | undefined
    kinds.set('t-a', kind(() => {
      throw new Error('boom')
    }, 'a'))
    kinds.set('t-b', kind(() => 3 as never, 'b'))
    kinds.set('t-c', kind((_item, ctx) => ((signal = ctx.signal), new Promise<string>(() => {})), 'c'))
    for (let n = 0; n < 3; n++) {
      for (const id of ['t-a', 't-b']) lines.ask('p1', id)
      await lines.settled()
    }
    for (let n = 0; n < 2; n++) {
      slow.ask('p1', 't-c')
      await slow.settled()
    }
    for (const id of ['t-a', 't-b', 't-c']) expect(lines.of('p1', id)).toBeUndefined()
    expect(signal?.aborted).toBe(true)
    expect(logged).toHaveLength(3)
    expect(logged.some((line) => line.includes('boom'))).toBe(true)
    expect(told).toEqual([])
  })

  test('a failure drops the line it had', async () => {
    let fail = false
    kinds.set('t-a', kind(() => {
      if (fail) throw new Error('boom')
      return 'x'
    }))
    lines.ask('p1', 't-a')
    await lines.settled()
    fail = true
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(told).toHaveLength(2)
  })

  test('100 asks while one runs make two calls of the kind, never two at once', async () => {
    let calls = 0
    let now = 0
    let most = 0
    let release!: () => void
    kinds.set('t-a', kind(async () => {
      calls++
      most = Math.max(most, ++now)
      await new Promise<void>((done) => (release = done))
      now--
      return `call ${calls}`
    }))
    for (let n = 0; n < 100; n++) lines.ask('p1', 't-a')
    await new Promise((done) => setTimeout(done, 5))
    expect(calls).toBe(1)
    release()
    await new Promise((done) => setTimeout(done, 5))
    expect(calls).toBe(2)
    release()
    await lines.settled()
    expect(calls).toBe(2)
    expect(most).toBe(1)
    expect(lines.of('p1', 't-a')).toBe('call 2')
  })

  test('release aborts what runs for a toolkit and drops its lines only, telling of them', async () => {
    kinds.set('t-a', kind(() => 'a'))
    kinds.set('u-a', kind(() => 'u'))
    let signal: AbortSignal | undefined
    kinds.set('t-slow', kind((_item, ctx) => ((signal = ctx.signal), new Promise<string>(() => {}))))
    lines.ask('p1', 't-a')
    lines.ask('p1', 'u-a')
    await new Promise((done) => setTimeout(done, 5))
    lines.ask('p1', 't-slow')
    await new Promise((done) => setTimeout(done, 5))
    told = []
    lines.release('t')
    expect(signal?.aborted).toBe(true)
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(lines.of('p1', 'u-a')).toBe('u')
    expect(told).toEqual(['p1/t-a'])
    await lines.settled()
  })

  test('closed drops a project\'s lines and aborts its asks, and tells nothing', async () => {
    kinds.set('t-a', kind(() => 'a'))
    let signal: AbortSignal | undefined
    kinds.set('t-slow', kind((_item, ctx) => ((signal = ctx.signal), new Promise<string>(() => {}))))
    lines.ask('p1', 't-a')
    lines.ask('p2', 't-a')
    await new Promise((done) => setTimeout(done, 5))
    lines.ask('p1', 't-slow')
    await new Promise((done) => setTimeout(done, 5))
    told = []
    lines.closed('p1')
    expect(signal?.aborted).toBe(true)
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(lines.of('p2', 't-a')).toBe('a')
    expect(told).toEqual([])
    await lines.settled()
  })

  test('an answer that lands after closed or release is not kept', async () => {
    const finish: Array<(line: string) => void> = []
    kinds.set('t-a', kind(() => new Promise<string>((done) => finish.push(done))))
    lines.ask('p1', 't-a')
    await new Promise((done) => setTimeout(done, 5))
    lines.closed('p1')
    finish[0]('late')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBeUndefined()
    lines.ask('p1', 't-a')
    await new Promise((done) => setTimeout(done, 5))
    lines.release('t')
    finish[1]('late')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(told).toEqual([])
  })

  test('an ask made after a release is answered, by the kind as it is then', async () => {
    kinds.set('t-a', kind(() => 'again'))
    lines.release('t')
    lines.ask('p1', 't-a')
    await lines.settled()
    expect(lines.of('p1', 't-a')).toBe('again')
  })

  test('keep drops the lines of items that stay no more, and tells', async () => {
    kinds.set('t-a', kind(() => 'a'))
    kinds.set('t-b', kind(() => 'b'))
    lines.ask('p1', 't-a')
    lines.ask('p1', 't-b')
    await lines.settled()
    told = []
    lines.keep('p1', (itemId) => itemId !== 't-a')
    expect(lines.of('p1', 't-a')).toBeUndefined()
    expect(lines.of('p1', 't-b')).toBe('b')
    expect(told).toEqual(['p1/t-a'])
  })
})
