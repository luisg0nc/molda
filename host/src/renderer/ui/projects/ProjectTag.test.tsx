import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import type { AwayBuild } from '../../../shared/builds'
import type { KnownProject } from '../../../shared/project'
import type { ProjectSummary } from '../../../shared/projectSummary'
import type { ToolkitState } from '../../../shared/toolkits'
import { drive, elements, find } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { Confirm } from '../Confirm'
import { setHomes } from '../../state/home'
import { ProjectMenu } from './ProjectMenu'
import { ProjectTag, type ProjectTagProps } from './ProjectTag'

const HOME = '/home/ana'
beforeAll(() => setHomes([HOME]))
afterAll(() => setHomes([]))
// `Confirm` looks at what has the focus as it is asked, and there is no document here.
beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', { activeElement: null, body: null })
})
afterEach(() => vi.unstubAllGlobals())

const NOW = Date.parse('2026-03-10T12:00:00.000Z')
const lamp: KnownProject = { dir: '/x/lamp', name: 'lamp', openedAt: '2026-03-07T12:00:00.000Z', missing: false, archived: false }
const summary = (over: Partial<ProjectSummary> = {}): ProjectSummary => ({ dir: lamp.dir, toolkits: ['kit-a'], items: 3, waiting: [], lastBuild: null, picture: null, ...over })
const toolkit = (id: string, name: string): ToolkitState => ({ id, name }) as ToolkitState
const waits = (n: number): ProjectSummary['waiting'] => Array.from({ length: n }, (_, i) => ({ dir: lamp.dir, projectName: 'lamp', scopeLabel: 'a', entry: { id: `E${i}` } as Entry }))
const built = (status: 'ok' | 'failed', verdict = 'built'): NonNullable<ProjectSummary['lastBuild']> => ({ item: 'a', status, endedAt: '2026-03-10T11:58:00.000Z', verdict })

const props = (over: Partial<ProjectTagProps> = {}): ProjectTagProps => ({ project: lamp, summary: summary(), toolkits: [toolkit('kit-a', 'Kit A')], busy: false, onOpen: () => {}, onForget: () => {}, onRename: async () => ({ ok: true }), onArchive: () => {}, onReveal: () => {}, onTrash: () => {}, now: NOW, ...over })
const draw = (over: Partial<ProjectTagProps> = {}): string => renderToStaticMarkup(<ProjectTag {...props(over)} />)
const part = (html: string, name: string): string => plainText(html.match(new RegExp(`<(?:span|small) class="${name}">(.*?)</(?:span|small)>(?=<small|</span></button>)`))?.[1] ?? '').trim().replace(/\s+/g, ' ')
const foot = (html: string): [string, string] => [part(html, 'project-said'), part(html, 'project-when')]

describe("a project's tag", () => {
  test('has its name, a chip for each toolkit, by name where there is one, and one for its items', () => {
    const html = draw({ summary: summary({ toolkits: ['kit-a', 'not-here'] }) })
    expect(html).toMatch(/class="project-name">lamp</)
    expect([...html.matchAll(/<span class="molda-chip">(.*?)<\/span>(?=<span class="molda-chip"|<\/span>)/g)].map((m) => plainText(m[1]!).trim())).toEqual(['Kit A', 'not-here', '3 items'])
    expect(plainText(draw({ summary: summary({ items: 1 }) }))).toContain('1 item')
    expect(draw()).toContain('title="/x/lamp"')
  })

  test("has its picture, or with none the logos of its toolkits", () => {
    expect(draw({ summary: summary({ picture: 'data:image/png;base64,AAAA' }) })).toContain('<img class="project-picture" alt="" src="data:image/png;base64,AAAA"/>')
    const html = draw()
    expect(html).not.toContain('project-picture')
    expect(html).toContain('toolkit-logo')
  })

  test.each([
    ['questions that wait', summary({ waiting: waits(2), lastBuild: built('ok') }), 'waiting', ['2 waiting for you', 'Built 2 minutes ago']],
    ['a question and a failed build', summary({ waiting: waits(1), lastBuild: built('failed', '2 errors') }), 'waiting', ['1 waiting for you', '']],
    ['a last build that failed', summary({ lastBuild: built('failed', '2 errors') }), 'failed', ['Build failed: 2 errors', '']],
    ['a good last build', summary({ lastBuild: built('ok') }), 'ready', ['Ready', 'Built 2 minutes ago']],
    ['no build at all', summary(), 'ready', ['Ready', 'Opened 3 days ago']]
  ])('says at its foot how it stands: %s', (_what, given, state, words) => {
    const html = draw({ summary: given })
    expect(html).toContain(`data-state="${state}"`)
    expect(foot(html)).toEqual(words)
  })

  test('wears the tone of one that waits, or of one that failed', () => {
    expect(draw({ summary: summary({ waiting: waits(1) }) })).toContain('molda-tag-waiting')
    expect(draw({ summary: summary({ lastBuild: built('failed') }) })).toContain('molda-tag-failed')
    expect(draw()).not.toMatch(/molda-tag-(waiting|failed)/)
  })

  test('before its summary is read says no state, only when it was opened', () => {
    const html = draw({ summary: undefined })
    expect(foot(html)).toEqual(['', 'Opened 3 days ago'])
    expect(html).not.toContain('data-state')
    expect(html).not.toContain('molda-chip')
  })

  test('of a folder that is gone says so with its path, cannot be opened, and can be forgotten', () => {
    const html = draw({ project: { ...lamp, missing: true }, summary: summary() })
    expect(html).toContain('data-state="missing"')
    expect(foot(html)).toEqual(['folder not found', ''])
    expect(html).toContain('<span class="project-folder">/x/lamp</span>')
    expect(html).toMatch(/class="project-open"[^>]*disabled/)
    expect(html).toContain('aria-label="Forget lamp"')
    expect(draw()).not.toContain('Forget')
    expect(draw()).not.toContain('disabled')
  })

  test('has a menu button where Rename was, but a folder that is gone has none, only Forget', () => {
    const html = draw()
    expect(html).toMatch(/<button[^>]*class="[^"]*project-menu-button[^"]*"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-label="Menu of lamp"/)
    expect(html).not.toContain('Rename')
    expect(html).not.toContain('role="menu"')
    const gone = draw({ project: { ...lamp, missing: true } })
    expect(gone).not.toContain('Menu of')
    expect(gone).toContain('aria-label="Forget lamp"')
  })

  test('shows the folder beside a name that is not its own, since two may have one name', () => {
    expect(draw()).not.toContain('project-folder')
    expect(draw({ project: { ...lamp, name: 'Desk lamp' } })).toContain('<span class="project-folder">/x/lamp</span>')
  })

  test('opens on a press', () => {
    const onOpen = vi.fn()
    drive(ProjectTag, props({ onOpen }), [(tree) => elements(tree).find((one) => one.props.className === 'project-open')!.props.onClick()])
    expect(onOpen).toHaveBeenCalledWith('/x/lamp')
  })
})

