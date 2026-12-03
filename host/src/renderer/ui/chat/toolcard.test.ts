import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { type ChatItem, toolLabel } from '../../../shared/chat'
import { ToolCard, labelParts } from './ToolCard'

type Tool = Extract<ChatItem, { kind: 'tool' }>
const word = (state: Tool['state']): string => {
  const item: Tool = { kind: 'tool', id: 'i1', toolUseId: 't1', name: 'ExitPlanMode', own: false, input: {}, state, images: [] }
  const out = renderToStaticMarkup(createElement(ToolCard, { item, beat: false }))
  return /<span class="chat-tool-state">(?:<[^>]*>)*([^<]*)<\/span>/.exec(out)?.[1] ?? ''
}

describe('the word on a tool card', () => {
  it('says denied and cancelled as they are, failed only for an error, and done for a tool that went well', () => {
    expect([word('denied'), word('cancelled'), word('error'), word('stopped'), word('running'), word('done')]).toEqual(['denied', 'cancelled', 'failed', 'stopped', 'running', 'done'])
  })
})

describe('the bold word of a tool chip', () => {
  it('is the file of a Read, the name of the others, and MOLDA\'s own name before its hint', () => {
    expect(labelParts('Read', 'Read airbox.py', false)).toEqual(['Read ', 'airbox.py', ''])
    expect(labelParts('Edit', 'Edit airbox.py', false)).toEqual(['', 'Edit', ' airbox.py'])
    expect(labelParts('Bash', 'Bash: ls -la', false)).toEqual(['', 'Bash', ': ls -la'])
    expect(labelParts('mcp__molda__project', 'MOLDA · project', true)).toEqual(['', 'MOLDA · project', ''])
    expect(labelParts('ExitPlanMode', 'ExitPlanMode', false)).toEqual(['', 'ExitPlanMode', ''])
  })
})

describe('the line of a card that stands for something with a name', () => {
  it("says which skill a Skill is, with the name in bold", () => {
    const label = toolLabel('Skill', { skill: 'a-plugin:a-skill', args: 'x' })
    expect(label).toBe('Skill a-plugin:a-skill')
    expect(labelParts('Skill', label, false)).toEqual(['Skill ', 'a-plugin:a-skill', ''])
    expect(toolLabel('Skill', {})).toBe('Skill')
    expect(labelParts('Skill', 'Skill', false)).toEqual(['', 'Skill', ''])
  })

  it("says which sub-agent a card is of, by either name the CLI gives the tool that starts one", () => {
    for (const name of ['Task', 'Agent']) {
      expect(toolLabel(name, { subagent_type: 'reviewer', description: 'Read the branch', prompt: 'p' })).toBe(`${name} reviewer: Read the branch`)
      expect(toolLabel(name, { description: 'Read the branch' })).toBe(`${name}: Read the branch`)
      expect(toolLabel(name, { subagent_type: 'reviewer' })).toBe(`${name} reviewer`)
      expect(toolLabel(name, {})).toBe(name)
    }
  })

  it('keeps a long name of one to a line', () => {
    expect(toolLabel('Skill', { skill: `${'s'.repeat(200)}\nmore` })).toBe(`Skill ${'s'.repeat(80)}`)
    expect(toolLabel('Task', { subagent_type: 'a\nb', description: 'd' })).toBe('Task a: d')
  })
})
