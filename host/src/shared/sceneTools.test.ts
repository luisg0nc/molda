import { describe, expect, test } from 'vitest'
import type { KeyRow } from './keys'
import { hostKeys, MOST_TOOLS, offerProblem, toolKeys, toolProblem, toolStateAfter, toolStateAtFirst } from './sceneTools'

const hold = { id: 'probe', name: 'Probe', icon: 'icons/probe.svg', type: 'hold' }
const options = [
  { id: 'thin', name: 'Thin' },
  { id: 'wide', name: 'Wide' }
]
const choice = { id: 'size', name: 'Size', icon: 'icons/size.svg', type: 'choice', options }

describe('what a tool has to be', () => {
  test('a hold, a switch and a choice of 2 to 12 options are tools', () => {
    expect(toolProblem(hold, [])).toBeNull()
    expect(toolProblem({ ...hold, type: 'switch', key: 'k', card: { mount: () => () => {} }, changed: () => {} }, [])).toBeNull()
    expect(toolProblem(choice, [])).toBeNull()
    expect(toolProblem({ ...choice, options: Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, name: `O ${i}` })) }, [])).toBeNull()
    expect(toolProblem({ ...choice, options: undefined }, [])).toBeNull()
  })

  test.each([
    ['no object', null, /a tool is an object/],
    ['an id that is not written as a panel id', { ...hold, id: 'Probe' }, /id/],
    ['the id "scene"', { ...hold, id: 'scene' }, /id/],
    ['no name', { ...hold, name: ' ' }, /name/],
    ['a name of 41 characters', { ...hold, name: 'n'.repeat(41) }, /name/],
    ['a name on two lines', { ...hold, name: 'a\nb' }, /name/],
    ['no icon path', { ...hold, icon: undefined }, /icon/],
    ['a type there is not', { ...hold, type: 'press' }, /type/],
    ['a key that is no text', { ...hold, key: 3 }, /key/],
    ['a choice with an empty list of options', { ...choice, options: [] }, /2 to 12 options/],
    ['a choice with one option', { ...choice, options: options.slice(0, 1) }, /2 to 12 options/],
    ['a choice with 13 options', { ...choice, options: Array.from({ length: 13 }, (_, i) => ({ id: `o${i}`, name: 'O' })) }, /2 to 12 options/],
    ['an option with a bad id', { ...choice, options: [options[0], { id: 'A B', name: 'x' }] }, /option/],
    ['an option with no name', { ...choice, options: [options[0], { id: 'b' }] }, /option/],
    ['two options with one id', { ...choice, options: [options[0], options[0]] }, /twice/],
    ['options on a hold', { ...hold, options }, /only a choice/],
    ['options on a switch', { ...hold, type: 'switch', options }, /only a choice/],
    ['a card with no mount', { ...hold, card: {} }, /card/],
    ['a changed that is no function', { ...hold, changed: 'x' }, /changed/]
  ])('%s is refused', (_what, def, why) => {
    expect(toolProblem(def, [])).toMatch(why)
  })

  test('an id is once for a kind, and a kind has at most 12 tools', () => {
    expect(toolProblem(hold, ['probe'])).toMatch(/once/)
    const full = Array.from({ length: MOST_TOOLS }, (_, i) => `t${i}`)
    expect(MOST_TOOLS).toBe(12)
    expect(toolProblem(hold, full.slice(1))).toBeNull()
    expect(toolProblem(hold, full)).toMatch(/at most 12/)
  })
})

