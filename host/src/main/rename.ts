// "Rename": a project's name is `molda.json`'s, written through a `ProjectBook` as the rest of the file is. The folder
// keeps its own name: the project's id, its place in the list of known ones and the agent's history hang on its path.

import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { PROJECT_FILE } from '../shared/projectFile'
import { displayNameProblem } from '../shared/projectName'
import { Notices } from './notices'
import type { Opened } from './opened'
import { isFolderOf, projectOf, ProjectRefused } from './project'
import { ProjectBook } from './projectFile'

export interface RenameDeps {
  opened: Pick<Opened, 'project' | 'book'>
  /** The folders of the known projects. */
  known(): string[]
  /** Whether the open project still waits for the answer to what its toolkits offer for its folder. */
  offering(projectId: string): boolean
}

/** Whether there is anything where the project's file goes. What it is, the book finds out. */
const hasFile = (dir: string): Promise<boolean> =>
  stat(join(dir, PROJECT_FILE)).then(
    () => true,
    (e: NodeJS.ErrnoException) => e.code !== 'ENOENT'
  )

/** The book of a project that is not open, which tells no one: what it refuses is the answer here. */
const closedBook = (dir: Awaited<ReturnType<typeof projectOf>>): Promise<ProjectBook> =>
  ProjectBook.open(dir, { notices: new Notices(() => {}), loadedToolkits: () => [] })

/** Renames the project in `dir`, which the window names. It rejects with why not, in words for the person. */
export async function renameProject(dir: string, asked: unknown, deps: RenameDeps): Promise<void> {
  const name = typeof asked === 'string' ? asked.trim() : ''
  const wrong = displayNameProblem(name)
  if (wrong !== null) throw new ProjectRefused(wrong)
  // Only a folder the list or the screen shows is written in.
  const open = deps.opened.project()
  if (!deps.known().includes(dir) && open?.dir !== dir) throw new ProjectRefused(`${dir} is no project MOLDA knows.`)
  const project = await projectOf(dir)
  const isOpen = open !== null && (await isFolderOf(open, dir))
  // A folder with a project file is offered no more (`folders.ts`), so the file is not made while an offer waits, nor
  // for a folder that has not been asked about.
  if (isOpen && deps.offering(open.id)) throw new ProjectRefused('First answer what your toolkits offer to bring in from this folder.')
  if (!isOpen && !(await hasFile(project.dir))) throw new ProjectRefused(`${project.name} has no molda.json yet. Open it, then rename it.`)
  const book = isOpen ? deps.opened.book() : await closedBook(project)
  if (!book) throw new ProjectRefused(`The project ${project.name} is not open.`)
  await book.change((file) => ({ ...file, name }))
}
