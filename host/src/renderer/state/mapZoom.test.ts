import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectMapZoom, KEEP_AFTER_MS, mapZoomActions, mapZoomStore } from './mapZoom'

const layout = { mapZoom: vi.fn<(dir: string) => Promise<number | null>>(), setMapZoom: vi.fn<(dir: string, zoom: number) => Promise<void>>() }
const shown = (dir: string): number | undefined => mapZoomStore.getState()[dir]

beforeEach(() => {
  vi.useFakeTimers()
  mapZoomActions.reset()
  layout.mapZoom.mockReset().mockResolvedValue(null)
  layout.setMapZoom.mockReset().mockResolvedValue()
  vi.stubGlobal('window', { molda: { layout } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("the Map's zoom in the window", () => {
  test('is none until main says the one kept for the project', async () => {
    layout.mapZoom.mockResolvedValue(0.6)
    connectMapZoom('/w/lamp')
    expect(shown('/w/lamp')).toBeUndefined()
    await vi.runAllTimersAsync()
    expect(shown('/w/lamp')).toBe(0.6)
    expect(shown('/w/box')).toBeUndefined()
  })

  test('chosen is held at once, and kept once the person has stopped changing it', async () => {
    for (const zoom of [0.9, 0.8, 0.7]) mapZoomActions.keep('/w/lamp', zoom)
    mapZoomActions.keep('/w/box', 1.2)
    expect(shown('/w/lamp')).toBe(0.7)
    expect(layout.setMapZoom).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(KEEP_AFTER_MS)
    expect(layout.setMapZoom.mock.calls).toEqual([['/w/lamp', 0.7], ['/w/box', 1.2]])
  })

  test('is the one chosen meanwhile when main answers late', async () => {
    layout.mapZoom.mockResolvedValue(0.6)
    connectMapZoom('/w/lamp')
    mapZoomActions.keep('/w/lamp', 0.3)
    await vi.runAllTimersAsync()
    expect(shown('/w/lamp')).toBe(0.3)
  })
})
