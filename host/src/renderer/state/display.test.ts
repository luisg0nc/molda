import { beforeEach, describe, expect, test, vi } from 'vitest'
import { AS_THE_APP_DRAWS } from '../../shared/display'
import { connectDisplay, displayActions, displayCard, displayStore } from './display'

const layout = { display: vi.fn(), setDisplay: vi.fn(async () => {}) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { molda: { layout } })
  displayActions.reset()
  displayCard.reset()
})

describe('how the window holds what a 3D view draws', () => {
  test('reads what main keeps', async () => {
    layout.display.mockResolvedValue({ ground: 'plain', style: 'shaded', others: 'hidden' })
    connectDisplay()
    await vi.waitFor(() => expect(displayStore.getState()).toEqual({ ground: 'plain', style: 'shaded', others: 'hidden' }))
  })

  test('a choice is drawn at once and kept whole', () => {
    displayActions.set({ style: 'wireframe' })
    expect(displayStore.getState()).toEqual({ ...AS_THE_APP_DRAWS, style: 'wireframe' })
    expect(layout.setDisplay).toHaveBeenCalledWith({ ground: 'floor', style: 'wireframe', others: 'ghosts' })
  })

  test('the next background is the one after, and after plain the floor grid again', () => {
    const seen = [1, 2, 3].map(() => {
      displayActions.nextGround()
      return displayStore.getState().ground
    })
    expect(seen).toEqual(['pattern', 'plain', 'floor'])
    expect(layout.setDisplay).toHaveBeenCalledTimes(3)
  })

  test('an answer to a question asked before the person chose is old', async () => {
    let answer!: (display: unknown) => void
    layout.display.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    connectDisplay()
    displayActions.set({ ground: 'plain' })
    answer({ ground: 'pattern', style: 'shaded', others: 'hidden' })
    await Promise.resolve()
    expect(displayStore.getState()).toEqual({ ...AS_THE_APP_DRAWS, ground: 'plain' })
  })
})

describe('the Display card', () => {
  test('is closed at a start, opens and closes, and tells who listens', () => {
    const told = vi.fn()
    const off = displayCard.subscribe(told)
    expect(displayCard.open()).toBe(false)
    displayCard.toggle()
    expect(displayCard.open()).toBe(true)
    displayCard.toggle()
    expect(displayCard.open()).toBe(false)
    expect(told).toHaveBeenCalledTimes(2)
    off()
    displayCard.toggle()
    expect(told).toHaveBeenCalledTimes(2)
  })

  test('closing a closed card tells nobody', () => {
    const told = vi.fn()
    displayCard.subscribe(told)
    displayCard.close()
    expect(told).not.toHaveBeenCalled()
    displayCard.toggle()
    displayCard.close()
    expect(displayCard.open()).toBe(false)
    expect(told).toHaveBeenCalledTimes(2)
  })
})
