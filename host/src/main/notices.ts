// What main has to tell the person: one channel to the window, and the same words in MOLDA's own log. Some of it is
// said before there is a window to hear it, so all of a run's notices are held, and the window is given them when it
// starts to listen (`ipc.ts`). There are no levels and no history to read: the window shows each until it is dismissed.

import type { BrowserWindow } from 'electron'
import { APP_TITLE } from '../shared/app'
import { howText, type Notice, type NoticeHow } from '../shared/notice'
import type { Opened } from './opened'
import { onNotOwn } from './own'
import { isFolderOf } from './project'

export class Notices {
  /** By id, in the order they were first said. */
  private readonly said = new Map<string, Notice>()
  private readonly listeners = new Set<(notice: Notice) => void>()

  constructor(private readonly log: (line: string) => void) {}

  notify(id: string, text: string, how?: NoticeHow): void {
    this.log(how ? `${text}\n${howText(how)}` : text)
    const notice = { id, text, ...(how ? { how } : {}) }
    this.said.set(id, notice)
    for (const listener of this.listeners) listener(notice)
  }

  held(): Notice[] {
    return [...this.said.values()]
  }

  onNotice(cb: (notice: Notice) => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }
}

/** A folder of a project that MOLDA may not write into is a notice, told once for each folder (`own.ts`). */
export function tellNotOwn(notices: Notices): void {
  onNotOwn((_dir, message) => notices.notify(`not-own:${message}`, message))
}

type Front = Pick<BrowserWindow, 'isDestroyed' | 'isMinimized' | 'restore' | 'show' | 'focus'>

/**
 * MOLDA was started again, handed a folder or nothing: the window comes to the front, and the folder is opened if no
 * project is open. Opening another project ends the open one's session, which is not done on the word of a command
 * line: the person is told why it is not opened.
 */
export async function secondLaunch(handed: unknown, window: Front | null, opened: Opened | undefined, notices: Notices): Promise<void> {
  if (!window || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  if (typeof handed !== 'string' || !handed || !opened) return
  const project = opened.project()
  if (!project) await opened.open(handed).catch((e: Error) => console.error(e.message))
  else if (!(await isFolderOf(project, handed))) {
    notices.notify(`second-launch:${handed}`, `${APP_TITLE} has ${project.dir} open: to work on ${handed}, close that project and open this one.`)
  }
}
