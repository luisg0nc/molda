import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { GoBackShown } from '../../shared/bridge/goBack'
import type { BuildSummary } from '../../shared/compare'
import { elements, named, words } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { BuildPicker } from './BuildList'
import { BuildRow, type BuildRowProps } from './BuildRow'
import { GoBackCard, type GoBackCardProps } from './GoBack'

const shown = (over: Partial<GoBackShown> = {}): GoBackShown => ({ item: 'box', to: 12, write: ['box.py', 'lib/hinge.py'], remove: ['extra.py'], shared: [], refusal: null, ...over })

const props = (over: Partial<GoBackCardProps> = {}): GoBackCardProps => ({ item: 'box', number: 12, shown: shown(), refusal: null, going: false, anchor: null, onAccept: () => {}, onClose: () => {}, ...over })
const draw = (over: Partial<GoBackCardProps> = {}): string => renderToStaticMarkup(<GoBackCard {...props(over)} />)
const said = (html: string): string => plainText(html.replace(/<\/(li|p|h3|button)>/g, ' '))
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!)

describe('Go back, before the yes', () => {
  test('says which files would be written and which removed, with both answers', () => {
    const html = draw()
    expect(said(html)).toContain('Go back to #12')
    expect(html).toMatch(/aria-label="Files written back"[^>]*><li[^>]*>box\.py<\/li><li[^>]*>lib\/hinge\.py<\/li>/)
    expect(html).toMatch(/aria-label="Files removed"[^>]*><li[^>]*>extra\.py<\/li>/)
    expect(buttons(html)).toEqual(['Keep as it is', 'Go back'])
    expect(said(html)).toContain('box is then built again, as a new build. No build is lost.')
  })

  test('lists the shared files that differ and says they stay as they are, and says nothing of them when none does', () => {
    const html = draw({ shown: shown({ shared: ['common/p1s.py'] }) })
    expect(html).toMatch(/aria-label="Shared files that stay as they are"[^>]*><li[^>]*>common\/p1s\.py<\/li>/)
    expect(said(html)).toContain('Other items use them, so going back does not write them.')
    expect(draw()).not.toContain('Shared files')
  })

  test('says so when no file would change', () => {
    const html = draw({ shown: shown({ write: [], remove: [] }) })
    expect(said(html)).toContain('The files of box are already as #12 had them.')
    expect(html).not.toContain('Files written back')
    expect(html).not.toContain('Files removed')
    expect(buttons(html)).toEqual(['Keep as it is', 'Go back'])
  })

  test('offers no yes while main is being asked, nor while the files are written', () => {
    expect(buttons(draw({ shown: null }))).toEqual(['Keep as it is'])
    expect(said(draw({ shown: null }))).toContain('Looking at the files of box')
    expect(draw({ going: true })).toMatch(/<button[^>]*disabled=""[^>]*>Go back<\/button>/)
  })

  test("shows a refusal in the buttons' place, of the plan or of the yes", () => {
    for (const over of [{ shown: shown({ write: [], remove: [], refusal: 'box.py changed since you looked: look again' }) }, { refusal: 'box.py changed since you looked: look again' }]) {
      const html = draw(over)
      expect(html).toMatch(/role="alert"[^>]*>box\.py changed since you looked: look again</)
      expect(buttons(html)).toEqual(['Close'])
      expect(html).not.toContain('Files written back')
    }
  })

  test('each answer is heard', () => {
    const heard: string[] = []
    const tree = GoBackCard(props({ onAccept: () => void heard.push('yes'), onClose: () => void heard.push('no') }))
    named(tree, 'Go back').props.onClick()
    named(tree, 'Keep as it is').props.onClick()
    expect(heard).toEqual(['yes', 'no'])
  })
})

const build = (number: number, over: Partial<BuildSummary> = {}): BuildSummary => ({ number, status: 'ok', verdict: `made ${number}`, kept: true, ...over })

describe('in the list of builds', () => {
  const builds = [build(15, { backTo: 12 }), build(14, { status: 'failed' }), build(12, { kept: false })]
  const picker = (onGoBack: (number: number) => void) => BuildPicker({ item: 'box', toolkit: 'Kit', builds, picked: [], onPick: () => {}, onCompare: () => {}, onGoBack })

  test('a good build offers to go back to it, kept or not, and a failed one does not', () => {
    const html = renderToStaticMarkup(picker(() => {}) as ReactNode)
    expect(buttons(html).filter((words_) => words_.startsWith('Go back'))).toEqual(['Go back to #15', 'Go back to #12'])
  })

  test('a build made by going back says so', () => {
    const text = said(renderToStaticMarkup(picker(() => {}) as ReactNode))
    expect(text.match(/went back to #12/g)).toHaveLength(1)
  })

  test("a row's button asks of its own build", () => {
    const asked: number[] = []
    const tree = picker((number) => asked.push(number))
    elements(tree)
      .filter((one) => one.type === BuildRow)
      .flatMap((row) => elements(BuildRow(row.props as BuildRowProps)))
      .filter((one) => words(one).startsWith('Go back to') && one.type === 'button')
      .at(-1)!
      .props.onClick({ currentTarget: null })
    expect(asked).toEqual([12])
  })
})
