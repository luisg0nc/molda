import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { ShelfRow, ShelfUses } from '../../shared/shelf'
import { elements, find, named, words } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { Confirm } from './Confirm'
import { DrawerRows, PutButtons, ShelfReplaceQuestion, useOrAsk } from './ShelfOverlay'
import { ShelfEntryPane, ShelfList, type ShelfListProps } from './ShelfRoom'
import { ShelfLeaf } from './shelf/Leaf'
import { NO_FILTER } from './shelf/rules'

const row = (over: Partial<ShelfRow> = {}): ShelfRow => ({
  id: 'm3_insert', name: 'M3 insert', toolkit: 'example', toolkitName: 'Example', kind: 'snippet', kindName: 'Snippet', version: 2, madeAt: '2026-01-01T00:00:00.000Z', line: 'Four holes', problems: [],
  items: [{ item: 'a', has: 1 }, { item: 'b', has: null }, { item: 'c', has: 2 }],
  ...over
})

const read = (html: string): string => plainText(html.replace(/<\/(p|span|button|div|li|h1|h2|h3|b)>/g, ' ')).replace(/\s+/g, ' ').trim()
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => read(m[1]!))

describe('a row of the shelf over a project', () => {
  const draw = (entries: ShelfRow[], chosen: string | null = null, open = false): string =>
    renderToStaticMarkup(<DrawerRows entries={entries} chosen={chosen} open={open} toolkits={[]} onChoose={() => {}} />)

  test('is compact, with one button to choose it, and says in a line which items hold a copy', () => {
    const html = draw([row()])
    expect(read(html)).toContain('M3 insert v2 v2 on the shelf, a has v1; c has v2')
    expect(buttons(html)).toHaveLength(1)
    expect(html).not.toContain('Put into…')
    expect(html).not.toContain('aria-haspopup')
    expect(html).not.toContain('shelf-open')
  })

  test('says its id and its line where no item holds it', () => {
    expect(read(draw([row({ items: [{ item: 'b', has: null }] })]))).toContain('m3_insert Four holes')
  })

  test('says which row its leaf is open on, and no other', () => {
    const entries = [row(), row({ id: 'zed', name: 'Zed' })]
    const open = (html: string): string[] => [...html.matchAll(/data-row="([^"]+)"[^>]*aria-expanded="true"/g)].map((m) => m[1]!)
    expect(open(draw(entries, 'm3_insert', true))).toEqual(['m3_insert'])
    expect(draw(entries, 'm3_insert', true)).toContain('aria-controls="shelf-leaf"')
    // Chosen, with its leaf folded away: the row is marked and nothing is open.
    expect(open(draw(entries, 'm3_insert', false))).toEqual([])
    expect(draw(entries, 'm3_insert', false)).toContain('data-chosen=""')
    expect(open(draw(entries, null, true))).toEqual([])
  })
})

