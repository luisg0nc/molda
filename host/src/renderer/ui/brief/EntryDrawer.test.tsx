import type { EntryScope } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { type Entry, NONE_KEPT } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { plainText } from '../../../test/plainText'
import { DrawerView, type DrawerViewProps, EntryDrawer } from './EntryDrawer'

const entry = (n: number, scope: EntryScope, over: Partial<Entry> = {}): Entry => ({ id: `E${n}`, kind: 'decision', scope, text: `entry ${n}`, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...over })
const PROJECT: EntryScope = { on: 'project' }
const BOX: EntryScope = { on: 'item', item: 'box' }
const LINK: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'sits in', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
const ENTRIES = [
  entry(1, PROJECT, { kind: 'words' }),
  entry(2, { on: 'item', item: 'a' }),
  entry(3, BOX),
  entry(4, { on: 'link', link: 'a-b' }, { kind: 'requirement' }),
  entry(5, { on: 'link', link: 'old' }),
  entry(6, PROJECT)
]

const draw = (over: Partial<DrawerViewProps> & { scope: EntryScope }): string =>
  renderToStaticMarkup(<DrawerView entries={ENTRIES} links={[LINK]} items={new Set(['a', 'b'])} refusal={null} kept={NONE_KEPT} onClose={() => {}} onAdd={() => {}} {...over} />)
const read = (html: string): string => plainText(html.replace(/<\/(h2|h3|p|span|button|article|option)>/g, ' ')).replace(/\s+/g, ' ').trim()
const shown = (html: string): string[] => [...html.matchAll(/data-entry="(E\d+)"/g)].map((m) => m[1]!)

describe('the drawer of a scope', () => {
  test('lists the entries of that scope and no other, the oldest first, with the button that adds one at its foot', () => {
    const html = draw({ scope: { on: 'item', item: 'a' } })
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-label="Entries: a"')
    expect(shown(html)).toEqual(['E2'])
    expect(html).toContain('class="entry-add"')
    expect(html.indexOf('data-entry="E2"')).toBeLessThan(html.indexOf('class="entry-add"'))
    expect(html).toContain('aria-label="Close"')
  })

  test('of a link is headed by what the link says', () => {
    const html = draw({ scope: { on: 'link', link: 'a-b' } })
    expect(html).toContain('aria-label="Entries: a sits in b"')
    expect(shown(html)).toEqual(['E4'])
    // Its own entries need no chip of where they are.
    expect(html).not.toContain('molda-chip')
  })

  test('says that there is nothing on one with no entry', () => {
    expect(read(draw({ scope: { on: 'item', item: 'b' } }))).toContain('Nothing here yet.')
  })

  // Review Focus 1.
  test('of something that is gone says so and takes no new entry', () => {
    const html = draw({ scope: BOX })
    expect(html).toContain('aria-label="Entries: box (gone)"')
    expect(shown(html)).toEqual(['E3'])
    expect(html).not.toContain('class="entry-add"')
  })

  test('of a brief that is not written says why in place of the button that adds', () => {
    const html = draw({ scope: PROJECT, refusal: 'brief.json was written by a newer MOLDA (format 2).' })
    expect(html).not.toContain('class="entry-add"')
    expect(read(html)).toContain('brief.json was written by a newer MOLDA (format 2).')
  })

  // Review Focus 2.
  test('says how many entries of a newer MOLDA are kept and not shown', () => {
    expect(read(draw({ scope: PROJECT, kept: { ...NONE_KEPT, newer: 2 } }))).toContain('2 entries of a newer MOLDA are kept, not shown.')
    expect(read(draw({ scope: PROJECT, kept: { ...NONE_KEPT, newer: 1 } }))).toContain('1 entry of a newer MOLDA is kept, not shown.')
    expect(read(draw({ scope: PROJECT }))).not.toContain('newer')
  })

  test('is drawn with what the window holds of the project', () => {
    expect(renderToStaticMarkup(<EntryDrawer scope={PROJECT} entries={ENTRIES} links={[LINK]} onClose={() => {}} />)).toContain('aria-label="Entries: The whole project"')
  })
})

describe('the foot of a drawer', () => {
  test('may have more under the form, which is there though the brief is not written', () => {
    const foot = <button type="button">Remove link</button>
    expect(draw({ scope: { on: 'link', link: 'a-b' }, foot })).toContain('Remove link</button></div></aside>')
    expect(draw({ scope: { on: 'link', link: 'a-b' }, foot, refusal: 'Not written.' })).toContain('Remove link')
  })
})
