// A known project in the Projects room: its picture, or the logos of its toolkits, its name, what it holds, and at its
// foot how it stands, in words. Under it, a long build that goes on after the project was closed, with its Cancel, or one
// that has ended since.

import { type KeyboardEvent, type MouseEvent, useRef, useState } from 'react'
import type { RenameResult } from '../../../shared/bridge'
import { type AwayBuild, awayWords } from '../../../shared/builds'
import type { KnownProject } from '../../../shared/project'
import { folderName } from '../../../shared/projectName'
import type { ProjectSummary } from '../../../shared/projectSummary'
import type { ToolkitState } from '../../../shared/toolkits'
import { shownAt } from '../../state/home'
import { hint, pressed } from '../../state/keys'
import { ago } from '../chat/ago'
import { Confirm } from '../Confirm'
import { Button } from '../kit/Button'
import { Chip } from '../kit/Chip'
import { Tag } from '../kit/Tag'
import { Dots } from '../map/Dots'
import { numbered } from '../numbered'
import { Popover } from '../Popover'
import { RenameForm } from '../RenameProject'
import { ToolkitLogo } from '../ToolkitLogo'
import { type ProjectAct, ProjectMenu } from './ProjectMenu'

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
  /** Puts it off the wall into "Archived", or back. */
  onArchive: (dir: string, archived: boolean) => void
  /** Shows its folder in the file manager. */
  onReveal: (dir: string) => void
  /** Moves its folder to the Trash, which the card has asked the person about. */
  onTrash: (dir: string) => void
  /** Its long builds that go on after it was closed, and those that have ended since; none when absent. */
  away?: readonly AwayBuild[]
  /** "Cancel" of one of those that go on. */
  onCancelAway?: (projectId: string, itemId: string) => void
  /** For tests: the time that "ago" is said from. */
  now?: number
}

type State = 'missing' | 'waiting' | 'failed' | 'ready'

/** How a project stands: what waits for the person comes before what failed. */
function how({ missing }: KnownProject, summary: ProjectSummary | undefined): { state: State; words: string } | null {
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

/** What stands from the card: its menu, or what one of its choices asks. */
type Standing = 'menu' | 'rename' | 'trash'

export function ProjectTag({ project, summary, toolkits, busy, onOpen, onForget, onRename, onArchive, onReveal, onTrash, away = [], onCancelAway, now = Date.now() }: ProjectTagProps) {
  const { dir, name, missing, archived } = project
  const [standing, setStanding] = useState<Standing | null>(null)
  const dots = useRef<HTMLButtonElement>(null)
  const anchor = dots.current
  const put = (act: ProjectAct): void => {
    if (act === 'rename') return setStanding('rename')
    if (act === 'trash') return setStanding('trash')
    setStanding(null)
    if (act === 'reveal') onReveal(dir)
    else if (act === 'archive') onArchive(dir, !archived)
    else onForget(dir)
  }
  /** Not what is typed or pressed in what stands from the card: that is its own. */
  const mine = (e: { target: EventTarget }): boolean => (e.target as Element).closest?.('.popover') == null
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (missing || !mine(e) || !pressed(e, 'projects.menu')) return
    e.preventDefault()
    setStanding('menu')
  }
  const onContextMenu = (e: MouseEvent<HTMLElement>): void => {
    if (missing || !mine(e)) return
    e.preventDefault()
    setStanding('menu')
  }
  const stands = how(project, summary)
  const tone = stands?.state === 'waiting' ? 'waiting' : stands?.state === 'failed' ? 'failed' : 'plain'
  const faces = (summary?.toolkits ?? []).map((id) => {
    const there = toolkits.find((one) => one.id === id)
    return { id, name: there?.name ?? id, icon: there?.icon }
  })
  const said = when(project, summary, now)
  return (
    <Tag as="li" tone={tone} className="project-row" data-state={stands?.state} onKeyDown={onKeyDown} onContextMenu={onContextMenu}>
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
      {away.map((build) => (
        <div key={`${build.item}#${build.number}`} className="project-away-row" data-away={build.ended?.status ?? 'building'}>
          <p className="project-away" role="status">
            {numbered(awayWords(build))}
          </p>
          {!build.ended && (
            <Button variant="quiet" className="project-away-cancel" aria-label={`Cancel the build of ${build.item}`} onClick={() => onCancelAway?.(build.projectId, build.item)}>
              Cancel
            </Button>
          )}
        </div>
      ))}
      {!missing && (
        <>
          <button
            ref={dots}
            type="button"
            className="molda-button molda-button-quiet project-menu-button"
            aria-haspopup="menu"
            aria-expanded={standing === 'menu'}
            aria-label={`Menu of ${name}`}
            title={`Menu of ${name} (${hint('projects.menu')})`}
            onClick={() => setStanding(standing === 'menu' ? null : 'menu')}
          >
            <Dots />
          </button>
          {standing === 'menu' && <ProjectMenu name={name} archived={archived} anchor={anchor} onChoose={put} onClose={() => setStanding((now) => (now === 'menu' ? null : now))} />}
          {standing === 'rename' && (
            <Popover anchor={anchor} width={290} aria-label={`Rename ${name}`} onClose={() => setStanding(null)}>
              <RenameForm name={name} rename={(next) => onRename(dir, next)} onDone={() => setStanding(null)} />
            </Popover>
          )}
          {standing === 'trash' && (
            <Confirm
              label={`Move ${name} to the Trash?`}
              accept="Move to Trash"
              cancel="Keep it"
              anchor={anchor}
              onAccept={() => {
                setStanding(null)
                onTrash(dir)
              }}
              onCancel={() => setStanding(null)}
            >
              Its folder, {shownAt(dir)}, goes to the system Trash, where you can get it back. MOLDA takes it off the list.
            </Confirm>
          )}
        </>
      )}
      {missing && (
        <Button variant="quiet" className="project-forget" aria-label={`Forget ${name}`} onClick={() => onForget(dir)}>
          Forget
        </Button>
      )}
    </Tag>
  )
}
