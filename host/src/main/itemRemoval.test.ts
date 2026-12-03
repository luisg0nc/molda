import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BriefEntry, EntryScope } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { removalWords } from '../shared/itemRemoval'
import { ItemRemoval } from './itemRemoval'
import { Notices } from './notices'
import { ProjectBook } from './projectFile'

let root: string
let project: ProjectInfo
let book: ProjectBook
let removal: ItemRemoval
let entries: BriefEntry[]
let kept: number
let refusal: string | null
let removed: Array<{ scope: EntryScope; only?: BriefEntry['by']; itemsThen: string[] }>

const stored = (id: string) => ({ id, toolkit: 'kit', kind: 'note', folder: id })
const path = (): string => join(project.dir, 'molda.json')
const onDisk = () => JSON.parse(readFileSync(path(), 'utf8')) as { items: Array<{ id: string }>; links: Array<{ id: string }> }
const same = (a: EntryScope, b: EntryScope): boolean => JSON.stringify(a) === JSON.stringify(b)

function put(scope: EntryScope, by: BriefEntry['by'], count: number): void {
  for (let i = 0; i < count; i++) entries.push({ id: `E${entries.length + 1}`, kind: 'decision', scope, text: 'x', by, madeAt: '2026-01-01T00:00:00.000Z' })
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-item-removal-'))
  const dir = join(root, 'lamp')
  mkdirSync(join(dir, 'box'), { recursive: true })
  writeFileSync(join(dir, 'box', 'a.txt'), 'kept')
  project = { id: 'p0', dir, name: 'lamp' }
  entries = []
  kept = 0
  refusal = null
  removed = []
  writeFileSync(
    path(),
    JSON.stringify({
      format: 1,
      name: 'lamp',
      toolkits: ['kit'],
      items: ['box', 'buttons', 'arm'].map(stored),
      links: [
        { id: 'buttons-in-box', a: 'buttons', b: 'box', says: 'sits in' },
        { id: 'arm-on-buttons', a: 'arm', b: 'buttons', says: 'reaches' }
      ]
    })
  )
  book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['kit'] })
  removal = new ItemRemoval({
    book: (id) => (id === project.id ? book : undefined),
    brief: {
      keptNaming: (_id, name) => (kept && name === 'box' ? kept : 0),
      state: () => ({ kept, refusal }),
      list: (id, filter) => (id === project.id ? entries.filter((one) => !filter?.scope || same(one.scope, filter.scope)) : []),
      removeScope: async (_id, scope, only) => {
        removed.push({ scope, ...(only ? { only } : {}), itemsThen: book.get().items.map((one) => one.id) })
        const before = entries.length
        entries = entries.filter((one) => !same(one.scope, scope) || (only !== undefined && one.by !== only))
        return before - entries.length
      }
    }
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('removal', () => {
  test('counts the links the item is in and the entries on it and on those links, and the agent’s of them', () => {
    put({ on: 'item', item: 'box' }, 'person', 1)
    put({ on: 'item', item: 'box' }, 'agent', 1)
    put({ on: 'link', link: 'buttons-in-box' }, 'agent', 2)
    put({ on: 'link', link: 'arm-on-buttons' }, 'person', 5)
    put({ on: 'item', item: 'arm' }, 'person', 3)
    expect(removal.removal(project, 'box')).toEqual({ links: 1, entries: 4, claudes: 3 })
    expect(removal.removal(project, 'buttons')).toEqual({ links: 2, entries: 7, claudes: 2 })
  })

  test('is zero for an item with nothing on it, and refuses one that is not listed', () => {
    expect(removal.removal(project, 'box')).toEqual({ links: 1, entries: 0, claudes: 0 })
    expect(() => removal.removal(project, 'nope')).toThrow('There is no item "nope".')
  })
})

describe('remove', () => {
  test('the person’s takes the item and its links out of molda.json, and then every entry on them', async () => {
    put({ on: 'item', item: 'box' }, 'person', 1)
    put({ on: 'link', link: 'buttons-in-box' }, 'agent', 1)
    put({ on: 'item', item: 'arm' }, 'person', 1)
    await removal.remove(project, 'box', { by: 'person' })
    const file = onDisk()
    expect(file.items.map((one) => one.id)).toEqual(['buttons', 'arm'])
    expect(file.links.map((one) => one.id)).toEqual(['arm-on-buttons'])
    expect(removed).toEqual([
      { scope: { on: 'item', item: 'box' }, itemsThen: ['buttons', 'arm'] },
      { scope: { on: 'link', link: 'buttons-in-box' }, itemsThen: ['buttons', 'arm'] }
    ])
    expect(entries.map((one) => one.scope)).toEqual([{ on: 'item', item: 'arm' }])
  })

  test('leaves the item’s folder and files as they are', async () => {
    await removal.remove(project, 'box', { by: 'person' })
    expect(readFileSync(join(project.dir, 'box', 'a.txt'), 'utf8')).toBe('kept')
    expect(existsSync(join(project.dir, 'box'))).toBe(true)
  })

  test('refuses an item that is not listed, writing nothing', async () => {
    await expect(removal.remove(project, 'nope', { by: 'person' })).rejects.toThrow('There is no item "nope".')
    expect(removed).toEqual([])
  })

  test('refuses a project that is not open', async () => {
    await expect(removal.remove({ ...project, id: 'other', name: 'other' }, 'box', { by: 'person' })).rejects.toThrow('The project other is not open.')
  })

  test('the agent’s is refused while the person has an entry on the item, and nothing changes', async () => {
    put({ on: 'item', item: 'box' }, 'person', 2)
    await expect(removal.remove(project, 'box', { by: 'agent' })).rejects.toThrow("The item box has 2 entries of the person's: ask them before it goes.")
    expect(onDisk().items).toHaveLength(3)
    expect(removed).toEqual([])
  })

  test('the agent’s is refused while the person has an entry on a link that would go with it', async () => {
    put({ on: 'link', link: 'buttons-in-box' }, 'person', 1)
    await expect(removal.remove(project, 'box', { by: 'agent' })).rejects.toThrow(
      "The item box is in the link buttons-in-box, which has 1 entry of the person's: ask them before it goes."
    )
    expect(onDisk().links).toHaveLength(2)
  })

  test('the agent’s is refused while a link that would go with it is the person’s, and the person’s own goes ahead', async () => {
    await book.change((file) => ({ ...file, links: file.links.map((link) => (link.id === 'arm-on-buttons' ? { ...link, by: 'person' as const } : link)) }))
    put({ on: 'link', link: 'arm-on-buttons' }, 'agent', 1)
    await expect(removal.remove(project, 'arm', { by: 'agent' })).rejects.toThrow(
      "The item arm is in the link arm-on-buttons, which is the person's: you cannot remove it, so ask them to."
    )
    expect(onDisk().items).toHaveLength(3)
    expect(onDisk().links).toHaveLength(2)
    expect(removed).toEqual([])
    // An item in no link of theirs goes.
    await removal.remove(project, 'box', { by: 'agent' })
    await removal.remove(project, 'arm', { by: 'person' })
    expect(onDisk().links).toEqual([])
  })

  test('the agent’s takes a link of its own with the item', async () => {
    await book.change((file) => ({ ...file, links: file.links.map((link) => ({ ...link, by: 'agent' as const })) }))
    await removal.remove(project, 'buttons', { by: 'agent' })
    expect(onDisk().links).toEqual([])
  })

  test('the agent’s is refused while an entry MOLDA cannot read names the item or a link of it', async () => {
    kept = 1
    await expect(removal.remove(project, 'box', { by: 'agent' })).rejects.toThrow('cannot read, which may be the person')
    expect(onDisk().items).toHaveLength(3)
  })

  test('the agent’s is refused while the brief cannot be read whole', async () => {
    refusal = 'brief.json is not JSON'
    await expect(removal.remove(project, 'arm', { by: 'agent' })).rejects.toThrow('cannot read the brief whole: ask them before it goes. brief.json is not JSON')
    expect(onDisk().items).toHaveLength(3)
  })

  test('the agent’s takes its own entries on the item and its links with it, and none of the person’s that came after', async () => {
    put({ on: 'item', item: 'box' }, 'agent', 1)
    put({ on: 'link', link: 'buttons-in-box' }, 'agent', 1)
    await removal.remove(project, 'box', { by: 'agent' })
    expect(removed.map((one) => one.only)).toEqual(['agent', 'agent'])
    expect(entries).toEqual([])
    expect(onDisk().items.map((one) => one.id)).toEqual(['buttons', 'arm'])
  })

  test('a molda.json changed outside is not written over, and no entry goes', async () => {
    put({ on: 'item', item: 'box' }, 'person', 1)
    writeFileSync(path(), readFileSync(path(), 'utf8') + ' ')
    await expect(removal.remove(project, 'box', { by: 'person' })).rejects.toThrow('was changed outside MOLDA')
    expect(removed).toEqual([])
    expect(entries).toHaveLength(1)
  })
})

describe('removalWords', () => {
  test('says what stays and what goes', () => {
    expect(removalWords('box', { links: 0, entries: 0, claudes: 0 })).toEqual({
      question: 'Remove the item box?',
      stays: 'Its folder and files stay as they are.',
      goes: 'It is taken out of molda.json. Nothing else goes with it.'
    })
    expect(removalWords('box', { links: 1, entries: 1, claudes: 1 })).toEqual({
      question: 'Remove the item box?',
      stays: 'Its folder and files stay as they are.',
      goes: "It is taken out of molda.json. Its 1 link goes with it. Its 1 entry goes with it, and it is Claude's."
    })
    expect(removalWords('box', { links: 2, entries: 4, claudes: 0 }).goes).toBe('It is taken out of molda.json. Its 2 links go with it. Its 4 entries go with it.')
    expect(removalWords('box', { links: 0, entries: 3, claudes: 2 }).goes).toBe("It is taken out of molda.json. Its 3 entries go with it, 2 of them Claude's.")
  })
})
