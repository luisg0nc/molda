import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { AgentMark } from './AgentMark'

const RENDERER = resolve(__dirname, '../..')
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? sources(path) : /\.(tsx?|css|html)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })

describe("the agent's mark at the top of the chat", () => {
  test('is the picture, with the name as what it is called and its tooltip', () => {
    const html = renderToStaticMarkup(<AgentMark replaced={false} />)
    expect(html).toMatch(/^<img [^>]*\/>$/)
    expect(html).toContain('alt="Claude Code"')
    expect(html).toContain('title="Claude Code"')
    expect(html).toMatch(/src="[^"]*(claude-code-mark|data:image\/svg\+xml)/)
  })

  // Another command is another agent, as far as the window knows; and until main has said, it may be one.
  test.each([true, null])('is the words alone when the agent command is replaced, or not yet known (%j)', (replaced) => {
    expect(renderToStaticMarkup(<AgentMark replaced={replaced} />)).toBe('Claude Code')
  })

  test('is one file, which this component alone draws, so it is changed in one place', () => {
    const using = sources(RENDERER).filter((path) => readFileSync(path, 'utf8').includes('claude-code-mark'))
    expect(using).toEqual([join(RENDERER, 'ui/chat/AgentMark.tsx')])
    expect(readdirSync(join(RENDERER, 'assets'))).toEqual(['claude-code-mark.svg'])
  })

  test('keeps its own colour: no sheet tints, fades or filters it', () => {
    const rules = sources(RENDERER)
      .filter((path) => path.endsWith('.css'))
      .flatMap((path) => [...readFileSync(path, 'utf8').matchAll(/[^{}]*\.agent-mark[^{}]*\{([^}]*)\}/g)].map((m) => m[1]!))
    expect(rules.length).toBeGreaterThan(0)
    expect(rules.join(';')).not.toMatch(/filter|opacity|color|background|mix-blend|mask/)
  })

  test("is Anthropic's, and NOTICE says so", () => {
    const notice = readFileSync(resolve(RENDERER, '../../../NOTICE'), 'utf8').replace(/\s+/g, ' ')
    expect(notice).toMatch(/Claude Code's pixel mark .*Anthropic's.* name the agent .*chat runs/)
  })
})
