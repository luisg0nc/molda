import type { Legend } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { readAnswer } from './answer'

const legend: Legend = {
  label: 'Height',
  unit: 'mm',
  min: 0,
  max: 42,
  ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }]
}
const scene = { glb: '/out/a.glb', refs: '/out/refs.json', version: '1' }

describe("a build's scene", () => {
  test('keeps its legend and that it covers', () => {
    const read = readAnswer({ ok: true, verdict: 'Made', scene: { ...scene, legend, covers: true } })
    expect(read?.answer.scene).toStrictEqual({ ...scene, legend, covers: true })
  })

  test('with neither says neither', () => {
    expect(readAnswer({ ok: true, verdict: 'Made', scene })?.answer.scene).toStrictEqual(scene)
  })

  test('takes no `covers` but true', () => {
    expect(readAnswer({ ok: true, verdict: 'Made', scene: { ...scene, covers: false } })).toBeNull()
  })

  test("a toolkit cannot say what a build read", () => {
    expect(readAnswer({ ok: true, verdict: 'Made', reads: { a: 1 } })?.answer).not.toHaveProperty('reads')
  })
})

describe("a build's card", () => {
  test('is kept as it was answered', () => {
    expect(readAnswer({ ok: true, verdict: 'Made', card: '/out/card.svg' })?.answer.card).toBe('/out/card.svg')
  })

  test('is none when the answer has none', () => {
    expect(readAnswer({ ok: true, verdict: 'Made' })?.answer).not.toHaveProperty('card')
  })

  test('null is none, as an absent one is', () => {
    const read = readAnswer({ ok: true, verdict: 'Made', card: null })
    expect(read).not.toBeNull()
    expect(read?.answer).not.toHaveProperty('card')
  })

  test('an empty one is read, for the build to refuse in the card words', () => {
    expect(readAnswer({ ok: true, verdict: 'Made', card: '' })?.answer.card).toBe('')
  })

  test('a path that is no text is no answer', () => {
    expect(readAnswer({ ok: true, verdict: 'Made', card: 3 })).toBeNull()
  })
})
