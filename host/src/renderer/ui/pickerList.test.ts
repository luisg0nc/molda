import { ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { ItemState } from '../../shared/items'
import { asksForPicker, pickerGroups, stepPick } from './pickerList'

const item = (id: string, toolkit = 'example', kind = 'note', kindName = 'Note'): { item: ItemState } => ({
  item: { id, toolkit, kind, kindName, frame: ORIGIN, placedWith: null, state: 'ready', views: [], owner: { name: toolkit.toUpperCase() } }
})
const all = [item('box', 'alpha', 'block', 'Block'), item('todo'), item('lid', 'alpha', 'block', 'Block'), item('boat', 'beta', 'plan', 'Floor map')]

const said = (typed: string, behind: string[] = []) => pickerGroups(all, new Set(behind), typed).map((group) => [group.part, group.name, group.rows.map((one) => one.item.id)])

describe("the picker's list", () => {
  test('has every item, in groups by toolkit, each in the order of the project', () => {
    expect(said('')).toEqual([
      [null, 'ALPHA', ['box', 'lid']],
      [null, 'EXAMPLE', ['todo']],
      [null, 'BETA', ['boat']]
    ])
  })

  test('with nothing typed, has those behind the row’s button first', () => {
    expect(said('', ['lid', 'boat'])).toEqual([
      ['behind', 'ALPHA', ['lid']],
      ['behind', 'BETA', ['boat']],
      ['row', 'ALPHA', ['box']],
      ['row', 'EXAMPLE', ['todo']]
    ])
  })

  test('filters by id and by kind, whatever the letters’ case, every word typed', () => {
    expect(said('BO', ['lid'])).toEqual([
      [null, 'ALPHA', ['box']],
      [null, 'BETA', ['boat']]
    ])
    expect(said('block')).toEqual([[null, 'ALPHA', ['box', 'lid']]])
    expect(said('floor')).toEqual([[null, 'BETA', ['boat']]])
    expect(said('plan')).toEqual([[null, 'BETA', ['boat']]])
    expect(said(' block  li ')).toEqual([[null, 'ALPHA', ['lid']]])
    expect(said('nothing')).toEqual([])
  })

  test('steps through its rows and round their ends', () => {
    expect([stepPick(0, 3, 1), stepPick(2, 3, 1), stepPick(0, 3, -1), stepPick(0, 0, 1)]).toEqual([1, 0, 2, 0])
  })
})

describe('Ctrl+P', () => {
  const press = (target: object | null, over: object = {}) =>
    ({ key: 'p', code: 'KeyP', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, defaultPrevented: false, repeat: false, target, ...over }) as unknown as KeyboardEvent
  const element = (tagName: string, inside: string[] = []) => ({ tagName, type: 'text', closest: (selector: string) => (inside.includes(selector) ? {} : null) })

  test('asks for the picker from anywhere in a project', () => {
    expect(asksForPicker(press(element('BODY')))).toBe(true)
    expect(asksForPicker(press(element('BUTTON')))).toBe(true)
    expect(asksForPicker(press(null))).toBe(true)
  })

  test('asks for nothing while something is typed or chosen from a list, as in the composer', () => {
    for (const target of [element('TEXTAREA'), element('INPUT'), element('SELECT'), { tagName: 'DIV', isContentEditable: true, closest: () => null }]) {
      expect(asksForPicker(press(target))).toBe(false)
    }
  })

  test('is heard in the picker’s own field', () => {
    expect(asksForPicker(press(element('INPUT', ['.item-picker'])))).toBe(true)
  })

  test('is no other key, nor one held down or already taken', () => {
    expect(asksForPicker(press(element('BODY'), { ctrlKey: false }))).toBe(false)
    expect(asksForPicker(press(element('BODY'), { shiftKey: true }))).toBe(false)
    expect(asksForPicker(press(element('BODY'), { repeat: true }))).toBe(false)
    expect(asksForPicker(press(element('BODY'), { defaultPrevented: true }))).toBe(false)
  })
})
