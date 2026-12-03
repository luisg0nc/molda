import type { Frame } from '@molda/sdk'
import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'
import type { Theme } from '../shared/theme'
import type { Items } from './items'

/**
 * The item an item stands on in the end, through as many as it is placed with (`placedWithOf`): the one that is moved
 * for it. Null for one placed with none, and for one whose way leads round in a circle, which stands by itself.
 */
export function standsOn(items: Pick<Items, 'placedWithOf'>, projectId: string, itemId: string): string | null {
  const seen = new Set([itemId])
  let at = itemId
  for (let next = items.placedWithOf(projectId, at); next !== null; next = items.placedWithOf(projectId, at)) {
    if (seen.has(next)) return null
    seen.add((at = next))
  }
  return at === itemId ? null : at
}

/**
 * Where an item stands in the project, which is what every reader of an item's place asks: the frame of the item it
 * stands on (`standsOn`), else its own. Null for one that is not placed. A frame a follower has in `molda.json` is
 * kept there, unused.
 */
export function standingFrame(items: Pick<Items, 'frameOf' | 'placedWithOf'>, projectId: string, itemId: string): Frame | null {
  return items.frameOf(projectId, standsOn(items, projectId, itemId) ?? itemId)
}

// The window's own background, painted before the renderer's first frame.
// Keep equal to --ground in src/renderer/styles/tokens.css.
export const SURFACE = { light: '#DCE0E2', dark: '#1C2124' }

/** What the window is painted in under this setting. `systemDark` is what the desktop asks for, which only `system` follows. */
export function firstPaint(theme: Theme, systemDark: boolean): string {
  return theme === 'dark' || (theme === 'system' && systemDark) ? SURFACE.dark : SURFACE.light
}

/** Electron's `nativeTheme`, as far as the window's background asks it. */
export interface DesktopTheme {
  /** The setting, as main last handed it over (`index.ts`). */
  readonly themeSource: Theme
  readonly shouldUseDarkColors: boolean
  on(event: 'updated', listener: () => void): unknown
}

/**
 * Keeps the window's own background, which shows behind the page as it is made larger, in the theme the page is in:
 * under `system` the desktop may switch while the window runs. `window` is asked at each change, and may be none.
 */
export function followTheme(theme: DesktopTheme, window: () => Pick<BrowserWindow, 'isDestroyed' | 'setBackgroundColor'> | null): void {
  theme.on('updated', () => {
    const shown = window()
    if (shown && !shown.isDestroyed()) shown.setBackgroundColor(firstPaint(theme.themeSource, theme.shouldUseDarkColors))
  })
}

/** The least the window may be. */
export const MIN_WINDOW = { width: 1120, height: 700 }

/** The size the window opens at. */
export const WINDOW = { width: 1440, height: 900 }
const MOST = 8192

/**
 * The window's size as it is made: its own, or under test the `1920x1080` the run asks for (MOLDA_TEST_SIZE). A test's
 * hidden window is made at its size and never resized: once resized, it may give no more pictures.
 */
export function windowSize(isTest: boolean, asked: string | undefined): { width: number; height: number } {
  const said = isTest ? /^(\d+)x(\d+)$/.exec(asked ?? '') : null
  if (!said) return WINDOW
  const [width, height] = [Number(said[1]), Number(said[2])]
  const fits = width >= MIN_WINDOW.width && height >= MIN_WINDOW.height && width <= MOST && height <= MOST
  return fits ? { width, height } : WINDOW
}

/** The height of the title bar, as `styles/frame.css` draws it: a test holds the two equal. */
export const TITLE_BAR_HEIGHT = 60

/** The height of one of the Mac's window buttons, the "traffic lights", and how far in from the left the first is. */
const LIGHT_HEIGHT = 14
const LIGHTS_X = 14

/**
 * The window has no native frame. On Linux it is given no controls over the bar: MOLDA draws the three itself and asks
 * main to minimise, maximise or close (`ui/WindowControls.tsx`). A Mac keeps its own three, which are put in the middle
 * of the bar's height; the bar leaves their room at its left.
 */
export function frameOptions(
  _dark: boolean,
  platform: NodeJS.Platform = process.platform
): Pick<BrowserWindowConstructorOptions, 'titleBarStyle' | 'trafficLightPosition'> {
  // The same in both themes: the bar MOLDA draws takes its colours from the tokens.
  if (platform !== 'darwin') return { titleBarStyle: 'hidden' }
  return { titleBarStyle: 'hidden', trafficLightPosition: { x: LIGHTS_X, y: (TITLE_BAR_HEIGHT - LIGHT_HEIGHT) / 2 } }
}