type Tree = Parameters<typeof find>[0]
const menuButton = (tree: Tree) => find(tree, (one) => one.props['aria-label'] === 'Menu of lamp')
const card = (tree: Tree) => find(tree, (one) => String(one.props.className).includes('project-row'))
const choose = (act: string) => (tree: Tree) => find(tree, (one) => one.type === ProjectMenu).props.onChoose(act)
const key = (e: object) => ({ preventDefault() {}, target: { closest: () => null }, ...e })

describe("a project's menu", () => {
  test('opens from its button, and from the right press and the menu key on the card, and is there only then', () => {
    const open = (step: (tree: Tree) => void): string => drive(ProjectTag, props(), [step])
    for (const step of [
      (tree: Tree) => menuButton(tree).props.onClick(),
      (tree: Tree) => card(tree).props.onContextMenu(key({})),
      (tree: Tree) => card(tree).props.onKeyDown(key({ key: 'F10', shiftKey: true })),
      (tree: Tree) => card(tree).props.onKeyDown(key({ key: 'ContextMenu' }))
    ]) {
      const html = open(step)
      expect(html).toContain('role="menu" aria-label="Menu of lamp"')
      expect(html).toMatch(/aria-expanded="true"[^>]*aria-label="Menu of lamp"/)
    }
    expect(draw()).not.toContain('role="menu"')
  })

  test('is not opened by a key pressed inside what stands from the card, nor by any other key, nor on a folder that is gone', () => {
    const inside = key({ key: 'F10', shiftKey: true, target: { closest: (selector: string) => (selector === '.popover' ? {} : null) } })
    expect(drive(ProjectTag, props(), [(tree) => card(tree).props.onKeyDown(inside)])).not.toContain('role="menu"')
    expect(drive(ProjectTag, props(), [(tree) => card(tree).props.onKeyDown(key({ key: 'F10' }))])).not.toContain('role="menu"')
    const gone = props({ project: { ...lamp, missing: true } })
    expect(drive(ProjectTag, gone, [(tree) => card(tree).props.onContextMenu(key({}))])).not.toContain('role="menu"')
  })

  test('says Put back for an archived project, and archives or puts it back', () => {
    const onArchive = vi.fn()
    drive(ProjectTag, props({ onArchive }), [(tree) => menuButton(tree).props.onClick(), choose('archive')])
    expect(onArchive).toHaveBeenLastCalledWith('/x/lamp', true)
    const back = props({ project: { ...lamp, archived: true }, onArchive })
    expect(drive(ProjectTag, back, [(tree) => menuButton(tree).props.onClick()])).toContain('>Put back</button>')
    drive(ProjectTag, back, [(tree) => menuButton(tree).props.onClick(), choose('archive')])
    expect(onArchive).toHaveBeenLastCalledWith('/x/lamp', false)
  })

  test('shows the folder and takes the project off the list on a choice, and puts the menu away', () => {
    const onReveal = vi.fn()
    const onForget = vi.fn()
    const html = drive(ProjectTag, props({ onReveal, onForget }), [(tree) => menuButton(tree).props.onClick(), choose('reveal'), (tree) => menuButton(tree).props.onClick(), choose('forget')])
    expect(onReveal).toHaveBeenCalledWith('/x/lamp')
    expect(onForget).toHaveBeenCalledWith('/x/lamp')
    expect(html).not.toContain('role="menu"')
  })

  test('opens the name to write, in a card that stands from the button, where Rename is chosen', () => {
    const onRename = vi.fn(async () => ({ ok: true as const }))
    const html = drive(ProjectTag, props({ onRename }), [(tree) => menuButton(tree).props.onClick(), choose('rename')])
    expect(html).toContain('aria-label="Rename lamp"')
    expect(html).toContain('Name of the project')
    expect(html).not.toContain('role="menu"')
  })

  test('asks before the Trash, naming the project and its folder, and says what a yes does', () => {
    const html = drive(ProjectTag, props({ project: { ...lamp, dir: `${HOME}/work/lamp` } }), [(tree) => menuButton(tree).props.onClick(), choose('trash')])
    expect(html).toContain('role="alertdialog"')
    const text = plainText(html)
    expect(text).toContain('Move lamp to the Trash?')
    expect(text).toContain('Its folder, ~/work/lamp, goes to the system Trash, where you can get it back. MOLDA takes it off the list.')
    expect(text).toContain('Move to Trash')
    expect(text).toContain('Keep it')
  })

  test('moves the folder only on the yes, and "Keep it" changes nothing', () => {
    const onTrash = vi.fn()
    const ask = [(tree: Tree) => menuButton(tree).props.onClick(), choose('trash')]
    const kept = drive(ProjectTag, props({ onTrash }), [...ask, (tree) => find(tree, (one) => one.type === Confirm).props.onCancel()])
    expect(onTrash).not.toHaveBeenCalled()
    expect(kept).not.toContain('alertdialog')
    let words: string[] = []
    drive(ProjectTag, props({ onTrash }), [...ask, (tree) => void (words = [find(tree, (one) => one.type === Confirm).props.accept, find(tree, (one) => one.type === Confirm).props.cancel])])
    expect(words).toEqual(['Move to Trash', 'Keep it'])
    const gone = drive(ProjectTag, props({ onTrash }), [...ask, (tree) => find(tree, (one) => one.type === Confirm).props.onAccept()])
    expect(onTrash).toHaveBeenCalledWith('/x/lamp')
    expect(gone).not.toContain('alertdialog')
  })
})

