import { describe, expect, test } from 'vitest'
import { blockers, rootOf, setupSteps, waitingFor } from './readiness'
import type { CheckState } from './toolkits'

const ok: CheckState = { id: 'a', label: 'A is here', ok: true }
const bad: CheckState = { id: 'b', label: 'B is not here', ok: false }
const setUp: CheckState = { id: 's', label: 'S is not made', ok: false, setup: true, action: { id: 'make', label: 'Make it now' } }
const after = (id: string, target: string, more: Partial<CheckState> = {}): CheckState => ({ id, label: `${id} cannot be judged`, ok: false, waitsFor: target, ...more })

describe('what a check waits for', () => {
  test('is its direct target, and a check that waits for nothing has none', () => {
    const checks = [setUp, after('c', 's'), after('d', 'c')]
    expect(waitingFor(checks[2], checks)).toBe(checks[1])
    expect(waitingFor(setUp, checks)).toBeUndefined()
  })

  test('the end of a chain of three is the check that waits for none', () => {
    const checks = [setUp, after('c', 's'), after('d', 'c')]
    expect(rootOf(checks[2], checks)).toBe(setUp)
    expect(rootOf(setUp, checks)).toBe(setUp)
  })
})

describe('what stands in the way of a toolkit', () => {
  test('is each required check that failed and waits for none', () => {
    expect(blockers([ok, bad, setUp, after('c', 's')])).toEqual([bad, setUp])
  })

  test('is not an optional check, nor what waits for one and is optional itself', () => {
    expect(blockers([{ ...bad, optional: true }, after('c', 'b', { optional: true })])).toEqual([])
  })

  test('is the end of the chain of a required check, also when that end is optional, and once', () => {
    const end: CheckState = { ...setUp, optional: true }
    expect(blockers([end, after('c', 's'), after('d', 'c')])).toEqual([end])
  })
})

describe('the setup steps of a toolkit that is not set up yet', () => {
  test('are those of its blockers, when every one is a setup step', () => {
    expect(setupSteps([ok, setUp, after('c', 's'), { ...bad, optional: true }])).toEqual([setUp])
  })

  test('are none where one required failure is not a setup step', () => {
    expect(setupSteps([setUp, bad])).toBeNull()
    expect(setupSteps([bad])).toBeNull()
  })

  test('are none where nothing stands in the way, an optional setup step included', () => {
    expect(setupSteps([ok])).toBeNull()
    expect(setupSteps([{ ...setUp, optional: true }])).toBeNull()
  })

  test('are judged at the end of a chain that ends at an optional check', () => {
    expect(setupSteps([{ ...bad, optional: true }, after('c', 'b')])).toBeNull()
    expect(setupSteps([{ ...setUp, optional: true }, after('c', 's')])).toEqual([{ ...setUp, optional: true }])
  })
})
