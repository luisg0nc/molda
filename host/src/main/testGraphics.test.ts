import { describe, expect, it } from 'vitest'
import { testSwitches } from './testGraphics'

describe('what a test run asks Chromium to draw with', () => {
  it.each(['linux', 'win32'] as const)('on %s: WebGL by SwiftShader, and the 2D canvas by the CPU', (platform) => {
    expect(testSwitches(platform)).toEqual([['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader'], ['disable-accelerated-2d-canvas']])
  })

  it('on a Mac: no SwiftShader, so that WebGL is what the computer gives', () => {
    expect(testSwitches('darwin')).toEqual([['disable-accelerated-2d-canvas']])
  })
})
