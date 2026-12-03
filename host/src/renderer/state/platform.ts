// The platform the window runs on, as the bridge says it. This is the one place the renderer asks.

export const isMac = (): boolean => window.molda.platform === 'darwin'
