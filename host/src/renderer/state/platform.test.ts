import { afterEach, expect, it, vi } from 'vitest'
import { isMac } from './platform'

afterEach(() => vi.unstubAllGlobals())

it('is a Mac where the bridge says darwin', () => {
  vi.stubGlobal('window', { molda: { platform: 'darwin' } })
  expect(isMac()).toBe(true)
})

it('is no Mac on Linux or Windows, or where the bridge says nothing', () => {
  for (const molda of [{ platform: 'linux' }, { platform: 'win32' }, {}]) {
    vi.stubGlobal('window', { molda })
    expect(isMac()).toBe(false)
  }
})
