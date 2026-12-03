// The theme setting: what the person chose of light and dark. `system` follows the desktop. Main hands it to
// Electron's `nativeTheme.themeSource`, so `prefers-color-scheme` says it in the window, toolkits' UIs included, and
// nothing else in the window is told of it.

export const THEMES = ['system', 'light', 'dark'] as const

export type Theme = (typeof THEMES)[number]

export const isTheme = (value: unknown): value is Theme => (THEMES as readonly unknown[]).includes(value)

/** The setting out of whatever holds it: `system` for what is none. */
export const themeOf = (value: unknown): Theme => (isTheme(value) ? value : 'system')

/** What the window's one button goes to from here. */
export const nextTheme = (theme: Theme): Theme => THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!
