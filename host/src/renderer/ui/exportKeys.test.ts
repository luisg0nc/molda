import { describe, expect, test } from 'vitest'
import { leavesItem, rowKey } from './exportKeys'

const press = (key: string, over: Partial<KeyboardEvent> = {}): KeyboardEvent => ({ key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false, defaultPrevented: false, ...over }) as KeyboardEvent

describe("the keys of the Export page's table", () => {
  test('move over the rows and make the usual export', () => {
    expect(rowKey(press('ArrowDown'))).toBe('next')
    expect(rowKey(press('ArrowUp'))).toBe('previous')
    expect(rowKey(press('m'))).toBe('usual')
    expect(rowKey(press('x'))).toBeNull()
  })

  test('are never a chord, a key something else took, or Make usual held down', () => {
    expect(rowKey(press('m', { ctrlKey: true }))).toBeNull()
    expect(rowKey(press('ArrowDown', { altKey: true }))).toBeNull()
    expect(rowKey(press('m', { defaultPrevented: true }))).toBeNull()
    expect(rowKey(press('m', { repeat: true }))).toBeNull()
    expect(rowKey(press('ArrowDown', { repeat: true }))).toBe('next')
  })

  test('Escape leaves the item for its row, once', () => {
    expect(leavesItem(press('Escape'))).toBe(true)
    expect(leavesItem(press('Escape', { defaultPrevented: true }))).toBe(false)
    expect(leavesItem(press('Enter'))).toBe(false)
  })
})
