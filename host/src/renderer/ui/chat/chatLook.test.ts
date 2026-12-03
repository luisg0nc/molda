// What the chat's markup says beyond its look: states in words, who speaks, and the send button's names.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ChatItem } from '../../../shared/chat'
import { Composer } from './Composer'
import { ChatItems } from './Items'
import { ToolCard } from './ToolCard'

type Tool = Extract<ChatItem, { kind: 'tool' }>

const tool = (id: string, state: Tool['state'], name = 'Bash'): Tool => ({ kind: 'tool', id, toolUseId: id, name, own: false, input: {}, state, images: [] })
const said = (id: string, text: string): ChatItem => ({ kind: 'text', id, text, streaming: false })
const asked = (id: string, text: string): ChatItem => ({ kind: 'user', id, text, images: [], state: 'sent', at: 0 })
const ended = (id: string): ChatItem => ({ kind: 'turn', id, ok: true, stopped: false, seconds: 2, pulled: {} })

const items = (list: ChatItem[]): string => renderToStaticMarkup(createElement(ChatItems, { items: list, beat: true }))
/** The words a person reads in a piece of markup. */
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()

describe('a tool card', () => {
  const card = (state: Tool['state']): string => renderToStaticMarkup(createElement(ToolCard, { item: tool('t1', state), beat: true }))

  it('says running, done and failed in words of their own, not by colour alone', () => {
    const read = (['running', 'done', 'error'] as const).map((state) => words(card(state)))
    expect(read).toEqual(['Bash running', 'Bash done', 'Bash failed'])
  })

  it('has a mark of its state that is not read out, and is a button named by what the tool did', () => {
    const html = card('done')
    expect(html).toMatch(/<span class="chat-tool-mark" aria-hidden="true"><\/span>/)
    expect(html).toMatch(/<button type="button" class="chat-tool-line" title="Bash" aria-label="Bash" aria-expanded="false">/)
  })

  it('says done for a run of tools drawn as one line', () => {
    const html = items([asked('u1', 'go'), tool('a', 'done'), tool('b', 'done'), tool('c', 'done'), ended('e1')])
    expect(html).toMatch(/chat-fold-head/)
    expect(html).toMatch(/<span class="chat-tool-state">done<\/span>/)
  })
})

describe('a run of calls to one tool, drawn as one line', () => {
  const call = (id: string): ChatItem => ({ ...tool(id, 'done'), name: 'mcp__molda__describe', own: true }) as ChatItem

  it('says the tool in bold and how many calls, once, and is MOLDA\'s own where the tool is', () => {
    const html = items([asked('u1', 'go'), call('a'), call('b'), call('c')])
    expect(words(html)).toContain('MOLDA · describe , 3 calls done')
    expect(html).toContain('<b>MOLDA · describe</b>')
    expect(html).toMatch(/<div class="chat-item chat-tool chat-fold-head" data-kind="fold" data-own="" data-state="done">/)
    expect(html).toContain('aria-label="MOLDA · describe, 3 calls"')
    expect(html).not.toContain('chat-tool-steps')
    // Closed until it is opened: none of its calls is drawn.
    expect(html).not.toContain('data-kind="tool"')
  })
})

describe('who speaks in the chat', () => {
  const bylines = (html: string): number => html.split('class="chat-by"').length - 1

  it('is said once where the agent begins after a prompt, before its tools and its words', () => {
    const html = items([asked('u1', 'go'), tool('a', 'done'), said('s1', 'one'), said('s2', 'two'), ended('e1'), asked('u2', 'again'), said('s3', 'three')])
    expect(bylines(html)).toBe(2)
    expect(html.indexOf('class="chat-by"')).toBeLessThan(html.indexOf('data-kind="tool"'))
  })

  it('stands outside the text, which stays what the agent wrote', () => {
    const html = items([asked('u1', 'go'), said('s1', 'hello')])
    expect(html).toMatch(/<div class="chat-item chat-text" data-kind="text"><div class="md"><p>hello<\/p><\/div><\/div>/)
  })

  it('is not said where the agent has said and done nothing', () => {
    expect(bylines(items([asked('u1', 'go'), { kind: 'note', id: 'n1', tone: 'quiet', text: 'a note' }, ended('e1')]))).toBe(0)
  })
})

describe('the send button', () => {
  const composer = (working: boolean): string => renderToStaticMarkup(createElement(Composer, { sessionId: 's', live: true, working, onSent: () => {} }))
  const send = (html: string): string => /<button[^>]*chat-send[^>]*>.*?<\/button>/.exec(html)?.[0] ?? ''

  it('is the accent round one with an arrow, named Send', () => {
    const button = send(composer(false))
    expect(button).toMatch(/molda-button-accent/)
    expect(button).toMatch(/aria-label="Send"/)
    expect(button).toMatch(/<svg[^>]*aria-hidden="true"/)
    expect(words(button)).toBe('')
  })

  it('says Queue in a word while Claude works', () => {
    const button = send(composer(true))
    expect(words(button)).toBe('Queue')
    expect(button).not.toMatch(/<svg|aria-label/)
  })
})

// `motion.ts` is the one way the window animates: it is still under reduced motion and under test.
describe('the chat’s sheet', () => {
  it('animates nothing of its own', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/chat.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(/@keyframes|\banimation\s*:/)
  })
})
