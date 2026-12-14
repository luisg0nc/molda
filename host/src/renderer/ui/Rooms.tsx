// What there is before a project is open: three rooms, chosen by the links of the bar.

import type { KeyboardEvent } from 'react'
import { awayActions, useAwayBuilds } from '../state/awayBuilds'
import { pressed } from '../state/keys'
import { projects } from '../state/projects'
import { actions, type Room, useStore } from '../state/store'
import { toolkitActions, useToolkits } from '../state/toolkits'
import { NavLink } from './NavLink'
import { ProjectsRoom } from './ProjectsRoom'
import { ShelfRoom } from './ShelfRoom'
import { ToolkitsRoom } from './ToolkitsRoom'

const ROOMS: ReadonlyArray<{ room: Room; label: string }> = [
  { room: 'projects', label: 'Projects' },
  { room: 'shelf', label: 'Shelf' },
  { room: 'toolkits', label: 'Toolkits' }
]

/** The rooms, in the bar, the one on show marked. The arrows go from room to room, and the focus with them. */
export function RoomsNav({ room, onRoom }: { room: Room; onRoom: (room: Room) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const way = pressed(e, 'tabs.next') ? 1 : pressed(e, 'tabs.previous') ? -1 : 0
    if (way === 0) return
    e.preventDefault()
    const at = (ROOMS.findIndex((r) => r.room === room) + way + ROOMS.length) % ROOMS.length
    onRoom(ROOMS[at]!.room)
    e.currentTarget.querySelectorAll<HTMLElement>('a')[at]?.focus()
  }
  return (
    <nav className="bar-rooms" aria-label="Rooms" onKeyDown={onKeyDown}>
      {ROOMS.map((r) => (
        <NavLink key={r.room} className="bar-room" current={r.room === room} onFollow={() => onRoom(r.room)}>
          {r.label}
        </NavLink>
      ))}
    </nav>
  )
}

/** The Projects room with what it shows and asks, from the store. */
function KnownProjects() {
  const known = useStore((s) => s.known)
  const busy = useStore((s) => s.busy)
  const problem = useStore((s) => s.problem)
  const claude = useStore((s) => s.claude)
  const summaries = useStore((s) => s.summaries)
  const starting = useStore((s) => s.starting)
  const archivedOpen = useStore((s) => s.archivedOpen)
  const toolkits = useToolkits((s) => s.list)
  const away = useAwayBuilds()
  return (
    <ProjectsRoom
      known={known}
      busy={busy}
      problem={problem}
      claude={claude}
      summaries={summaries}
      toolkits={toolkits}
      starting={starting}
      onOpen={(dir) => void projects.open(dir)}
      onForget={(dir) => void projects.forget(dir)}
      onRename={projects.rename}
      onArchive={(dir, archived) => void projects.archive(dir, archived)}
      onReveal={(dir) => void projects.reveal(dir)}
      onTrash={(dir) => void projects.trash(dir)}
      archivedOpen={archivedOpen}
      onArchivedOpen={actions.openArchived}
      onNew={projects.startNew}
      onLeaveNew={projects.leaveNew}
      onPick={() => void projects.pickAndOpen()}
      onPickParent={projects.pickParent}
      onStart={(draft) => void projects.createWith(draft)}
      onAnswer={projects.answer}
      away={away}
      onCancelAway={(projectId, itemId) => void awayActions.cancel(projectId, itemId)}
    />
  )
}

/** The Toolkits room with what it shows and asks, from the stores; `at` is the toolkit it is shown at, if one. */
export function ListedToolkits({ at }: { at?: string }) {
  const claude = useStore((s) => s.claude)
  const list = useToolkits((s) => s.list)
  const adding = useToolkits((s) => s.adding)
  const downloading = useToolkits((s) => s.downloading)
  const problem = useToolkits((s) => s.problem)
  const asked = useToolkits((s) => s.asked)
  return (
    <ToolkitsRoom
      at={at}
      toolkits={list}
      claude={claude}
      adding={adding}
      problem={problem}
      asked={asked}
      onCheck={(id) => void toolkitActions.check(id)}
      onAction={(id, actionId) => void toolkitActions.action(id, actionId)}
      onCancelAction={(id) => void toolkitActions.cancelAction(id)}
      onEngineIn={toolkitActions.engineIn}
      onRemove={(id) => void toolkitActions.remove(id)}
      onRemoveOther={(id, dir) => void toolkitActions.removeOther(id, dir)}
      onAdd={(how) => void toolkitActions.add(how)}
      onAnswer={toolkitActions.answer}
      downloading={downloading}
      onCancelDownload={toolkitActions.cancelDownload}
    />
  )
}

export function Rooms() {
  const room = useStore((s) => s.room)
  return (
    <main className="room" aria-label={ROOMS.find((r) => r.room === room)!.label}>
      {room === 'projects' ? <KnownProjects /> : room === 'shelf' ? <ShelfRoom /> : <ListedToolkits />}
    </main>
  )
}
