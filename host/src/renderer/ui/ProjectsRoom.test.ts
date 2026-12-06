import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Entry } from '../../shared/brief'
import type { KnownProject } from '../../shared/project'
import type { ProjectSummary } from '../../shared/projectSummary'
import { plainText } from '../../test/plainText'
import { ProjectsRoom, type ProjectsRoomProps } from './ProjectsRoom'

const nothing = (): void => {}
const draw = (over: Partial<ProjectsRoomProps> = {}): string =>
  renderToStaticMarkup(
    createElement(ProjectsRoom, {
      known: [], summaries: [], toolkits: [], busy: false, problem: null, claude: true, starting: false,
      onOpen: nothing, onForget: nothing, onRename: async () => ({ ok: true as const }), onNew: nothing, onLeaveNew: nothing, onPick: nothing, onPickParent: async () => null, onStart: nothing, onAnswer: nothing, ...over
    })
  )

const day = 86_400_000
const two: KnownProject[] = [
  { dir: '/tmp/work/lamp', name: 'lamp', openedAt: new Date(Date.now() - 3 * day - 1000).toISOString(), missing: false, archived: false },
  { dir: '/tmp/work/kite', name: 'kite', openedAt: new Date(Date.now() - day - 1000).toISOString(), missing: true, archived: false }
]
const question: Entry = { id: 'E1', kind: 'question', scope: { on: 'item', item: 'a' }, text: 'Up or down?', by: 'agent', madeAt: '2026-03-01T10:00:00.000Z', question: { options: ['Up', 'Down'], multi: false, state: 'open' } }
const summaryOf = (dir: string, over: Partial<ProjectSummary> = {}): ProjectSummary => ({ dir, toolkits: [], items: 0, waiting: [], lastBuild: null, picture: null, ...over })
const waiting = summaryOf('/tmp/work/lamp', { waiting: [{ dir: '/tmp/work/lamp', projectName: 'lamp', scopeLabel: 'a', entry: question }] })

describe('the Projects room', () => {
  it('hangs a tag for each known project on the pegboard, with a last one that makes another', () => {
    const html = draw({ known: two })
    expect(html).toContain('molda-pegboard')
    expect(html.match(/class="molda-tag[^"]*project-row"/g)).toHaveLength(2)
    expect(html).toMatch(/class="project-new"[^>]*>.*New project/)
    expect(plainText(html)).toContain('2 on the wall. Open one to see its map.')
    expect(plainText(html)).not.toContain('What are you making?')
  })

  it('has beside them what waits in any of them, each slip saying where it is, with its options and Open', () => {
    const html = draw({ known: two, summaries: [waiting] })
    expect(html).toContain('<li class="waiting-slip" data-entry="E1">')
    for (const word of ['Waiting for you', 'lamp · a', 'Up or down?', 'Questions Claude left in your projects.']) expect(plainText(html)).toContain(word)
    for (const option of ['Up', 'Down', 'Open']) expect(html).toContain(`>${option}</button>`)
    expect(draw({ known: two })).not.toContain('data-place="room"')
  })

  it('shows no slip of a project that is not on the list any more', () => {
    expect(draw({ known: [two[1]!], summaries: [waiting] })).not.toContain('Up or down?')
  })

  it('keeps "Open a folder" as the second, plain way', () => {
    for (const html of [draw(), draw({ known: two }), draw({ known: two, starting: true })]) expect(html).toContain('>Open a folder</button>')
  })

  it('asks "What are you making?" with no project, and the same behind New project, with a way back there', () => {
    const empty = draw()
    const behind = draw({ known: two, starting: true })
    for (const html of [empty, behind]) {
      expect(html).toMatch(/<h1[^>]*>What are you making\?<\/h1>/)
      expect(html).toContain('Drop photos, PDFs or STEP files')
      expect(html).not.toContain('project-row')
    }
    expect(empty).not.toContain('Back to your projects')
    expect(behind).toContain('Back to your projects')
  })

  it('draws neither while the list is not yet read', () => {
    expect(plainText(draw({ known: null }))).not.toContain('What are you making?')
  })

  it('says why a folder did not open, and when Claude Code is not here, wherever it is', () => {
    for (const known of [[], two]) {
      expect(draw({ known, problem: 'MOLDA cannot open it.' })).toMatch(/role="alert"[^>]*>MOLDA cannot open it\./)
      expect(plainText(draw({ known, claude: false }))).toContain('Claude Code was not found')
      expect(plainText(draw({ known, claude: null }))).not.toContain('Claude Code was not found')
    }
  })
})
