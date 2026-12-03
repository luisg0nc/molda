// A known project in the Projects room: its picture, or the logos of its toolkits, its name, what it holds, and at its
// foot how it stands, in words.

import type { RenameResult } from '../../../shared/bridge'
import type { KnownProject } from '../../../shared/project'
import { folderName } from '../../../shared/projectName'
import type { ProjectSummary } from '../../../shared/projectSummary'
import type { ToolkitState } from '../../../shared/toolkits'
import { shownAt } from '../../state/home'
import { ago } from '../chat/ago'
import { Button } from '../kit/Button'
import { Chip } from '../kit/Chip'
import { Tag } from '../kit/Tag'
import { numbered } from '../numbered'
import { RenameProject } from '../RenameProject'
import { ToolkitLogo } from '../ToolkitLogo'

export interface ProjectTagProps {
  project: KnownProject
  /** Absent while main has not read it. */
  summary?: ProjectSummary
  /** The toolkits there are, for the names and logos of the project's. */
  toolkits: readonly ToolkitState[]
  busy: boolean
  onOpen: (dir: string) => void
  onForget: (dir: string) => void
  onRename: (dir: string, name: string) => Promise<RenameResult>
  /** For tests: the time that "ago" is said from. */
  now?: number
}

type State = 'missing' | 'waiting' | 'failed' | 'ready'

/** How a project stands: what waits for the person comes before what failed. */
function standing({ missing }: KnownProject, summary: ProjectSummary | undefined): { state: State; words: string } | null {
  if (missing) return { state: 'missing', words: 'folder not found' }
  if (!summary) return null
  const { waiting, lastBuild } = summary
  if (waiting.length) return { state: 'waiting', words: `${waiting.length} waiting for you` }
  if (lastBuild?.status === 'failed') return { state: 'failed', words: `Build failed: ${lastBuild.verdict}` }
  return { state: 'ready', words: 'Ready' }
}

/** "Built 2 minutes ago", of a good last build; with no build at all, when it was opened. */
function when({ missing, openedAt }: KnownProject, summary: ProjectSummary | undefined, now: number): string {
  if (missing) return ''
  const build = summary?.lastBuild
  if (build) {
    const built = build.status === 'ok' ? ago(build.endedAt, now, 'en-GB') : ''
    return built && `Built ${built}`
  }
  const opened = ago(openedAt, now, 'en-GB')
  return opened && `Opened ${opened}`
}

export function ProjectTag({ project, summary, toolkits, busy, onOpen, onForget, onRename, now = Date.now() }: ProjectTagProps) {
  const { dir, name, missing } = project
  const stands = standing(project, summary)
  const tone = stands?.state === 'waiting' ? 'waiting' : stands?.state === 'failed' ? 'failed' : 'plain'
  const faces = (summary?.toolkits ?? []).map((id) => {
    const there = toolkits.find((one) => one.id === id)
    return { id, name: there?.name ?? id, icon: there?.icon }
  })
  const said = when(project, summary, now)
  return (
    <Tag as="li" tone={tone} className="project-row" data-state={stands?.state}>
      <button type="button" className="project-open" disabled={busy || missing} title={shownAt(dir)} onClick={() => onOpen(dir)}>
        <span className="project-pic">
          {summary?.picture ? (
            <img className="project-picture" alt="" src={summary.picture} />
          ) : (
            // The names are on the chips below.
            faces.map((face) => <ToolkitLogo key={face.id} name={face.name} icon={face.icon} size={32} />)
          )}
        </span>
        <span className="project-name">{name}</span>
        {/* A folder is said where the name does not say it: two projects may have one name. */}
        {(missing || name !== folderName(dir)) && <span className="project-folder">{shownAt(dir)}</span>}
        <span className="project-meta">
          {summary && !missing && (
            <>
              {faces.map((face) => (
                <Chip key={face.id}>{face.name}</Chip>
              ))}
              <Chip>{`${summary.items} ${summary.items === 1 ? 'item' : 'items'}`}</Chip>
            </>
          )}
        </span>
        <span className="project-foot">
          <span className="project-said">{numbered(stands?.words ?? '')}</span>
          <small className="project-when">{numbered(said)}</small>
        </span>
      </button>
      {!missing && <RenameProject className="project-rename" name={name} rename={(next) => onRename(dir, next)} />}
      {missing && (
        <Button variant="quiet" className="project-forget" aria-label={`Forget ${name}`} onClick={() => onForget(dir)}>
          Forget
        </Button>
      )}
    </Tag>
  )
}
