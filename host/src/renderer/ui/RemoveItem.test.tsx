import { afterEach, describe, expect, test, vi } from 'vitest'
import { drive, named } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { RemoveItem } from './RemoveItem'

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|h3)>/g, ' ')).replace(/\s+/g, ' ').trim()

afterEach(() => vi.unstubAllGlobals())

describe('"Remove item"', () => {
  test('asks main what would go, and removes nothing until the person says yes', () => {
    const removal = vi.fn(async () => ({ links: 1, entries: 0, claudes: 0 }))
    const remove = vi.fn(async () => {})
    vi.stubGlobal('window', { molda: { items: { removal, remove } } })
    const html = drive(RemoveItem, { projectId: 'p1', itemId: 'lid', onRemoved: () => {} }, [(tree) => named(tree, 'Remove item').props.onClick()])
    expect(removal).toHaveBeenCalledWith('p1', 'lid')
    expect(remove).not.toHaveBeenCalled()
    expect(read(html)).toBe('Remove item')
  })
})