describe("a tool's state", () => {
  test('begins not active, and a choice with its first option', () => {
    expect(toolStateAtFirst(hold as never)).toEqual({ active: false })
    expect(toolStateAtFirst(choice as never)).toEqual({ active: false, choice: 'thin' })
    expect(toolStateAtFirst({ type: 'choice', options: [] })).toEqual({ active: false })
    expect(toolStateAtFirst({ type: 'choice' })).toEqual({ active: false })
  })

  test('a change keeps what it does not name, and what was read can be set as it is', () => {
    expect(toolStateAfter(hold as never, { active: false }, { active: true })).toEqual({ active: true })
    expect(toolStateAfter(hold as never, { active: true }, {})).toEqual({ active: true })
    expect(toolStateAfter(choice as never, { active: false, choice: 'thin' }, { choice: 'wide' })).toEqual({ active: false, choice: 'wide' })
    expect(toolStateAfter(choice as never, { active: false, choice: 'wide' }, { active: false, choice: 'wide' })).toEqual({ active: false, choice: 'wide' })
  })

  test.each([
    ['no object', hold, 'on'],
    ['a field there is not', hold, { held: true }],
    ['an active that is no boolean', hold, { active: 'yes' }],
    ['a choice for a hold', hold, { choice: 'thin' }],
    ['a choice there is not', choice, { choice: 'huge' }],
    ['a choice made active', choice, { active: true }]
  ])('%s throws', (_what, def, change) => {
    expect(() => toolStateAfter(def as never, toolStateAtFirst(def as never), change as never)).toThrow()
  })
})

describe('what an offer has to be', () => {
  test('hiding, words, options of a choice and nothing at all are offers', () => {
    for (const offer of [{}, { shown: false }, { off: 'This part has one layout.' }, { off: 'x'.repeat(120) }, { shown: false, off: 'unused' }]) {
      expect(offerProblem(offer, 'hold')).toBeNull()
    }
    expect(offerProblem({ options }, 'choice')).toBeNull()
    expect(offerProblem({ options: Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, name: 'O' })) }, 'choice')).toBeNull()
  })

  test.each([
    ['no object', 'x', 'hold', /object/],
    ['a field there is not', { hidden: true }, 'hold', /no "hidden"/],
    ['shown: true', { shown: true }, 'hold', /shown/],
    ['words that are no text', { off: 3 }, 'hold', /off/],
    ['empty words', { off: ' ' }, 'hold', /off/],
    ['words of 121 characters', { off: 'x'.repeat(121) }, 'hold', /off/],
    ['words on two lines', { off: 'a\nb' }, 'hold', /off/],
    ['options on a switch', { options }, 'switch', /choice/],
    ['one option', { options: options.slice(0, 1) }, 'choice', /2 to 12/],
    ['13 options', { options: Array.from({ length: 13 }, (_, i) => ({ id: `o${i}`, name: 'O' })) }, 'choice', /2 to 12/],
    ['an option with a bad id', { options: [options[0], { id: 'A B', name: 'x' }] }, 'choice', /option/],
    ['an id twice', { options: [options[0], options[0]] }, 'choice', /twice/]
  ])('%s is refused', (_what, offer, type, why) => {
    expect(offerProblem(offer, type as never)).toMatch(why)
  })
})

describe('keys', () => {
  const asked = (id: string, key?: string) => ({ id, key })

  test('a letter is its capital, and the first to ask has it', () => {
    const { keys, dropped } = toolKeys([asked('a', 'k'), asked('b', 'K'), asked('c'), asked('d', '?')], new Set())
    expect([...keys]).toEqual([
      ['a', 'K'],
      ['d', '?']
    ])
    expect(dropped.map((one) => one.id)).toEqual(['b'])
  })

  test("the host's keys win, every digit is the host's, and what is not one character is no key", () => {
    const { keys, dropped } = toolKeys([asked('a', 'v'), asked('b', '7'), asked('c', 'Escape'), asked('d', ' '), asked('e', 'Ctrl+K'), asked('f', '')], new Set(['V']))
    expect(keys.size).toBe(0)
    expect(dropped.map((one) => one.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    for (const one of dropped) expect(one.why).not.toBe('')
  })

  test("the host's keys are those it hears everywhere and those it hears on a view", () => {
    const rows = [
      { id: 'a', keys: ['V', 'Shift+1'], does: '', scope: 'view' },
      { id: 'b', keys: ['F12'], does: '', scope: 'global' },
      { id: 'c', keys: ['Q'], does: '', scope: 'composer' }
    ] as unknown as KeyRow[]
    expect([...hostKeys(rows)].sort()).toEqual(['F12', 'Shift+1', 'V'])
  })
})
