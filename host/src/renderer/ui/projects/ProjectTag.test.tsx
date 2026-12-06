import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../../shared/brief'
import type { KnownProject } from '../../../shared/project'
import type { ProjectSummary } from '../../../shared/projectSummary'
import type { ToolkitState } from '../../../shared/toolkits'
import { elements } from '../../../test/drive'
import { plainText } from '../../../test/plainText'
import { ProjectTag, type ProjectTagProps } from './ProjectTag'

const NOW = Date.parse('2026-03-10T12:00:00.000Z')
const lamp: KnownProject = { dir: '/x/lamp', name: 'lamp', openedAt: '2026-03-07T12:00:00.000Z', missing: false, archived: false }
const summary = (over: Partial<ProjectSummary> = {}): ProjectSummary => ({ dir: lamp.dir, toolkits: ['kit-a'], items: 3, waiting: [], lastBuild: null, picture: null, ...over })
const toolkit = (id: string, name: string): ToolkitState => ({ id, name }) as ToolkitState
const waits = (n: number): ProjectSummary['waiting'] => Array.from({ length: n }, (_, i) => ({ dir: lamp.dir, projectName: 'lamp', scopeLabel: 'a', entry: { id: `E${i}` } as Entry }))
const built = (status: 'ok' | 'failed', verdict = 'built'): NonNullable<ProjectSummary['lastBuild']> => ({ item: 'a', status, endedAt: '2026-03-10T11:58:00.000Z', verdict })

const props = (over: Partial<ProjectTagProps> = {}): ProjectTagProps => ({ project: lamp, summary: summary(), toolkits: [toolkit('kit-a', 'Kit A')], busy: false, onOpen: () => {}, onForget: () => {}, onRename: async () => ({ ok: true }), now: NOW, ...over })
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

  test('has Rename, but not for a folder that is gone, which has no file to write', () => {
    expect(draw()).toContain('aria-label="Rename lamp"')
    expect(draw({ project: { ...lamp, missing: true } })).not.toContain('Rename')
  })

  test('shows the folder beside a name that is not its own, since two may have one name', () => {
    expect(draw()).not.toContain('project-folder')
    expect(draw({ project: { ...lamp, name: 'Desk lamp' } })).toContain('<span class="project-folder">/x/lamp</span>')
  })

  test('opens on a press', () => {
    const onOpen = vi.fn()
    const button = elements(ProjectTag(props({ onOpen }))).find((one) => one.props.className === 'project-open')!
    button.props.onClick()
    expect(onOpen).toHaveBeenCalledWith('/x/lamp')
  })
})
