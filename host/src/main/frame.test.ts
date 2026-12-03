import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Theme } from '../shared/theme'
import { firstPaint, followTheme, frameOptions, MIN_WINDOW, standingFrame, standsOn,SURFACE, TITLE_BAR_HEIGHT, WINDOW, windowSize } from './frame'

describe("the window's frame", () => {
  it('on linux is unchanged: no native frame, and nothing said of any buttons', () => {
    for (const dark of [false, true]) expect(frameOptions(dark, 'linux')).toEqual({ titleBarStyle: 'hidden' })
  })

  it('on darwin has the lights sit centred in the 60 px bar', () => {
    // A light's button is 14 px high.
    expect(frameOptions(false, 'darwin')).toEqual({ titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 23 } })
    expect(23 + 14 / 2).toBe(TITLE_BAR_HEIGHT / 2)
  })

  it('has the bar as high as the sheet draws it, with a project and with none', () => {
    const css = readFileSync(resolve(__dirname, '../renderer/styles/frame.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rows = [...css.matchAll(/^(\.shell(?:-project)?) \{[^}]*?grid-template-rows:\s*(\S+)/gm)].map((m) => [m[1], m[2]])
    expect(rows).toEqual([
      ['.shell', `${TITLE_BAR_HEIGHT}px`],
      ['.shell-project', `${TITLE_BAR_HEIGHT}px`]
    ])
  })
})

it("stands an item at its own frame, and nowhere when it is not placed", () => {
  const own = { position: [1, 2, 3] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }
  const items = { frameOf: (_project: string, id: string) => (id === 'a' ? own : null), placedWithOf: () => null }
  expect(standingFrame(items, 'p', 'a')).toEqual(own)
  expect(standingFrame(items, 'p', 'b')).toBeNull()
})

describe('an item placed with another', () => {
  type At = [number, number, number]
  const at = (x: number) => ({ position: [x, 0, 0] as At, rotation: [0, 0, 0] as At })
  /** Items with these frames of their own, each of `on` placed with the item it names. */
  const items = (frames: Record<string, ReturnType<typeof at> | null>, on: Record<string, string>) => ({
    frameOf: (_project: string, id: string) => frames[id] ?? null,
    placedWithOf: (_project: string, id: string) => on[id] ?? null
  })

  it('stands where that one stands, whatever frame of its own is kept', () => {
    const one = items({ base: at(10), s1: at(99) }, { s1: 'base' })
    expect(standingFrame(one, 'p', 's1')).toEqual(at(10))
    expect(standsOn(one, 'p', 's1')).toBe('base')
    expect(standsOn(one, 'p', 'base')).toBeNull()
  })

  it('follows through as many items as there are', () => {
    const one = items({ base: at(10), s1: at(1), s2: at(2) }, { s1: 'base', s2: 's1' })
    expect(standingFrame(one, 'p', 's2')).toEqual(at(10))
    expect(standsOn(one, 'p', 's2')).toBe('base')
  })

  it('is not placed after an item that is not placed', () => {
    const one = items({ base: null, s1: at(1), s2: at(2) }, { s1: 'base', s2: 's1' })
    expect(standingFrame(one, 'p', 's1')).toBeNull()
    expect(standingFrame(one, 'p', 's2')).toBeNull()
  })

  it('stands at its own frame in a circle, and leading into one', () => {
    const one = items({ a: at(1), b: at(2), c: at(3), self: at(4) }, { a: 'b', b: 'a', c: 'a', self: 'self' })
    for (const [id, x] of [['a', 1], ['b', 2], ['c', 3], ['self', 4]] as const) {
      expect(standingFrame(one, 'p', id)).toEqual(at(x))
      expect(standsOn(one, 'p', id)).toBeNull()
    }
  })
})

/** Electron's `nativeTheme` as far as the window's background asks it, and one window that notes what it is painted. */
function desktop(themeSource: Theme) {
  const heard: Array<() => void> = []
  const theme = { themeSource, shouldUseDarkColors: false, on: (event: 'updated', listener: () => void) => event === 'updated' && heard.push(listener) }
  const painted: string[] = []
  const window = { destroyed: false, isDestroyed: () => window.destroyed, setBackgroundColor: (colour: string) => void painted.push(colour) }
  /** The desktop, or the setting, says dark or light from now on. */
  const turns = (dark: boolean): void => {
    theme.shouldUseDarkColors = dark
    for (const listener of heard) listener()
  }
  return { theme, window, painted, turns }
}

it('paints behind the page in the new theme when the desktop switches under the system setting', () => {
  const { theme, window, painted, turns } = desktop('system')
  followTheme(theme, () => window)
  turns(true)
  turns(false)
  expect(painted).toEqual([SURFACE.dark, SURFACE.light])
})

it.each<[Theme, string]>([
  ['light', SURFACE.light],
  ['dark', SURFACE.dark]
])('keeps behind the page what the %s setting says, whatever the desktop turns to', (setting, ground) => {
  const { theme, window, painted, turns } = desktop(setting)
  followTheme(theme, () => window)
  turns(setting !== 'dark')
  expect(painted).toEqual([ground])
})

it('reads the setting as it is when the theme changes, and asks for the window then', () => {
  const { theme, window, painted, turns } = desktop('system')
  let made: typeof window | null = null
  followTheme(theme, () => made)
  // No window yet: nothing to paint, and nothing amiss.
  turns(true)
  made = window
  theme.themeSource = 'light'
  turns(false)
  expect(painted).toEqual([SURFACE.light])
})

it('paints no window that is gone', () => {
  const { theme, window, painted, turns } = desktop('system')
  followTheme(theme, () => window)
  window.destroyed = true
  turns(true)
  expect(painted).toEqual([])
})

it('opens at its own size, and under test at the size the run asks for', () => {
  expect(windowSize(false, '1920x1080')).toEqual(WINDOW)
  expect(windowSize(true, undefined)).toEqual(WINDOW)
  expect(windowSize(true, '1920x1080')).toEqual({ width: 1920, height: 1080 })
})

it('takes no size that is not one, or that is smaller than the window may be', () => {
  for (const asked of ['big', '1920', '1920x', 'x1080', `${MIN_WINDOW.width - 1}x900`, `1440x${MIN_WINDOW.height - 1}`, '100000x900']) {
    expect([asked, windowSize(true, asked)]).toEqual([asked, WINDOW])
  }
})

it('has no spec that resizes the window it was given: one asks for its size as it starts', () => {
  const specs = resolve(__dirname, '../../e2e')
  // Files only: a run of the specs leaves folders here, such as `.results/`.
  const files = readdirSync(specs, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name)
  const resizing = files.filter((file) => /\.(setContentSize|setSize|setBounds|setContentBounds)\(/.test(readFileSync(join(specs, file), 'utf8')))
  expect(resizing).toEqual([])
})

it('paints the first frame in the ground of the theme the setting resolves to', () => {
  // Said outright, whatever the system says.
  for (const systemDark of [false, true]) {
    expect(firstPaint('light', systemDark)).toBe(SURFACE.light)
    expect(firstPaint('dark', systemDark)).toBe(SURFACE.dark)
  }
  expect(firstPaint('system', false)).toBe(SURFACE.light)
  expect(firstPaint('system', true)).toBe(SURFACE.dark)
})
