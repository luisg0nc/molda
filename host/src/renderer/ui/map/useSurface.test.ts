import { expect, it } from 'vitest'
import { wheelZooms } from './useSurface'

const scroll = (over: Partial<{ ctrlKey: boolean; metaKey: boolean }> = {}) => ({ ctrlKey: false, metaKey: false, ...over })

it('the Map zooms on Cmd+scroll on darwin and Ctrl+scroll on linux', () => {
  expect(wheelZooms(scroll({ metaKey: true }), true)).toBe(true)
  expect(wheelZooms(scroll({ ctrlKey: true }), false)).toBe(true)
  expect(wheelZooms(scroll({ metaKey: true }), false)).toBe(false)
  expect([wheelZooms(scroll(), true), wheelZooms(scroll(), false)]).toEqual([false, false])
})

// Chromium sends a pinch on a touchpad as a scroll with Ctrl, on a Mac too.
it('a pinch zooms on darwin as on linux', () => {
  expect(wheelZooms(scroll({ ctrlKey: true }), true)).toBe(true)
})
