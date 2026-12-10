// What the window asks of main about projects, and what it hears: opening, making, forgetting and closing one. Main
// alone says which project is open; the store only draws it.

import type { ProjectInfo } from '../../shared/project'
import type { AnswerResult, OpenResult, RenameResult } from '../../shared/bridge'
import type { NewProjectDraft } from '../ui/projects/StartProject'
import { reason } from '../ui/reason'
import { chatActions } from './chat'
import { projectToolkitActions } from './projectToolkits'
import { actions, store } from './store'

/** Another project on show, or none: the chats drawn of the one before are let go (main has ended its session). */
function show(project: ProjectInfo | null): void {
  if (store.getState().project?.id !== project?.id) chatActions.dropAll()
  if (project) actions.openProject(project)
  else if (store.getState().project) {
    actions.closeProject()
    void refresh()
  }
}

/** Each read of the summaries is numbered: an answer older than the last ask is let go. */
let summarised = 0

/** What the room shows of each project. Not waited for: the list is shown without it. */
async function summarise(): Promise<void> {
  const ask = ++summarised
  await window.molda.projects.summaries().then(
    (summaries) => {
      if (ask === summarised) store.setState({ summaries })
    },
    (e: unknown) => actions.problem(reason(e))
  )
}

/** The list of the projects opened before, read again: a folder may have gone since. */
async function refresh(): Promise<void> {
  await window.molda.projects.known().then(
    (known) => {
      store.setState({ known })
      void summarise()
    },
    (e: unknown) => actions.problem(reason(e))
  )
}

/** The chat main started with a new project, which this window did not ask for: taken if no other is held. */
async function takeSession(projectId: string): Promise<void> {
  const { running } = await window.molda.session.current(projectId)
  const { project, session } = store.getState()
  if (running && project?.id === projectId && session === null) actions.setSession(running)
}

/** One opening, making or closing at a time. */
async function inTurn<T>(change: () => Promise<T>, say: (text: string) => void): Promise<T | undefined> {
  if (store.getState().busy) return undefined
  store.setState({ busy: true })
  try {
    return await change()
  } catch (e) {
    say(reason(e))
    return undefined
  } finally {
    store.setState({ busy: false })
  }
}

/** What main answered an opening with: the project to show, or the words of why there is none. */
async function take(result: OpenResult): Promise<OpenResult> {
  if (result.ok) show(result.project)
  else {
    actions.problem(result.problem)
    await refresh()
  }
  return result
}

export const projects = {
  refresh,
  open(dir: string): Promise<OpenResult | undefined> {
    return inTurn(async () => {
      actions.problem(null)
      return take(await window.molda.projects.open(dir))
    }, actions.problem)
  },
  /** "Open a folder": the dialog, and the folder chosen in it. */
  async pickAndOpen(): Promise<void> {
    const dir = await window.molda.projects.pickFolder().catch((e: unknown) => void actions.problem(reason(e)))
    if (dir) await projects.open(dir)
  },
  /** "New project": "What are you making?". */
  startNew(): void {
    store.setState({ starting: true, problem: null })
  },
  leaveNew(): void {
    store.setState({ starting: false, problem: null })
  },
  /** Where the new project's folder goes, by the dialog; null when the person chooses nowhere. */
  async pickParent(): Promise<string | null> {
    actions.problem(null)
    return window.molda.projects.pickParent().catch((e: unknown) => {
      actions.problem(reason(e))
      return null
    })
  },
  async createWith({ files, ...draft }: NewProjectDraft): Promise<void> {
    await inTurn(async () => {
      actions.problem(null)
      const paths = files.map((file) => window.molda.files.pathOf(file))
      // Main would refuse the whole drop for one of these, once the project is made.
      const nowhere = files.find((_file, i) => paths[i] === '')
      if (nowhere) return actions.problem(`${nowhere.name} is not a file on this computer. Take it out, then start.`)
      const result = await take(await window.molda.projects.createWith({ ...draft, files: paths }))
      if (!result.ok) return
      // They were switched after the project was shown.
      void projectToolkitActions.refresh()
      await takeSession(result.project.id)
    }, actions.problem)
  },
  /** An answer from the room to a question of any known project. What main made of it, and the room reads them again. */
  async answer(dir: string, entryId: string, answer: string): Promise<AnswerResult> {
    try {
      return await window.molda.brief.answer(dir, entryId, answer)
    } finally {
      await summarise()
    }
  },
  /** Calls a known project `name`, and reads the list again. The open one's new name comes as a change of it. */
  async rename(dir: string, name: string): Promise<RenameResult> {
    const result = await window.molda.projects.rename(dir, name)
    if (result.ok) await refresh()
    return result
  },
  async forget(dir: string): Promise<void> {
    await window.molda.projects.forget(dir).catch((e: unknown) => actions.problem(reason(e)))
    await refresh()
  },
  /** Puts a project off the wall of the room into "Archived", or back. */
  async archive(dir: string, archived: boolean): Promise<void> {
    await window.molda.projects.archive(dir, archived).catch((e: unknown) => actions.problem(reason(e)))
    await refresh()
  },
  async reveal(dir: string): Promise<void> {
    await window.molda.projects.reveal(dir).catch((e: unknown) => actions.problem(reason(e)))
  },
  /** Moves a project's folder to the Trash, which the person said yes to. A refusal is said in the room; the list is read again either way. */
  async trash(dir: string): Promise<void> {
    actions.problem(null)
    await window.molda.projects.trash(dir).then(
      (result) => {
        if (!result.ok) actions.problem(result.problem)
      },
      (e: unknown) => actions.problem(reason(e))
    )
    await refresh()
  },
  async close(): Promise<void> {
    await inTurn(async () => {
      // Kept open by the person, so that a long build of it goes on: the project stays on show.
      if (await window.molda.projects.close()) show(null)
    }, actions.notice)
  }
}

/**
 * What main holds open, now and from now on: the project opened at start, the same after the window is reloaded, and
 * each change after that. Whether Claude Code is here is asked once. Returns what stops it.
 */
export function connectProjects(): () => void {
  let heard = false
  const off = window.molda.projects.onChange((project) => {
    heard = true
    show(project)
  })
  void window.molda.projects.current().then(
    // A change heard meanwhile is newer than what was asked for.
    (project) => !heard && project && show(project),
    (e: unknown) => actions.problem(reason(e))
  )
  void window.molda.ready.host().then(
    ({ claude, agentReplaced }) => store.setState({ claude, agentReplaced }),
    () => {}
  )
  void refresh()
  return off
}