describe('what is put into an item', () => {
  const draw = (onUse: (item: string, button: HTMLElement) => void = () => {}, busy = false) => PutButtons({ entry: row(), busy, onUse })
  const html = (busy = false): string => renderToStaticMarkup(<>{draw(() => {}, busy)}</>)

  test('is a group of buttons, one for each item: put into one with no copy, update one behind, and one that has it is not pressed', () => {
    const page = html()
    expect(page).toContain('role="group"')
    expect(page).toContain('aria-label="Put M3 insert into"')
    expect(read(page)).toMatch(/^Put into /)
    const items = [...page.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map((m) => [/aria-label="([^"]*)"/.exec(m[1]!)![1], read(m[2]!), m[1]!.includes('disabled')])
    expect(items).toEqual([
      ['Update a', 'Update a v1 to v2', false],
      ['Put into b', 'Put into b', false],
      ['c has v2 already', 'c has v2', true]
    ])
    expect(page).not.toContain('menuitem')
    expect(page).toContain('data-put-item="a"')
    expect(page).toContain('data-update=""')
    expect(page).toContain('data-has=""')
  })

  test('uses the item that was pressed, with its button, and none while a change is on its way', () => {
    const onUse = vi.fn()
    const button = {} as HTMLElement
    const press = (label: string): void => find(draw(onUse), (one) => one.props['aria-label'] === label).props.onClick({ currentTarget: button })
    press('Put into b')
    press('Update a')
    expect(onUse.mock.calls).toEqual([['b', button], ['a', button]])
    expect(html(true).match(/disabled=""/g)).toHaveLength(3)
  })
})

describe('the Shelf room', () => {
  const props = (over: Partial<ShelfListProps> = {}): ShelfListProps => ({
    listing: { dir: '/srv/shelf', entries: [row()] },
    problem: null,
    sections: [],
    place: 'shelf',
    filter: NO_FILTER,
    chosen: null,
    asking: null,
    onPlace: () => {},
    onFilter: () => {},
    onChoose: () => {},
    onAsk: () => {},
    onRemove: () => {},
    onChangeFolder: () => {},
    ...over
  })
  const draw = (over: Partial<ShelfListProps> = {}): string => renderToStaticMarkup(<ShelfList {...props(over)} />)
  const listed = (html: string): string[] => [...html.matchAll(/data-entry="([^"]+)"/g)].map((m) => m[1]!)

  test('has the shelf and each library as places of their own, in a rail, with the folder at its foot', () => {
    const html = draw({ sections: [{ toolkit: 'example', toolkitName: 'Example', id: 'stock', name: 'Stock', notReady: null }] })
    expect(html).toContain('aria-orientation="vertical"')
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/g)].map((m) => read(m[1]!))
    expect(tabs).toEqual(['Shelf 1', 'Stock'])
    expect(html).toContain('aria-label="Stock of Example"')
    expect(read(html)).toContain('/srv/shelf')
    expect(buttons(html)).toContain('Change folder')
  })

  test('draws each entry small, by name: id, version, kind and its line', () => {
    const html = draw({ listing: { dir: '/s', entries: [row({ id: 'zed', name: 'Zed' }), row()] } })
    expect(listed(html)).toEqual(['m3_insert', 'zed'])
    expect(read(html)).toContain('M3 insert m3_insert Four holes Snippet of Example v2')
    expect(html).toContain('role="listbox"')
  })

  test('chooses the first entry where none was, and the one asked for where there is one', () => {
    const entries = [row(), row({ id: 'zed', name: 'Zed' })]
    const selected = (html: string): string[] => [...html.matchAll(/<li[^>]*data-entry="([^"]+)"[^>]*aria-selected="true"/g)].map((m) => m[1]!)
    expect(selected(draw({ listing: { dir: '/s', entries } }))).toEqual(['m3_insert'])
    expect(selected(draw({ listing: { dir: '/s', entries }, chosen: 'zed' }))).toEqual(['zed'])
  })

  test('has a filter by words, by toolkit and by kind, and lists what it leaves', () => {
    const entries = [row(), row({ id: 'motor', name: 'Motor', toolkit: 'beta', toolkitName: 'Beta', kindName: 'Part', line: 'Turns' })]
    const html = draw({ listing: { dir: '/s', entries } })
    expect(html).toContain('aria-label="Filter the shelf by words"')
    expect(buttons(html)).toEqual(expect.arrayContaining(['Beta 1', 'Example 1', 'Part 1', 'Snippet 1']))
    expect(listed(draw({ listing: { dir: '/s', entries }, filter: { ...NO_FILTER, kind: 'Part' } }))).toEqual(['motor'])
    const none = draw({ listing: { dir: '/s', entries }, filter: { ...NO_FILTER, words: 'nothing such' } })
    expect(listed(none)).toEqual([])
    expect(read(none)).toContain('No entry matches')
    expect(buttons(none)).toContain('Clear the filter')
  })

  test('says that the shelf has nothing yet', () => {
    expect(read(draw({ listing: { dir: '/s', entries: [] } }))).toContain('Nothing is on the shelf yet.')
  })

  test('on a library’s place has its search field, named, and none of the shelf’s entries', () => {
    const stock = { toolkit: 'example', toolkitName: 'Example', id: 'stock', name: 'Stock', notReady: null as string | null }
    const html = draw({ sections: [stock], place: 'example/stock' })
    expect(html).toContain('aria-label="Library Stock of Example"')
    expect(html).toContain('aria-label="Search Stock of Example"')
    expect(html).toContain('type="search"')
    expect(read(html)).toContain('Library of Example. It comes with the toolkit; what you keep is on the shelf.')
    expect(listed(html)).toEqual([])
    expect(draw({ sections: [{ ...stock, notReady: 'Install it.' }], place: 'example/stock' })).not.toContain('type="search"')
  })

  test('says what went wrong', () => {
    expect(draw({ problem: 'The shelf cannot be read.' })).toContain('role="alert"')
  })

  test('holds a place for a picture on each row: the toolkit’s logo where there is none yet', () => {
    const html = draw({ toolkits: [{ id: 'example', name: 'Example', icon: { id: 'example', stamp: 1, light: 'icon.svg' } }] })
    expect(html).toContain('src="molda-toolkit://example/icon.svg?v=1"')
    expect(draw()).toContain('toolkit-logo-neutral')
  })
})

