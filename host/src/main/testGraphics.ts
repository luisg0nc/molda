// What a run under test asks Chromium to draw with: switches for `app.commandLine`, set before the app is ready, and
// never for a visible window.

/**
 * WebGL is drawn by SwiftShader, which is Chromium's own and needs no GPU or system driver: a CI runner's gives the
 * window no context under xvfb, and a test then draws alike on every computer. Chromium asks that its use for WebGL be
 * said outright. Not on a Mac, where a run asked for it was given no context at all: there it takes what the computer
 * gives.
 *
 * A 2D canvas is drawn by the CPU everywhere. Through SwiftShader, a toolkit's drawing of a few thousand paths took
 * over 4 s to be there to be read, which left a spec's wait of 5 s nothing under load.
 */
export function testSwitches(platform: NodeJS.Platform): Array<[string] | [string, string]> {
  const webgl: Array<[string] | [string, string]> = platform === 'darwin' ? [] : [['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader']]
  return [...webgl, ['disable-accelerated-2d-canvas']]
}
