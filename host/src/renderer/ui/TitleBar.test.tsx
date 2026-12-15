import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { drive, find } from '../../test/drive'
import mark from '../../assets/molda-16.svg'
import { actions, store } from '../state/store'
import { Home, TitleBar } from './TitleBar'

// A server render reads a store's first state: these tests read the one there is now.
vi.mock('zustand', async (original) => ({ ...(await original<typeof import('zustand')>()), useStore: (api: { getState(): unknown }, pick: (s: unknown) => unknown) => pick(api.getState()) }))

beforeEach(() => actions.reset())

/** The bar as it is drawn on this platform. */
const drawnOn = (platform: string): string => {
  vi.stubGlobal('window', { molda: { platform } })
  const html = renderToStaticMarkup(<TitleBar />)
  vi.unstubAllGlobals()
  return html
}

describe("the window's buttons", () => {
  test('are drawn by MOLDA on Linux, and the bar leaves no room for any other', () => {
    const html = drawnOn('linux')
    expect(html).toContain('class="window-controls"')
    expect(html).toContain('<header class="title-row" data-region="title">')
  })

  test("are the Mac's own on a Mac: no WindowControls, and the lights' room at the bar's left", () => {
    const html = drawnOn('darwin')
    expect(html).not.toContain('window-control')
    expect(html).toContain('<header class="title-row title-row-mac" data-region="title">')
  })

  test("have their room in the sheet: past the lights, and the theme's button off the window's edge", () => {
    const css = readFileSync(resolve(__dirname, '../styles/frame.css'), 'utf8')
    expect(css).toMatch(/\.title-row-mac \{[^}]*padding-left:\s*86px/)
    expect(css).toMatch(/\.title-row\.title-row-mac \.molda-theme-toggle \{[^}]*margin-right:\s*0/)
  })
})

describe("the bar's brand", () => {
  const html = drawnOn('linux')
  const img = /<img\b[^>]*class="title-mark"[^>]*>/.exec(html)?.[0] ?? ''
  const attr = (name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(img)?.[1]

  test("has MOLDA's mark, drawn for 20 px, under the app's name", () => {
    expect(attr('alt')).toBe('MOLDA')
    expect(mark).toContain('MOLDA%20at%2016%20px')
    // React writes a `data:` address's quotes and marks as entities.
    expect(attr('src')?.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).toBe(mark)
    expect([attr('width'), attr('height')]).toEqual(['20', '20'])
  })

  test('says the name once: the letters beside the mark are for the eye', () => {
    expect(html).toContain('<span class="title-name" aria-hidden="true">MOLDA</span>')
  })
})

describe('the mark, with a project open', () => {
  const name = 'Close rc-car, back to Projects'
  const openCar = (): void => actions.openProject({ id: 'p1', dir: '/tmp/work/rc-car', name: 'rc-car' })
  const home = (html: string): string => /<button[^>]*class="title-brand title-home"[^>]*>.*?<\/button>/.exec(html)?.[0] ?? ''

  test('is one button with the name, which says that it closes the project and leads to Projects', () => {
    openCar()
    const html = drawnOn('linux')
    const button = home(html)
    expect(button).toContain('type="button"')
    expect(button).toContain(`aria-label="${name}"`)
    expect(button).toContain(`title="${name}"`)
    expect(button).toMatch(/<img [^>]*class="title-mark"[^>]*\/><span class="title-name" aria-hidden="true">MOLDA<\/span><\/button>$/)
    expect(button).not.toContain('disabled')
    expect(html.match(/class="title-mark"/g)).toHaveLength(1)
  })

  test('is no button with no project', () => {
    const html = drawnOn('linux')
    expect(home(html)).toBe('')
    expect(html).not.toContain('back to Projects')
    expect(html).toContain('<span class="title-brand"><img')
  })

  test('is disabled while a project is being opened or closed', () => {
    openCar()
    store.setState({ busy: true })
    expect(home(drawnOn('linux'))).toContain('disabled=""')
  })

  test('closes the project as the panel does, once however often it is pressed meanwhile', () => {
    openCar()
    // Main has not answered when the second press comes.
    const close = vi.fn(() => new Promise<boolean>(() => {}))
    vi.stubGlobal('window', { molda: { platform: 'linux', projects: { close } } })
    const press = (tree: any): void => find(tree, (one) => one.props['aria-label'] === name).props.onClick()
    drive(Home, { name: 'rc-car' }, [press, press])
    vi.unstubAllGlobals()
    expect(close).toHaveBeenCalledTimes(1)
  })

  test("takes no room of its own in the bar, and on a Mac keeps out of the lights' room", () => {
    const css = readFileSync(resolve(__dirname, '../styles/frame.css'), 'utf8')
    const rule = (selector: string): string => css.split(`\n${selector} {`)[1]?.split('}')[0] ?? ''
    // 1px of line and 12px of padding on each side, taken back by the margin.
    expect(rule('.title-home')).toMatch(/margin:\s*0 -13px;/)
    expect(rule('.title-home')).toMatch(/padding:\s*4px 12px;/)
    expect(rule('.title-home')).toMatch(/border:\s*1px solid var\(--line-2\);/)
    expect(rule('.title-row-mac .title-home')).toMatch(/margin:\s*0 -14px 0 0;/)
    expect(rule('.title-row-mac .title-home')).toMatch(/padding:\s*4px 6px;/)
  })
})