describe('the pane of the chosen entry', () => {
  const props = (over: Partial<Parameters<typeof ShelfEntryPane>[0]> = {}) => ({ entry: row({ problems: ['It has no title.'] }), uses: null, toolkits: [], asking: false, onAsk: () => {}, onRemove: () => {}, ...over })
  const html = (uses: ShelfUses | null = null): string => renderToStaticMarkup(<ShelfEntryPane {...props({ uses })} />)
  /** What is said, with the row of actions left out. */
  const said = (page: string): string => read(page.replace(/<div class="shelf-leaf-act">.*?<\/div>/, ''))
  /** The leaf the pane draws, and what it was given to do. */
  const leafOf = (tree: ReturnType<typeof ShelfEntryPane>) => find(tree, (one) => one.type === ShelfLeaf)

  test('is a leaf: the entry named, what it is, its whole line and its problems', () => {
    const page = html()
    expect(page).toContain('<section class="shelf-leaf" aria-label="M3 insert"')
    expect(said(page)).toContain('M3 insert v2 m3_insert Snippet of Example Four holes It has no title.')
  })

  test('has no box for a picture where there is none, and its mark is dashed', () => {
    const page = html()
    expect(page).not.toContain('<img')
    expect(page).not.toContain('shelf-leaf-picture')
    expect(page).toMatch(/<span class="shelf-leaf-mark" data-none=""/)
  })

  test('has its one action in the row under the head, before the words', () => {
    const page = html()
    const act = /<div class="shelf-leaf-act">(.*?)<\/div>/.exec(page)![1]!
    expect(buttons(act)).toEqual(['Remove from the shelf'])
    expect(page.indexOf('shelf-leaf-act')).toBeLessThan(page.indexOf('shelf-leaf-body'))
    expect(page.indexOf('shelf-leaf-top')).toBeLessThan(page.indexOf('shelf-leaf-act'))
  })

  test('lists where it is used, with the version held, and says which are behind the shelf', () => {
    const used = html({
      m3_insert: [
        { dir: '/srv/lamp', project: 'lamp', item: 'box', version: 1 },
        { dir: '/srv/desk', project: 'desk', item: 'tray', version: 2 }
      ]
    })
    const rows = [...used.matchAll(/<li class="shelf-use"[^>]*>(.*?)<\/li>/g)].map((m) => read(m[1]!))
    expect(rows).toEqual(['lamp box v1 newer on the shelf', 'desk tray v2'])
    expect(read(used)).toContain('Used in')
    // After the words.
    expect(used.indexOf('Used in')).toBeGreaterThan(used.indexOf('Four holes'))
  })

  test('says when no known project holds a copy, and nothing of use before it is read', () => {
    expect(read(html({ m3_insert: [] }))).toContain('Used in No copy in the projects MOLDA knows.')
    expect(read(html(null))).not.toContain('Used in')
    expect(read(html({}))).not.toContain('Used in')
  })

  test('can be given the id of its section, for what points at it', () => {
    expect(renderToStaticMarkup(<ShelfLeaf domId="shelf-leaf" entry={row()} face={undefined} />)).toContain('<section id="shelf-leaf" class="shelf-leaf"')
  })

  test('says that nothing is chosen where nothing is', () => {
    expect(read(renderToStaticMarkup(<ShelfEntryPane {...props({ entry: null })} />))).toContain('Nothing chosen')
  })

  test('removes an entry only after a yes, which says that copies stay', () => {
    const onRemove = vi.fn()
    const asked = ShelfEntryPane(props({ asking: true, onRemove }))
    const confirm = find(asked, (one) => one.type === Confirm)
    expect(words(confirm.props.children)).toBe('Copies in projects stay.')
    expect(onRemove).not.toHaveBeenCalled()
    confirm.props.onAccept()
    expect(onRemove).toHaveBeenCalledWith('m3_insert')
  })

  test('asks nothing before the button is pressed, and the press only asks', () => {
    const onAsk = vi.fn()
    const onRemove = vi.fn()
    const tree = ShelfEntryPane(props({ onAsk, onRemove }))
    expect(elements(tree).some((one) => one.type === Confirm)).toBe(false)
    named(leafOf(tree).props.actions, 'Remove from the shelf').props.onClick()
    expect(onAsk).toHaveBeenCalledWith('m3_insert')
    expect(onRemove).not.toHaveBeenCalled()
  })
})

