import { beforeEach, expect, it, vi } from 'vitest'
import { animate } from '../motion'
import { hang } from './hang'

vi.mock('../motion', () => ({ animate: vi.fn(() => null) }))

beforeEach(() => vi.mocked(animate).mockClear())

/** An element that holds these. */
const holding = (...found: object[]): ParentNode => ({ querySelectorAll: () => found }) as unknown as ParentNode

interface Asked {
  targets: object[]
  translateY: { from: number; to: number }
  rotate?: unknown
  opacity: { from: number; to: number }
  delay: (one: object, i: number) => number
  ease: string
}

it('brings each tag in, one after another, plainly, through motion.ts, ending where the sheet has it', () => {
  const tags = [{}, {}, {}]
  hang(holding(...tags), '.molda-tag')
  expect(animate).toHaveBeenCalledTimes(1)
  const asked = vi.mocked(animate).mock.calls[0]![0] as unknown as Asked
  expect(asked.targets).toEqual(tags)
  // Each starts somewhere else and ends in its place: with motion off nothing is missing from the page.
  expect(asked.translateY.to).toBe(0)
  expect(asked.opacity).toEqual({ from: 0, to: 1 })
  // Nothing swings or bounces: there is no pin to hang from.
  expect(asked.rotate).toBeUndefined()
  expect(asked.ease).not.toMatch(/elastic|back|bounce/i)
  expect(asked.delay(tags[2]!, 2)).toBeGreaterThan(asked.delay(tags[1]!, 1))
  // A long list does not keep the last of it waiting.
  expect(asked.delay(tags[2]!, 40)).toBe(asked.delay(tags[2]!, 8))
})

it('asks for nothing where there is nothing to hang', () => {
  hang(holding(), '.molda-tag')
  expect(animate).not.toHaveBeenCalled()
})