describe('a long build that goes on after its project was closed', () => {
  const going: AwayBuild = { projectId: 'p1', dir: lamp.dir, project: 'lamp', item: 'solve', number: 2, startedAt: '2026-03-10T11:00:00.000Z', progress: { line: 'solving', fraction: 0.5, since: '2026-03-10T11:00:00.000Z' } }
  const line = (html: string): string => plainText(html.match(/<p class="project-away"[^>]*>(.*?)<\/p>/)?.[1] ?? '').trim().replace(/\s+/g, ' ')

  test('is said on the card with its progress, and has a Cancel of its own', () => {
    const html = draw({ away: [going] })
    expect(line(html)).toBe('solve #2 is still building: solving (50%)')
    expect(html).toContain('aria-label="Cancel the build of solve"')
    expect(html).toContain('data-away="building"')
  })

  test("Cancel is the person's press, and opens nothing", () => {
    const asked: string[] = []
    drive(ProjectTag, props({ away: [going], onCancelAway: (projectId, item) => void asked.push(`${projectId} ${item}`), onOpen: () => void asked.push('open') }), [
      (tree) => find(tree, (one) => one.props['aria-label'] === 'Cancel the build of solve').props.onClick()
    ])
    expect(asked).toEqual(['p1 solve'])
  })

  test.each([
    ['ok', { at: 'now', status: 'ok', verdict: 'Solved.' }, 'solve #2 built: Solved.', 'ok'],
    ['failed', { at: 'now', status: 'failed', verdict: 'did not converge' }, 'solve #2 failed: did not converge', 'failed'],
    ['stopped', { at: 'now', status: 'stopped', why: 'a source changed while it built' }, 'solve stopped with no record: a source changed while it built', 'stopped']
  ] as const)('one that has ended since is said: %s, with no Cancel', (_what, ended, words, mark) => {
    const html = draw({ away: [{ ...going, progress: undefined, ended: { ...ended } }] })
    expect(line(html)).toBe(words)
    expect(html).toContain(`data-away="${mark}"`)
    expect(html).not.toContain('Cancel the build')
  })

  test('none says nothing', () => {
    expect(draw()).not.toContain('project-away')
  })
})
