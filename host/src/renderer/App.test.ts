import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { plainText } from '../test/plainText'
import { App } from './App'
import { actions, store } from './state/store'

// A server render reads a store's first state: these tests read the one there is now.
vi.mock('zustand', async (original) => ({ ...(await original<typeof import('zustand')>()), useStore: (api: { getState(): unknown }, pick: (s: unknown) => unknown) => pick(api.getState()) }))

const draw = (): string => renderToStaticMarkup(createElement(App))

beforeEach(() => {
  actions.reset()
  vi.stubGlobal('window', { molda: {} })
})
afterEach(() => vi.unstubAllGlobals())

describe('the window with no project open', () => {
  it('has a bar with MOLDA and the three rooms, the one on show marked', () => {
    const html = draw()
    expect(plainText(html)).toContain('MOLDA')
    for (const room of ['Projects', 'Shelf', 'Toolkits']) expect(html).toMatch(new RegExp(`<a [^>]*class="bar-room"[^>]*>${room}</a>`))
    expect(html).toMatch(/aria-current="page"[^>]*>Projects</)
    expect(html.match(/aria-current/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Close"')
    expect(plainText(html)).not.toContain('Close project')
  })

  it('has a Shelf room, which says what it is for and offers another folder', () => {
    actions.showRoom('shelf')
    expect(draw()).toMatch(/<h1[^>]*>Shelf<\/h1>/)
    expect(plainText(draw())).toContain('What you keep to use again, in any project.')
    expect(draw()).toMatch(/<button[^>]*>Change folder<\/button>/)
  })

  it('has a Toolkits room', () => {
    actions.showRoom('toolkits')
    expect(draw()).toMatch(/<h1[^>]*>Toolkits<\/h1>/)
  })
})

describe('the window with a project open', () => {
  beforeEach(() => actions.openProject({ id: 'p1', dir: '/tmp/work/lamp', name: 'lamp' }))

  it('has the name as the button of its panel and the project\'s pages in the bar, and no rooms', () => {
    const bar = draw().split('</header>')[0]!
    expect(bar).toMatch(/<button[^>]*class="title-project" title="\/tmp\/work\/lamp \(Ctrl\+Shift\+P\)" aria-haspopup="dialog" aria-expanded="false"><span class="title-project-name">lamp<\/span><svg class="chevron"/)
    // What is set about the project is in the panel.
    expect(plainText(bar)).not.toContain('Rename')
    expect(plainText(bar)).not.toContain('Close project')
    expect(bar).toMatch(/<nav [^>]*aria-label="Project"/)
    expect(bar).toMatch(/aria-current="page"[^>]*>Map</)
    expect(bar).not.toContain('aria-label="Rooms"')
  })

  it('has the chat as its body, which starts nothing until the person acts', () => {
    const html = draw()
    expect(html).toContain('>New session</button>')
    expect(html).not.toContain('>Resume</button>')
  })

  it("has the session's state on the left of the status line and the usage meter on the right", () => {
    const status = draw().split('<footer')[1]!
    expect(plainText(`<footer${status}`)).toBe('No sessionUsage')
    expect(store.getState().session).toBeNull()
  })
})
