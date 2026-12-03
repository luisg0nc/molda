import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { OfferShown } from '../../shared/bridge/folders'
import { drive, find, named } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { FolderOffer } from './FolderOffer'

const offers: OfferShown[] = [
  { toolkit: 'example', name: 'Example', says: 'A folder of 2 notes', items: [{ id: 'box', kind: 'note', kindName: 'Note' }, { id: 'lid', kind: 'note', kindName: 'Note' }], skipped: [{ folder: 'old', why: 'it has no note.md' }] },
  { toolkit: 'offers', name: 'Offers', says: 'One sheet', items: [{ id: 'box', kind: 'sheet', kindName: 'Sheet' }], skipped: [] }
]

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|div|li|h2|h3)>/g, ' ')).replace(/\s+/g, ' ').trim()
const pressed = (html: string): string[] => [...html.matchAll(/aria-pressed="(true|false)"/g)].map((m) => m[1]!)

const draw = (): string => renderToStaticMarkup(<FolderOffer offers={offers} onTake={() => {}} onLeave={() => {}} />)
const toggle = (name: string) => (tree: React.ReactNode) => find(tree, (one) => one.props['aria-label'] === `Take what ${name} offers`).props.onClick()

describe('a folder a toolkit knows', () => {
  test('has one block for each toolkit that offers: what it knows, what it takes and what it leaves with why', () => {
    const html = draw()
    expect(read(html)).toContain('Example knows this folder: A folder of 2 notes')
    expect(read(html)).toContain('Offers knows this folder: One sheet')
    expect(read(html)).toContain('box Note')
    expect(read(html)).toContain('Not taken: old : it has no note.md')
    expect(pressed(html)).toEqual(['true', 'true'])
  })

  test('takes every offer unless one is put off', () => {
    const onTake = vi.fn()
    drive(FolderOffer, { offers, onTake, onLeave: () => {} }, [(tree) => named(tree, 'Make them items').props.onClick()])
    expect(onTake).toHaveBeenCalledWith(['example', 'offers'])
  })

  test('takes only those left on, in the order shown', () => {
    const onTake = vi.fn()
    const html = drive(FolderOffer, { offers, onTake, onLeave: () => {} }, [toggle('Example'), (tree) => named(tree, 'Make them items').props.onClick()])
    expect(onTake).toHaveBeenCalledWith(['offers'])
    expect(pressed(html)).toEqual(['false', 'true'])
  })

  test('has nothing to make with every offer put off', () => {
    const html = drive(FolderOffer, { offers, onTake: () => {}, onLeave: () => {} }, [toggle('Example'), toggle('Offers')])
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Make them items<\/button>/)
  })

  test('"Open it empty" takes none', () => {
    const onTake = vi.fn()
    const onLeave = vi.fn()
    drive(FolderOffer, { offers, onTake, onLeave }, [(tree) => named(tree, 'Open it empty').props.onClick()])
    expect(onLeave).toHaveBeenCalled()
    expect(onTake).not.toHaveBeenCalled()
  })
})