test('a row holds its line to one line, and what is chosen shows it whole', () => {
  const sheet = readFileSync(join(__dirname, '../styles/shelf.css'), 'utf8')
  expect(sheet).toMatch(/\.shelf-row-line \{[^}]*white-space: nowrap;/)
  expect(sheet).toMatch(/\.shelf-row-line \{[^}]*text-overflow: ellipsis;/)
  expect(sheet).not.toMatch(/\.shelf-line \{[^}]*line-clamp/)
  expect(sheet).toMatch(/\.library-words \{[^}]*white-space: pre-wrap;/)
})

describe('a copy with changes of its own, pressed in the shelf over a project', () => {
  const changed = { used: false as const, changes: { folder: 'b/shelf/m3_insert', version: 3 } }

  test('is not written over: the press is answered with what to ask', async () => {
    const use = vi.fn().mockResolvedValue(changed)
    const asked = await useOrAsk(use, 'm3_insert', 'b', null)
    expect(use).toHaveBeenCalledWith('m3_insert', 'b')
    expect(asked).toEqual({ entry: 'm3_insert', item: 'b', anchor: null, folder: 'b/shelf/m3_insert', version: 3 })
  })

  test('asks nothing when the copy was made', async () => {
    expect(await useOrAsk(vi.fn().mockResolvedValue({ used: true }), 'm3_insert', 'b', null)).toBeNull()
  })

  test('passes on any other refusal, as it was', async () => {
    await expect(useOrAsk(vi.fn().mockRejectedValue(new Error('b/shelf/m3_insert is there and is not a copy of m3_insert')), 'm3_insert', 'b', null)).rejects.toThrow('is not a copy')
  })

  test('uses again with replace only after the yes, naming the version the question showed', async () => {
    const use = vi.fn().mockResolvedValue({ used: true })
    expect(await useOrAsk(use, 'm3_insert', 'b', null, 3)).toBeNull()
    expect(use).toHaveBeenCalledWith('m3_insert', 'b', 3)
  })

  test('is asked in words that say what is lost and what it becomes; Escape keeps the changes', () => {
    const onAccept = vi.fn()
    const onCancel = vi.fn()
    const confirm = find(ShelfReplaceQuestion({ asked: { entry: 'm3_insert', item: 'b', anchor: null, folder: 'b/shelf/m3_insert', version: 3 }, onAccept, onCancel }), (one) => one.type === Confirm)
    expect(words(confirm.props.children)).toBe('The copy in b/shelf/m3_insert has changes of its own. They will be lost, and the copy will become v3.')
    expect(confirm.props.cancel).toBe('Keep my changes')
    confirm.props.onCancel()
    expect(onCancel).toHaveBeenCalled()
    expect(onAccept).not.toHaveBeenCalled()
    confirm.props.onAccept()
    expect(onAccept).toHaveBeenCalled()
  })
})
