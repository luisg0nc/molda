import { describe, expect, test } from 'vitest'
import { ToolCalls } from './calls'

describe("whether a toolkit has a tool's call running", () => {
  test('is so from its beginning to its end, for that toolkit in that project', () => {
    const calls = new ToolCalls()
    expect(calls.running('example', 'p1')).toBe(false)
    const call = calls.begin('example', 'p1', true, undefined, 'tool')
    expect(calls.running('example', 'p1')).toBe(true)
    expect(calls.running('other', 'p1')).toBe(false)
    expect(calls.running('example', 'p2')).toBe(false)
    call.over()
    expect(calls.running('example', 'p1')).toBe(false)
  })

  test('is not so of a call that is no tool of the agent’s, such as a check the app runs', () => {
    const calls = new ToolCalls()
    calls.begin('example', 'p1', true)
    expect(calls.running('example', 'p1')).toBe(false)
  })

  test('is not so of one that was given up, though it has not ended', () => {
    const calls = new ToolCalls()
    const request = new AbortController()
    calls.begin('example', 'p1', true, request.signal, 'tool')
    request.abort()
    expect(calls.running('example', 'p1')).toBe(false)
    calls.begin('example', 'p1', true, undefined, 'tool')
    calls.cancelOwner('example')
    expect(calls.running('example', 'p1')).toBe(false)
  })
})
