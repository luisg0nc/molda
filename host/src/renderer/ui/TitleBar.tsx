import { useEffect, useRef, useState } from 'react'
// The drawing made for 20 px and under, which is what the bar draws.
import mark from '../../assets/molda-16.svg'
import { APP_TITLE } from '../../shared/app'
import { hint } from '../../shared/keys'
import { useBrief } from '../state/brief'
import { useBuilds } from '../state/builds'
import { shownAt } from '../state/home'
import { useItems } from '../state/items'
import { navActions, useNav } from '../state/nav'
import { isMac } from '../state/platform'
import { projects } from '../state/projects'
import { actions, useStore } from '../state/store'
import { questionsOn } from './brief/applies'
import { ThemeToggle } from './kit/ThemeToggle'
import { ProjectNav } from './ProjectNav'
import { RenameProject } from './RenameProject'
import { RoomsNav } from './Rooms'
import { asksForShelf } from './shelf/keys'
import { ShelfOverlay } from './ShelfOverlay'
import { WindowControls } from './WindowControls'

/**
 * The window's bar, across the top (a drag region; every control and link in it is no-drag, and the project's name,
 * whose tooltip is its folder): MOLDA's mark and name,
 * then the three rooms, or the open project's name and its pages; at the right "Close project", the theme's button and
 * the window controls. A Mac draws its own controls at the left, where the bar leaves their room.
 */
export function TitleBar() {
  const project = useStore((s) => s.project)
  const busy = useStore((s) => s.busy)
  const mac = isMac()
  return (
    <header className={mac ? 'title-row title-row-mac' : 'title-row'} data-region="title">
      <span className="title-brand">
        <img className="title-mark" src={mark} alt={APP_TITLE} width={20} height={20} draggable={false} />
        <span className="title-name" aria-hidden="true">
          {APP_TITLE}
        </span>
      </span>
      {project ? (
        <>
          <span className="title-project" title={shownAt(project.dir)}>
            {project.name}
          </span>
          <RenameProject key={project.id} className="title-rename" name={project.name} rename={(name) => projects.rename(project.dir, name)} />
          <Pages />
        </>
      ) : (
        <>
          <Rooms />
          {/* On a project the pages' room is what grows. */}
          <span className="title-grow" />
        </>
      )}
      {project && <ShelfButton key={project.id} projectId={project.id} />}
      {project && (
        <button type="button" className="molda-button molda-button-quiet title-close" disabled={busy} onClick={() => void projects.close()}>
          Close project
        </button>
      )}
      <ThemeToggle />
      {!mac && <WindowControls />}
    </header>
  )
}

/** "Shelf", which opens its drawer over the project, to put something of it into an item. */
function ShelfButton({ projectId }: { projectId: string }) {
  const [shown, setShown] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (!asksForShelf(e, document.querySelector('[aria-modal="true"]'))) return
      e.preventDefault()
      setShown((was) => !was)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  return (
    <>
      <button ref={button} type="button" className="molda-button molda-button-quiet title-shelf" title={`Shelf (${hint('shelf.open')})`} aria-haspopup="dialog" aria-expanded={shown} onClick={() => setShown(!shown)}>
        Shelf
      </button>
      {shown && <ShelfOverlay projectId={projectId} anchor={button.current} onClose={() => setShown(false)} />}
    </>
  )
}

function Rooms() {
  const room = useStore((s) => s.room)
  return <RoomsNav room={room} onRoom={actions.showRoom} />
}

/** The project's screen hears of the items, the builds and the view; the bar only draws them. */
function Pages() {
  const view = useNav((s) => s.view)
  const items = useItems((s) => s.list)
  const builds = useBuilds((all) => all)
  const { entries, links } = useBrief(useStore((s) => s.project?.id ?? ''))
  const waiting = Object.fromEntries((items ?? []).map((item) => [item.id, questionsOn(item.id, entries, links)]))
  return <ProjectNav view={view} items={items} builds={builds} waiting={waiting} onGo={navActions.go} />
}
