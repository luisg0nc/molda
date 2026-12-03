import { beforeEach, describe, expect, test } from 'vitest'
import { z } from 'zod'
import { toolName } from '../../shared/app'
import { fullName, HOST, MAX_FULL_NAME, type RegisteredTool, ToolRefused, ToolRegistry } from './registry'
import { text } from './reply'

const tool = (owner: string, name: string, more: Partial<RegisteredTool> = {}): RegisteredTool => ({ owner, name, description: `${owner} ${name}`, input: {}, run: () => text('ok'), ...more })
const names = (r: ToolRegistry): string[] => r.list().map((t) => fullName(t.owner, t.name))

let r: ToolRegistry
beforeEach(() => {
  r = new ToolRegistry()
})

describe('the tool registry', () => {
  test('a toolkit tool is named <toolkit>_<tool>; a host tool keeps its name', () => {
    expect(fullName('example', 'echo')).toBe('example_echo')
    expect(fullName('molda', 'project')).toBe('project')
  })

  test('the longest full name still fits in 64 characters as the agent names it', () => {
    expect(toolName('x'.repeat(MAX_FULL_NAME))).toHaveLength(64)
  })

  test('add refuses a name that breaks NAME_RULE, a full name over 52 characters, and a full name already taken', () => {
    r.add(tool('example', 'echo'))
    expect(() => r.add(tool('example', 'echo'))).toThrow(/example_echo is already a tool of example/)
    for (const bad of ['Echo', '1echo', '_echo', 'echo-two', 'echo two', '']) expect(() => r.add(tool('example', bad)), bad).toThrow(ToolRefused)
    // `example_` is 8 characters.
    r.add(tool('example', 'a'.repeat(MAX_FULL_NAME - 8)))
    const long = 'a'.repeat(MAX_FULL_NAME - 7)
    expect(() => r.add(tool('example', long))).toThrow(ToolRefused)
    expect(() => r.add(tool('example', long))).toThrow(`example_${long} is longer than 52 characters`)
    expect(names(r)).toHaveLength(2)
  })

  test('a full name taken by another owner says by whom', () => {
    r.add(tool(HOST, 'example_echo'))
    expect(() => r.add(tool('example', 'echo'))).toThrow('example_echo is already a tool of molda')
  })

  test('add refuses an input that cannot be listed to the agent, which would take the whole list with it', () => {
    expect(() => r.add(tool('example', 'when', { input: { at: z.date() } }))).toThrow(ToolRefused)
    expect(() => r.add(tool('example', 'when', { input: { at: z.date() } }))).toThrow(/^example_when has an input that cannot be listed: /)
    expect(names(r)).toEqual([])
  })

  test('removeOwner takes every tool of that owner and no other', () => {
    r.add(tool('example', 'echo'))
    r.add(tool('example', 'ping'))
    r.add(tool('example-two', 'echo'))
    r.add(tool(HOST, 'project'))
    r.removeOwner('example')
    expect(names(r)).toEqual(['project', 'example-two_echo'])
    // The names are free again.
    r.add(tool('example', 'echo'))
    expect(names(r)).toEqual(['project', 'example_echo', 'example-two_echo'])
  })

  test('list of some owners holds no tool of another', () => {
    for (const [owner, name] of [[HOST, 'project'], ['example', 'echo'], ['other', 'echo'], ['example-two', 'echo']]) r.add(tool(owner, name))
    expect(r.list(new Set([HOST, 'example'])).map((t) => fullName(t.owner, t.name))).toEqual(['project', 'example_echo'])
    expect(r.list(new Set())).toEqual([])
    expect(names(r)).toHaveLength(4)
  })

  test('list gives the host tools first, then by owner, then by name', () => {
    for (const [owner, name] of [['zeta', 'a'], ['alpha', 'b'], [HOST, 'show'], ['alpha', 'a'], [HOST, 'project']]) r.add(tool(owner, name))
    expect(names(r)).toEqual(['project', 'show', 'alpha_a', 'alpha_b', 'zeta_a'])
  })
})
