import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../../shared/items'
import { drive, elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { LinkFinder } from './LinkFinder'

const item = (id: string): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [] })
const items = ['lever', 'bracket', 'hall-board', 'pivot-pin'].map(item)
const read = (html: string): string => plainText(html.replace(/<\/(p|h3|span|li|label)>/g, ' ')).replace(/\s+/g, ' ')
const options = (html: string): Array<[string, string]> => [...html.matchAll(/<li[^>]*aria-selected="(true|false)"[^>]*>.*?<span class="link-option-id">([^<]*)<\/span>/g)].map((m) => [m[2]!, m[1]!])
const field = (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props.role === 'combobox')
const key = (name: string) => ({ key: name, preventDefault: () => {}, stopPropagation: () => {} })
const typed = (value: string) => (tree: Parameters<typeof find>[0]) => field(tree).props.onChange({ currentTarget: { value } })
const press = (name: string) => (tree: Parameters<typeof find>[0]) => field(tree).props.onKeyDown(key(name))

describe('"Link to…"', () => {
  test('lists every other item, the first picked, and says how many match', () => {
    const html = renderToStaticMarkup(<LinkFinder from="lever" items={items} onPick={() => {}} />)
    expect(html).toContain('aria-label="Link lever to"')
    expect(options(html)).toEqual([['bracket', 'true'], ['hall-board', 'false'], ['pivot-pin', 'false']])
    expect(read(html)).toContain('3 of 3 items match')
  })

  test('keeps those what is typed finds', () => {
    const html = drive(LinkFinder, { from: 'lever', items, onPick: () => {} }, [typed('br')])
    expect(options(html)).toEqual([['bracket', 'true']])
    expect(read(html)).toContain('1 of 3 items match')
  })

  test('Down and Up move the pick, round the ends, and Enter takes it', () => {
    const onPick = vi.fn()
    const html = drive(LinkFinder, { from: 'lever', items, onPick }, [press('ArrowDown')])
    expect(options(html)[1]).toEqual(['hall-board', 'true'])
    drive(LinkFinder, { from: 'lever', items, onPick }, [press('ArrowUp'), press('Enter')])
    expect(onPick).toHaveBeenLastCalledWith('pivot-pin')
  })

  test('with nothing that matches, Enter takes nothing', () => {
    const onPick = vi.fn()
    const html = drive(LinkFinder, { from: 'lever', items, onPick }, [typed('zzz'), press('Enter')])
    expect(onPick).not.toHaveBeenCalled()
    expect(read(html)).toContain('0 of 3 items match')
  })

  test('a press on one takes it', () => {
    const onPick = vi.fn()
    drive(LinkFinder, { from: 'lever', items, onPick }, [(tree) => elements(tree).filter((one) => one.props.role === 'option')[2]!.props.onClick()])
    expect(onPick).toHaveBeenCalledWith('pivot-pin')
  })
})
