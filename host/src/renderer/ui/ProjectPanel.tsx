// The panel of the open project, which hangs from its name in the bar: what is set about the project, in one place.
// Its name, its folder, its toolkits, the zoom its Map opens at, and "Close project".

import { type FormEvent, useEffect, useRef } from 'react'
import { MAX_PROJECT_NAME } from '../../shared/projectName'
import { shownAt } from '../state/home'
import { useDismiss } from './dismiss'
import { Button } from './kit/Button'
import { Popover } from './Popover'
import { ProjectToolkits, type ProjectToolkitsProps } from './ProjectToolkits'
import { type RenameFormProps, useRenaming } from './RenameProject'

export interface ProjectPanelProps {
  /** The name's button, which the panel hangs from. */
  anchor: HTMLElement | null
  name: string
  dir: string
  rename: RenameFormProps['rename']
  onReveal: () => void
  /** What the list of toolkits is drawn from; null before there is one. */
  toolkits: ProjectToolkitsProps | null
  /** The zoom the Map opens at, 1 for 100 %. */
  zoom: number
  onFullZoom: () => void
  /** A project is being opened or closed. */
  busy: boolean
  onCloseProject: () => void
  onClose: () => void
}

export function ProjectPanel({ anchor, name, dir, rename, onReveal, toolkits, zoom, onFullZoom, busy, onCloseProject, onClose }: ProjectPanelProps) {
  const { written, setWritten, problem, busy: renaming, send } = useRenaming(name, rename, onClose)
  const field = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // Not `autoFocus`: the popover is still hidden then, where nothing takes the focus.
  useEffect(() => field.current?.focus({ preventScroll: true }), [])
  useDismiss(true, body, () => anchor, onClose)
  const percent = Math.round(zoom * 100)

  /** The panel goes before what takes the window, or the page, from it. */
  const leave = (go: () => void) => (): void => {
    onClose()
    go()
  }

  return (
    <Popover anchor={anchor} width={410} align="start" className="project-panel" aria-label={`Settings of ${name}`} onClose={onClose}>
      <div
        ref={body}
        className="project-panel-body"
        // The focus gone to something else puts it away; dropped on nothing, as by a press on its ground, it stays.
        onBlur={(e) => {
          const to = e.relatedTarget
          if (to && to !== anchor && !e.currentTarget.contains(to)) onClose()
        }}
      >
        <form
          className="project-panel-section"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            send()
          }}
        >
          <h2>Name</h2>
          <div className="project-panel-name">
            <input ref={field} className="molda-field" aria-label="Name of the project" maxLength={MAX_PROJECT_NAME} value={written} onChange={(e) => setWritten(e.target.value)} />
            <Button variant="ink" type="submit" disabled={renaming}>
              Rename
            </Button>
          </div>
          <p className="project-panel-note">The folder keeps its name.</p>
          {problem !== null && (
            <p className="project-panel-problem selectable" role="alert">
              {problem}
            </p>
          )}
        </form>
        <div className="project-panel-section">
          <h2>Folder</h2>
          <div className="project-panel-row">
            <span className="project-panel-path selectable">{shownAt(dir)}</span>
            <Button onClick={onReveal}>
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
                <path d="M1.8 4.2h4.4l1.4 1.6h6.6v7.4H1.8z" />
              </svg>
              Show in folder
            </Button>
          </div>
        </div>
        {toolkits && (
          <div className="project-panel-section">
            <ProjectToolkits {...toolkits} said onOpen={(id) => leave(() => toolkits.onOpen(id))()} onRoom={leave(toolkits.onRoom)} />
          </div>
        )}
        <div className="project-panel-section">
          <h2>
            Map <small>on this computer</small>
          </h2>
          <div className="project-panel-row">
            <span className="project-panel-percent">{`${percent} %`}</span>
            <span className="project-panel-note">The zoom the Map opens at</span>
            <Button disabled={percent === 100} onClick={onFullZoom}>
              Back to 100 %
            </Button>
          </div>
        </div>
        <div className="project-panel-section">
          <div className="project-panel-row">
            <Button disabled={busy} onClick={leave(onCloseProject)}>
              Close project
            </Button>
          </div>
        </div>
      </div>
    </Popover>
  )
}
