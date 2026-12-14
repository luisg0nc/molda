import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { plainText } from '../../test/plainText'
import { ProjectToolkits, type ProjectToolkitsProps } from './ProjectToolkits'

const nothing = (): void => {}
const draw = (over: Partial<ProjectToolkitsProps> = {}): string =>
  renderToStaticMarkup(<ProjectToolkits toolkits={[]} busy={false} problem={null} offerRestart={false} onSet={nothing} onRestart={nothing} onNewChat={nothing} onOpen={nothing} onRoom={nothing} {...over} />)

describe('what the list says of the running chat', () => {
  const alpha = { id: 'alpha', name: 'Alpha', on: true, state: 'ready', light: 'ok' } as const
  const beta = { id: 'beta', name: 'Beta', on: false, state: 'ready', light: 'ok' } as const

  test('under one switched on since the chat began, and under one switched off, each its own line', () => {
    const rows = draw({ toolkits: [{ ...alpha, chat: 'next' }, { ...beta, chat: 'kept' }] }).split('<li ').slice(1)
    expect(plainText(rows[0]!.replace(/^[^>]*>/, ''))).toContain('Claude gets it in the next chat')
    expect(rows[0]).not.toContain('keeps its tools')
    expect(plainText(rows[1]!.replace(/^[^>]*>/, ''))).toContain('Claude keeps its tools until this chat ends')
    expect(rows[1]).not.toContain('next chat')
  })

  test('with neither line, nothing is said and no new chat is offered', () => {
    const html = draw({ toolkits: [alpha, beta] })
    expect(html).not.toContain('Claude')
    expect(html).not.toContain('New chat')
  })

  test.each(['next', 'kept'] as const)('where a line shows (%s), a new chat is offered, once', (chat) => {
    const html = draw({ toolkits: [{ ...alpha, chat }, { ...beta, chat }] })
    expect(html.match(/>New chat<\/button>/g)).toHaveLength(1)
  })
})

test('the foot of the list leads to the Toolkits room', () => {
  expect(draw()).toMatch(/<a [^>]*href="#"[^>]*>Toolkits room<\/a><\/section>$/)
})

test('each toolkit is a box, ticked when it is on, with its name', () => {
  const html = draw({
    toolkits: [
      { id: 'alpha', name: 'Alpha', on: true, state: 'ready', light: 'ok' },
      { id: 'gone', name: 'gone', on: false, state: 'not found', light: 'warn' }
    ]
  })
  const rows = html.split('<li ').slice(1)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toContain('checked=""')
  expect(rows[1]).not.toContain('checked=""')
  // The name alone is read in the row: how it stands is the light's.
  expect(plainText(rows[0]!.replace(/^[^>]*>/, '')).trim()).toBe('Alpha')
  expect(plainText(rows[1]!.split('</li>')[0]!.replace(/^[^>]*>/, '')).trim()).toBe('gone')
})

