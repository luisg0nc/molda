import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { drive, elements, find, named } from '../../test/drive'
import { plainText } from '../../test/plainText'
import { setHomes } from '../state/home'
import { ProjectPanel, type ProjectPanelProps } from './ProjectPanel'

afterEach(() => setHomes([]))

const nothing = (): void => {}
const list = { toolkits: [{ id: 'alpha', name: 'Alpha', on: true, state: 'ready', light: 'ok' } as const], busy: false, problem: null, offerRestart: false, onSet: nothing, onRestart: nothing, onNewChat: nothing, onOpen: nothing, onRoom: nothing }
const props = (over: Partial<ProjectPanelProps> = {}): ProjectPanelProps => ({
  anchor: null,
  name: 'lamp',
  dir: '/home/ana/work/lamp',
  rename: async () => ({ ok: true }),
  onReveal: nothing,
  toolkits: list,
  zoom: 1,
  onFullZoom: nothing,
  busy: false,
  onCloseProject: nothing,
  onClose: nothing,
  ...over
})
const draw = (over: Partial<ProjectPanelProps> = {}): string => renderToStaticMarkup(<ProjectPanel {...props(over)} />)
const field = (tree: any) => find(tree, (one) => one.type === 'input')
const send = (tree: any) => find(tree, (one) => one.type === 'form').props.onSubmit({ preventDefault: nothing })
const button = (html: string, words: string): string => html.split('<button').find((one) => plainText(one.replace(/^[^>]*>/, '').split('</button>')[0]!).trim() === words) ?? ''

describe("the project's panel", () => {
  test('is a dialog of its project, with the name, the folder, the toolkits, the Map and "Close project"', () => {
    setHomes(['/home/ana'])
    const html = draw()
    expect(html).toMatch(/^<div class="popover project-panel" role="dialog"[^>]*aria-label="Settings of lamp"/)
    expect([...html.matchAll(/<h2[^>]*>([^<]*)/g)].map((m) => m[1]!.trim())).toEqual(['Name', 'Folder', 'Toolkits', 'Map'])
    expect(html).toMatch(/<input[^>]*aria-label="Name of the project"[^>]*maxLength="64"[^>]*value="lamp"/)
    expect(plainText(html)).toContain('The folder keeps its name.')
    expect(plainText(html)).toContain('~/work/lamp')
    expect(plainText(html)).not.toContain('/home/ana')
    expect(button(html, 'Show in folder')).not.toBe('')
    expect(html).toContain('class="project-toolkits"')
    expect(plainText(html)).toContain('on this computer')
    expect(button(html, 'Close project')).not.toBe('')
  })

  test('has no list of toolkits before there is one', () => {
    expect(draw({ toolkits: null })).not.toContain('project-toolkits')
  })

  test('says the zoom the Map opens at, and offers 100 % only where it is another', () => {
    const at80 = draw({ zoom: 0.8 })
    expect(plainText(at80)).toContain('80 %')
    expect(button(at80, 'Back to 100 %')).not.toContain('disabled')
    const full = draw({ zoom: 1 })
    expect(plainText(full)).toContain('100 %')
    expect(button(full, 'Back to 100 %')).toContain('disabled')
  })

  test('sends each press where it goes', () => {
    const onReveal = vi.fn()
    const onFullZoom = vi.fn()
    const onCloseProject = vi.fn()
    const at = props({ zoom: 0.5, onReveal, onFullZoom, onCloseProject })
    drive(ProjectPanel, at, [(tree) => elements(tree).filter((one) => typeof one.props.onClick === 'function').forEach((one) => one.props.onClick())])
    expect([onReveal, onFullZoom, onCloseProject].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1])
  })

  test('greys "Close project" while a project is being opened or closed', () => {
    expect(button(draw({ busy: true }), 'Close project')).toContain('disabled')
  })

  test('renames by the same rules as "Rename": trimmed, sent, and the panel is done when it is taken', async () => {
    const rename = vi.fn(async () => ({ ok: true as const }))
    const onClose = vi.fn()
    drive(ProjectPanel, props({ rename, onClose }), [(tree) => field(tree).props.onChange({ target: { value: ' Desk lamp ' } }), send])
    expect(rename).toHaveBeenCalledWith('Desk lamp')
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('says why a name cannot be taken and sends none', () => {
    const rename = vi.fn(async () => ({ ok: true as const }))
    const html = drive(ProjectPanel, props({ rename }), [(tree) => field(tree).props.onChange({ target: { value: '  ' } }), send])
    expect(plainText(html)).toContain('Give the project a name.')
    expect(rename).not.toHaveBeenCalled()
  })

  test('goes with the focus where it leaves for something else, and not where it is only dropped', () => {
    const onClose = vi.fn()
    const anchor = {} as HTMLElement
    const inside = {}
    const leave = (relatedTarget: object | null) => (tree: any) =>
      find(tree, (one) => one.props.className === 'project-panel-body').props.onBlur({ relatedTarget, currentTarget: { contains: (one: unknown) => one === inside } })
    drive(ProjectPanel, props({ onClose, anchor }), [(tree) => void [null, inside, anchor].forEach((to) => leave(to)(tree))])
    expect(onClose).not.toHaveBeenCalled()
    drive(ProjectPanel, props({ onClose, anchor }), [leave({})])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('closes before it closes the project, so that a question of a long build stands alone', () => {
    const said: string[] = []
    drive(ProjectPanel, props({ onClose: () => said.push('shut'), onCloseProject: () => said.push('close') }), [(tree) => named(tree, 'Close project').props.onClick()])
    expect(said).toEqual(['shut', 'close'])
  })
})
