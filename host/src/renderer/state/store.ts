// What the window shows, apart from the chats (`state/chat.ts`). Nothing here changes per frame.
import { useStore as useZustand } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import type { SessionStatus } from '../../shared/bridge'
import type { KnownProject, ProjectInfo } from '../../shared/project'
import type { ProjectSummary } from '../../shared/projectSummary'
import { shownWords } from './home'

/** The rooms there are before a project is open. */
export type Room = 'projects' | 'shelf' | 'toolkits'

export interface AppState {
  /** The room on show while no project is open, and the one a closed project leaves the person in. */
  room: Room
  /** The project that is open, as main holds it. */
  project: ProjectInfo | null
  /** The projects opened before, as main last listed them; null until it has. */
  known: KnownProject[] | null
  /** Whether Claude Code is on this computer; null until main has said. */
  claude: boolean | null
  /** Whether the command of the agent is another than Claude Code's own; null until main has said. */
  agentReplaced: boolean | null
  /** What main read of each known project, for the Projects room; null until it has. */
  summaries: ProjectSummary[] | null
  /** "What are you making?" is on show in the Projects room, behind "New project". */
  starting: boolean
  /** A project is being opened, made or closed. */
  busy: boolean
  /** The session of the open project, running or just ended; null when it has had none since it was opened. */
  session: { sessionId: string; status: SessionStatus } | null
  /** What the status line says once of the open project. */
  notice: string | null
  /** Why a folder did not open or a project was not made, said in the Projects room. */
  problem: string | null
  /** "Archived" of the Projects room is open. The window's, for the run. */
  archivedOpen: boolean
}

const FIRST: AppState = { room: 'projects', project: null, known: null, summaries: null, claude: null, agentReplaced: null, starting: false, busy: false, session: null, notice: null, problem: null, archivedOpen: false }

export const store: StoreApi<AppState> = createStore<AppState>(() => FIRST)

export const actions = {
  showRoom(room: Room): void {
    store.setState({ room, starting: false, problem: null })
  },
  /** A project is on show. What was said of another one is not this one's. */
  openProject(project: ProjectInfo): void {
    const other = store.getState().project?.id !== project.id
    store.setState({ project, starting: false, problem: null, ...(other ? { notice: null, session: null } : {}) })
  },
  /** No project is open: the Projects room. */
  closeProject(): void {
    store.setState({ room: 'projects', project: null, session: null, notice: null })
  },
  setSession(session: AppState['session']): void {
    store.setState({ session })
  },
  notice(notice: string | null): void {
    store.setState({ notice })
  },
  problem(problem: string | null): void {
    store.setState({ problem: problem === null ? null : shownWords(problem) })
  },
  openArchived(archivedOpen: boolean): void {
    store.setState({ archivedOpen })
  },
  /** As the window began: for tests. */
  reset(): void {
    store.setState(FIRST, true)
  }
}

export function useStore<T>(pick: (s: AppState) => T): T {
  return useZustand(store, pick)
}