describe('the light beside a toolkit', () => {
  const row = (over: Partial<ProjectToolkitsProps['toolkits'][number]>): string =>
    draw({ toolkits: [{ id: 'alpha', name: 'Alpha', on: true, state: 'ready', light: 'ok', ...over }] })

  test('is outside the box’s label, and when green is a picture named by the toolkit and its state', () => {
    const html = row({})
    expect(html).toMatch(/<\/label><span class="toolkit-light" data-light="ok" role="img" aria-label="Alpha, ready" title="Alpha, ready"><\/span><\/li>/)
    expect(html).not.toContain('<button')
  })

  test.each([
    ['warn', 'not set up yet', 'Alpha, not set up yet'],
    ['warn', 'not ready', 'Alpha, not ready'],
    ['warn', 'ready', 'Alpha, ready, an optional check failed'],
    ['warn', 'not found', 'Alpha, not found'],
    ['fail', 'did not load', 'Alpha, did not load'],
    ['wait', 'checking', 'Alpha, checking']
  ] as const)('when it is not green (%s, %s) is a button, with the same words as its name and its tooltip', (light, state, words) => {
    expect(row({ light, state })).toContain(`<button type="button" class="toolkit-light" data-light="${light}" aria-label="${words}" title="${words}"></button></li>`)
  })

  const css = readFileSync(resolve(__dirname, '../styles/rooms.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }))
  const of = (light: string): string => rules.filter((one) => one.selector.includes(`.toolkit-light[data-light='${light}']`)).map((one) => one.body).join(';')

  test('is a filled disc, a ring, or a disc with a mark: told apart by shape as well as by the state’s colour', () => {
    expect(of('ok')).toMatch(/background:\s*var\(--ok\)/)
    expect(of('ok')).not.toMatch(/content:\s*'!'/)
    expect(of('warn')).toMatch(/background:\s*transparent/)
    expect(of('warn')).toMatch(/box-shadow:\s*inset [^;]*var\(--warn\)/)
    expect(of('fail')).toMatch(/background:\s*var\(--fail\)/)
    expect(of('fail')).toMatch(/content:\s*'!'/)
  })

  test('never uses the accent', () => {
    const lights = rules.filter((one) => one.selector.includes('.toolkit-light'))
    expect(lights.length).toBeGreaterThan(0)
    for (const one of lights) expect(one.body).not.toContain('--accent')
  })
})

test('the restart is offered only when asked for, and why a change was not made is said', () => {
  expect(draw()).not.toContain('Restart the chat to use it')
  expect(draw({ offerRestart: true })).toMatch(/<button[^>]*>Restart the chat to use it<\/button>/)
  expect(draw({ problem: 'It was not written.' })).toContain('It was not written.')
})

test('each switch has the toolkit’s small logo before its name, or its initial, and the name says which it is', () => {
  const html = draw({
    toolkits: [
      { id: 'alpha', name: 'Alpha', on: false, state: 'did not load', light: 'fail', icon: { id: 'alpha', stamp: 1, light: 'a.svg', small: { light: 's.svg' } } },
      { id: 'gone', name: 'gone', on: true, state: 'not found', light: 'warn' }
    ]
  })
  const rows = html.split('<li ').slice(1)
  expect(rows[0]).toMatch(/<img class="toolkit-logo" alt="" [^>]*src="molda-toolkit:\/\/alpha\/s\.svg\?v=1"[^>]*\/><span>Alpha<\/span>/)
  expect(rows[0]).toContain('width="16"')
  expect(rows[1]).toMatch(/<span class="toolkit-logo toolkit-logo-neutral" data-initial="G" [^>]*><\/span><span>gone<\/span>/)
})

describe('the list in the project’s panel, which says in words how each stands', () => {
  const alpha = { id: 'alpha', name: 'Alpha', on: true, state: 'ready', light: 'ok' } as const
  const beta = { id: 'beta', name: 'Beta', on: true, state: 'ready', light: 'warn' } as const
  const gamma = { id: 'gamma', name: 'Gamma', on: false, state: 'did not load', light: 'fail' } as const

  test('has each light’s words beside it, for the eye alone, and counts those switched on at its head', () => {
    const html = draw({ toolkits: [alpha, beta, gamma], said: true })
    expect(html).toContain('<h2>Toolkits <small>2 switched on</small></h2>')
    expect([...html.matchAll(/<span class="project-toolkit-said" data-light="(\w+)" aria-hidden="true">([^<]*)<\/span>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['ok', 'ready'],
      ['warn', 'ready, an optional check failed'],
      ['fail', 'did not load']
    ])
    expect(draw({ toolkits: [gamma], said: true })).toContain('<small>none switched on</small>')
  })

  test('is the same list without them at the head of the chat', () => {
    const html = draw({ toolkits: [alpha, gamma] })
    expect(html).toContain('<h2>Toolkits</h2>')
    expect(html).not.toContain('project-toolkit-said')
  })
})
