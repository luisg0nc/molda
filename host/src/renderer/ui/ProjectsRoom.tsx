import { APP_TITLE } from '../../shared/app'
import type { RenameResult } from '../../shared/bridge'
import type { AwayBuild } from '../../shared/builds'
import type { KnownProject } from '../../shared/project'
import type { ProjectSummary } from '../../shared/projectSummary'
import type { ToolkitState } from '../../shared/toolkits'
import { Waiting, type WaitingEntry } from './brief/Waiting'
import { useHang } from './hang'
import { Button } from './kit/Button'
import { Pegboard } from './kit/Pegboard'
import { ProjectTag } from './projects/ProjectTag'
import { type NewProjectDraft, StartProject } from './projects/StartProject'

export interface ProjectsRoomProps {
  /** The projects opened before, the newest first; null while main has not listed them. */
  known: readonly KnownProject[] | null
  /** What main read of each; null until it has. */
  summaries: readonly ProjectSummary[] | null
  toolkits: ToolkitState[] | null
  busy: boolean
  problem: string | null
  claude: boolean | null
  /** "What are you making?" is on show, behind "New project". */
  starting: boolean
  onOpen: (dir: string) => void
  onForget: (dir: string) => void
  onRename: (dir: string, name: string) => Promise<RenameResult>
  onArchive: (dir: string, archived: boolean) => void
  onReveal: (dir: string) => void
  /** Moves a project's folder to the Trash, once its card has asked the person. */
  onTrash: (dir: string) => void
  /** Whether "Archived" is open: the window's, for the run. */
  archivedOpen: boolean
  onArchivedOpen: (open: boolean) => void
  onNew: () => void
  onLeaveNew: () => void
  /** "Open a folder". */
  onPick: () => void
  onPickParent: () => Promise<string | null>
  onStart: (draft: NewProjectDraft) => void
  /** An answer to a question of any known project, by its folder: what main made of it. */
  onAnswer: (dir: string, entryId: string, answer: string) => unknown
  /** The long builds that go on in projects that were closed, and those ended since: each on its project's card. */
  away?: readonly AwayBuild[]
  /** "Cancel" of one of those that go on. */
  onCancelAway?: (projectId: string, itemId: string) => void
}

/** How the number of projects is said. */
const onTheWall = (n: number): string => `${n} on the wall. Open one to see its map.`

/**
 * The Projects room: the projects opened before, each a tag on the pegboard, with what waits for the person in any of
 * them; or, behind "New project" and with none, "What are you making?". "Open a folder" is the second, plain way.
 */
export function ProjectsRoom(props: ProjectsRoomProps) {
  const { known, summaries, toolkits, busy, problem, claude, starting, onOpen, onForget, onRename, onArchive, onReveal, onTrash, archivedOpen, onArchivedOpen, onNew, onLeaveNew, onPick, onPickParent, onStart, onAnswer, away = [], onCancelAway } = props
  const board = useHang('.project-row')
  if (known === null) return null
  // "None" is no project known at all: one that is all archived leaves the wall empty, not the room.
  const none = known.length === 0
  const wall = known.filter((one) => !one.archived)
  const archived = known.filter((one) => one.archived)
  const summaryOf = new Map(summaries?.map((one) => [one.dir, one]))
  // In the order of the projects, and of none that has left the list.
  const waiting: WaitingEntry[] = known.flatMap(({ dir, missing }) =>
    missing ? [] : (summaryOf.get(dir)?.waiting ?? []).map(({ entry, scopeLabel, projectName }) => ({ ...entry, scopeLabel, projectName, dir }))
  )
  const tag = (project: KnownProject) => (
    <ProjectTag
      key={project.dir}
      project={project}
      summary={summaryOf.get(project.dir)}
      toolkits={toolkits ?? []}
      busy={busy}
      onOpen={onOpen}
      onForget={onForget}
      onRename={onRename}
      onArchive={onArchive}
      onReveal={onReveal}
      onTrash={onTrash}
      away={away.filter((one) => one.dir === project.dir)}
      onCancelAway={onCancelAway}
    />
  )
  const pickFolder = (
    <Button disabled={busy} onClick={onPick}>
      Open a folder
    </Button>
  )
  const said = (
    <>
      {problem !== null && (
        <p className="projects-problem selectable" role="alert">
          {problem}
        </p>
      )}
      {claude === false && <p className="projects-ready">Claude Code was not found on this computer. {APP_TITLE} needs it to work in a project.</p>}
    </>
  )
  if (none || starting) {
    return (
      <Pegboard className="rooms-board">
        <div className="projects projects-start">
          <StartProject toolkits={toolkits} busy={busy} onPickParent={onPickParent} onStart={onStart} onBack={none ? undefined : onLeaveNew} />
          <div className="projects-other">
            {said}
            {pickFolder}
          </div>
        </div>
      </Pegboard>
    )
  }
  return (
    <Pegboard className="rooms-board">
      <div ref={board} className={waiting.length ? 'projects projects-waited' : 'projects'}>
        <section>
          <header className="rooms-head">
            <div>
              <h1>Projects</h1>
              <p>{onTheWall(wall.length)}</p>
            </div>
            <div className="projects-actions">
              <Button variant="accent" disabled={busy} onClick={onNew}>
                New project
              </Button>
              {pickFolder}
            </div>
          </header>
          {said}
          <ul className="project-list">
            {wall.map(tag)}
            <li className="project-new-place">
              <button type="button" className="project-new" disabled={busy} onClick={onNew}>
                <span className="project-new-plus" aria-hidden="true">
                  +
                </span>
                New project
              </button>
            </li>
          </ul>
          {archived.length > 0 && (
            <details className="projects-archived" open={archivedOpen} onToggle={(e) => onArchivedOpen(e.currentTarget.open)}>
              <summary>{`Archived (${archived.length})`}</summary>
              <ul className="project-list">{archived.map(tag)}</ul>
            </details>
          )}
        </section>
        {waiting.length > 0 && (
          <aside className="projects-waiting" aria-label="Questions in your projects">
            <p>Questions Claude left in your projects.</p>
            <Waiting entries={waiting} onAnswer={(entry, answer) => onAnswer(entry.dir!, entry.id, answer)} onOpen={(entry) => onOpen(entry.dir!)} />
          </aside>
        )}
      </div>
    </Pegboard>
  )
}
