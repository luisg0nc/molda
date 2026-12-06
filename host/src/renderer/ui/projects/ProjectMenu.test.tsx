import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { drive, find, words } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { ProjectMenu, projectMenuItems } from './ProjectMenu'

describe("a project card's menu", () => {
  test('has Rename, Show in folder, Archive, Remove from list, and after a rule Move to Trash…', () => {
    expect(projectMenuItems({ archived: false })).toEqual([
      { act: 'rename', label: 'Rename' },
      { act: 'reveal', label: 'Show in folder' },
      { act: 'archive', label: 'Archive' },
      { act: 'forget', label: 'Remove from list' },
      { act: 'trash', label: 'Move to Trash…', ruled: true }
    ])
  })

  test('of an archived project says Put back where the others say Archive, and has the rest', () => {
    const archived = projectMenuItems({ archived: true })
    expect(archived.map((one) => one.label)).toEqual(['Rename', 'Show in folder', 'Put back', 'Remove from list', 'Move to Trash…'])
    expect(archived.find((one) => one.act === 'archive')?.label).toBe('Put back')
  })

  test('draws a menu named for the project, a choice for each, and the rule before the Trash alone', () => {
    const html = renderToStaticMarkup(<ProjectMenu name="lamp" archived={false} anchor={null} onChoose={() => {}} onClose={() => {}} />)
    expect(html).toContain('role="menu" aria-label="Menu of lamp"')
    expect([...html.matchAll(/role="menuitem"[^>]*>(.*?)<\/button>/g)].map((m) => plainText(m[1]!).trim())).toEqual(['Rename', 'Show in folder', 'Archive', 'Remove from list', 'Move to Trash…'])
    expect(html.match(/role="separator"/g)).toHaveLength(1)
    expect(html).toMatch(/role="separator"[^>]*><\/div><button[^>]*role="menuitem"[^>]*>Move to Trash…/)
  })

  test('tells what was chosen', () => {
    const onChoose = vi.fn()
    const steps = ['Show in folder', 'Move to Trash…'].map((label) => (tree: Parameters<typeof find>[0]) => find(tree, (one) => one.props.role === 'menuitem' && words(one) === label).props.onClick())
    drive(ProjectMenu, { name: 'lamp', archived: false, anchor: null, onChoose, onClose: () => {} }, steps)
    expect(onChoose.mock.calls).toEqual([['reveal'], ['trash']])
  })
})
