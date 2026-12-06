// The platform the window runs on, as the bridge says it. This is the one place the renderer asks.

/** Linux where there is no window or no bridge, as under a unit test. */
export const platform = (): string => globalThis.window?.molda?.platform ?? 'linux'

export const isMac = (): boolean => platform() === 'darwin'
