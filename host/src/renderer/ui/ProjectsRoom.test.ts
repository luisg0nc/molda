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
      onOpen: nothing, onForget: nothing, onRename: async () => ({ ok: true as const }), onArchive: nothing, onReveal: nothing, onTrash: nothing, archivedOpen: false, onArchivedOpen: nothing, onNew: nothing, onLeaveNew: nothing, onPick: nothing, onPickParent: async () => null, onStart: nothing, onAnswer: nothing, ...over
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

const kept = (dir: string, name: string): KnownProject => ({ dir, name, openedAt: new Date(Date.now() - day).toISOString(), missing: false, archived: true })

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

  describe('with archived projects', () => {
    const kite = kept('/tmp/work/kite', 'kite')
    const box = kept('/tmp/work/box', 'box')
    const wall = (html: string): string => /<ul class="project-list">(.*?)<\/ul>/s.exec(html)![1]!
    const archive = (html: string): string => /<details class="projects-archived"[^>]*>(.*?)<\/details>/s.exec(html)?.[1] ?? ''

    it('hangs on the wall only those that are not archived, and counts them alone', () => {
      const html = draw({ known: [two[0]!, kite, box] })
      expect(wall(html).match(/project-row/g)).toHaveLength(1)
      expect(wall(html)).toContain('lamp')
      expect(wall(html)).not.toContain('kite')
      expect(plainText(html)).toContain('1 on the wall. Open one to see its map.')
    })

    it('has under the wall "Archived (N)", folded at first, with the archived projects in it as the same cards', () => {
      const html = draw({ known: [two[0]!, kite, box] })
      expect(html).toMatch(/<details class="projects-archived"(?![^>]* open)[^>]*><summary[^>]*>Archived \(2\)<\/summary>/)
      expect(archive(html).match(/project-row/g)).toHaveLength(2)
      expect(archive(html)).toContain('kite')
      expect(archive(html)).toContain('box')
      expect(html.indexOf('project-list')).toBeLessThan(html.indexOf('projects-archived'))
    })

    it('is open when the window says it is', () => {
      expect(draw({ known: [two[0]!, kite], archivedOpen: true })).toMatch(/<details class="projects-archived" open=""/)
    })

    it('has no such row while none is archived', () => {
      expect(draw({ known: two })).not.toContain('projects-archived')
    })

    it('is no start screen where all are archived: the wall is empty, with its New project and the row', () => {
      const html = draw({ known: [kite, box] })
      expect(plainText(html)).toContain('0 on the wall. Open one to see its map.')
      expect(plainText(html)).not.toContain('What are you making?')
      expect(wall(html)).not.toContain('project-row')
      expect(wall(html)).toContain('project-new')
      expect(archive(html).match(/project-row/g)).toHaveLength(2)
    })

    it('still lists the questions that wait in an archived project', () => {
      const asking = summaryOf(kite.dir, { waiting: [{ dir: kite.dir, projectName: 'kite', scopeLabel: 'a', entry: question }] })
      const html = draw({ known: [two[0]!, kite], summaries: [asking] })
      expect(plainText(html)).toContain('Up or down?')
      expect(html).toContain('projects-waited')
    })
  })
})
