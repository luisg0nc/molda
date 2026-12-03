import { describe, expect, test } from 'vitest'
import { systemPrompt } from './prompt'

const toolkit = (n: number) => ({ name: `Toolkit ${n}`, description: `Makes things of kind ${n}, and checks what it made against what was asked.` })

describe('the system prompt', () => {
  test("says the session runs inside MOLDA, how its tools are named, and which tool says what the project is", () => {
    const said = systemPrompt([])
    expect(said).toContain('inside MOLDA')
    expect(said).toContain('mcp__molda__*')
    expect(said).toContain('mcp__molda__project')
  })

  test('says what the brief is, its two tools, and how a question about one thing begins', () => {
    const said = systemPrompt([])
    expect(said).toContain("The brief is the project's entries: mcp__molda__brief reads it, and you write yours with mcp__molda__entry_add.")
    expect(said).toContain('When you ask the person with AskUserQuestion, start a question about one item or link with its id and a colon, as in "box: Lid with screws or a snap fit?".')
  })

  test('lists each toolkit as its name and description', () => {
    const said = systemPrompt([{ name: 'Alpha', description: 'Does one thing.' }, { name: 'Beta', description: 'Does another.' }])
    expect(said.split('\n')).toEqual(expect.arrayContaining(['Alpha: Does one thing.', 'Beta: Does another.']))
    expect(said).not.toContain('No toolkit is loaded.')
  })

  test('says so when no toolkit is loaded', () => {
    expect(systemPrompt([])).toContain('No toolkit is loaded.')
  })

  test('is at most 1100 characters with five toolkits, each of them named', () => {
    const five = [1, 2, 3, 4, 5].map(toolkit)
    const said = systemPrompt(five)
    expect(said.length).toBeLessThanOrEqual(1100)
    for (const { name } of five) expect(said).toContain(`${name}: `)
  })

  // It is read on every turn, and what a toolkit says of itself has no limit of its own.
  test('stays within 1100 characters however much the toolkits say of themselves, on one line each', () => {
    const wordy = [1, 2, 3, 4, 5].map((n) => ({ name: `Toolkit ${n}`, description: `First line.\n${'and more '.repeat(100)}` }))
    const said = systemPrompt(wordy)
    expect(said.length).toBeLessThanOrEqual(1100)
    for (const { name } of wordy) expect(said).toContain(`\n${name}: First line. and more`)
  })

  test('lists the sub-agents by their full names, and says what is never theirs', () => {
    const said = systemPrompt([toolkit(1)], [{ name: 'molda:example:counter', description: 'Counts the words\nof a text.' }])
    expect(said).toContain('Sub-agents you may hand a narrow job to:\nmolda:example:counter: Counts the words of a text.\n')
    expect(said).toContain("A sub-agent does not see this conversation: never hand it a choice that is the person's or that concerns more than one item.")
  })

  test('says nothing of sub-agents when there are none', () => {
    expect(systemPrompt([toolkit(1)], [])).not.toMatch(/sub-agent/i)
    expect(systemPrompt([])).not.toMatch(/sub-agent/i)
  })

  // A name that is cut is one the agent cannot call.
  test('keeps every name it lists whole, in a bounded room, and counts those it has no room for', () => {
    const agent = (n: number) => ({ name: `molda:${`kit-${n}-`.padEnd(31, 'k')}:${'a'.repeat(31)}`, description: 'd'.repeat(300) })
    const alone = systemPrompt([])
    const five = [1, 2, 3, 4, 5].map(agent)
    const said = systemPrompt([], five)
    for (const { name } of five) expect(said).toContain(`${name}: d`)
    expect(said.length - alone.length).toBeLessThanOrEqual(1200)
    const many = systemPrompt([], Array.from({ length: 60 }, (_, n) => agent(n)))
    expect(many.length - alone.length).toBeLessThanOrEqual(1200)
    expect(many).toMatch(/And \d+ more among your sub-agents\./)
  })

  test('stays within 1100 characters with more toolkits than it has room to describe', () => {
    expect(systemPrompt(Array.from({ length: 80 }, (_, n) => toolkit(n))).length).toBeLessThanOrEqual(1100)
  })
})
