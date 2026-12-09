// What main asks of the window: the one way to ask it for something it alone can do and wait for what it answers, and
// what is kept of the view it shows. What the window says is not taken at its word.

import type { Ref } from '@molda/sdk'
import type { BrowserWindow } from 'electron'
import type { SelectionResult } from '../shared/bridge'
import type { LookRequest } from '../shared/look'
import { parseRef } from '../shared/ref'
import type { ShowAnswer, ShowRequest } from '../shared/views'
import type { SelectionBook } from './selection'

/**
 * `confirm`: a question the person answers yes or no (`ConfirmItemRequest`). `leave`: the yes before a quit or a close
 * loses a long build (`LeaveRequest`), asked whatever the window shows. `preview`: a binary glTF to draw as a PNG
 * (`DrawRequest`), for a shelf entry's or a library entry's picture, which belongs to no project.
 */
export type AskKind = 'show' | 'look' | 'confirm' | 'leave' | 'preview'

/** The window gave no answer: there is none, it took too long, or it was closed. */
export class NoAnswer extends Error {}

/**
 * Asks the window to do something it alone can, and waits for what it answers. Rejects with the window's own words when
 * it answers `{ error }`, and with `NoAnswer` when there is no window, it does not answer in time, or it is closed
 * meanwhile.
 */
export type AskWindow = <T>(kind: AskKind, request: unknown, timeoutMs: number) => Promise<T>

export function windowAsker(window: () => BrowserWindow | null): { askWindow: AskWindow; takeAnswer(id: unknown, answer: unknown): void } {
  /** What waits for the answer to each question, by its id. */
  const waiting = new Map<number, (answer: unknown) => void>()
  let nextId = 1

  const askWindow = <T>(kind: AskKind, request: unknown, timeoutMs: number): Promise<T> => {
    const win = window()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return Promise.reject(new NoAnswer('there is no window'))
    return new Promise<T>((resolve, reject) => {
      const id = nextId++
      const end = (): void => {
        waiting.delete(id)
        clearTimeout(timer)
        win.removeListener('closed', closed)
      }
      const closed = (): void => {
        end()
        reject(new NoAnswer('the window was closed'))
      }
      const timer = setTimeout(() => {
        end()
        reject(new NoAnswer(`the window did not answer in ${timeoutMs / 1000} s`))
      }, timeoutMs)
      waiting.set(id, (answer) => {
        end()
        const error = (answer as { error?: unknown } | null | undefined)?.error
        if (typeof error === 'string') reject(new Error(error))
        else resolve(answer as T)
      })
      win.once('closed', closed)
      win.webContents.send('view:ask', { id, kind, request })
    })
  }

  return {
    askWindow,
    /** The window's answer to question `id`. One that is late, repeated or of no question is dropped. */
    takeAnswer(id, answer) {
      if (typeof id === 'number') waiting.get(id)?.(answer)
    }
  }
}

export const SHOW_TIMEOUT_MS = 10_000
/** How many of the refs asked to be shown selected are remembered: an offer may be taken up later. */
export const MOST_REMEMBERED = 20
/** The most characters of a view's name that is held: with the longest selection it fits the host's part of a prompt. */
export const MOST_VIEW = 80
export const NOT_ASKED = 'Claude has not asked to show that.'

/**
 * A view's name: `map`, `assembly`, an item, an item's view, or Compare's two builds of an item (`<item>@<from>..<to>`).
 * It goes into prompts, so it is one word of these.
 */
const VIEW = /^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*|@\d{1,9}\.\.\d{1,9})?$/

/** `show` as main has it, and the view the window says it shows. */
export class ViewDesk {
  private seen: { projectId: string; view: string } | null = null
  /** What was asked to be shown selected, by project and ref. */
  private readonly asked: Array<{ projectId: string; ref: Ref }> = []

  constructor(
    private readonly askWindow: AskWindow,
    private readonly selection: Pick<SelectionBook, 'set'>
  ) {}

  show(request: ShowRequest): Promise<ShowAnswer> {
    const { projectId, ref, how } = request
    if (how === 'select' && ref !== null) {
      this.asked.push({ projectId, ref })
      if (this.asked.length > MOST_REMEMBERED) this.asked.shift()
    }
    return this.askWindow<ShowAnswer>('show', request, SHOW_TIMEOUT_MS)
  }

  /**
   * Selects, as the agent's, a ref the agent asked to be shown selected: the window says when it shows it, which for an
   * offer is when the person takes it up. The window may not set a selection as the agent's otherwise.
   */
  selectShown(projectId: string, ref: unknown): SelectionResult {
    const known = this.asked.some((one) => one.projectId === projectId && one.ref === ref)
    if (!known || typeof ref !== 'string' || !parseRef(ref)) return { ok: false, problem: NOT_ASKED }
    return this.selection.set(projectId, [ref], 'agent')
  }

  /**
   * Asks for a picture of a view (`LookAnswer`; what comes back is not yet taken for one). The window gives up at the
   * request's own time, and whoever asks counts it too: the wait here is a second longer, so as not to be first.
   */
  look(request: LookRequest): Promise<unknown> {
    return this.askWindow<unknown>('look', request, request.timeoutMs + 1_000)
  }

  /** The window shows this view of this project from now on. What is no view's name leaves none held. */
  tellLooking(projectId: string, view: unknown): void {
    this.seen = typeof view === 'string' && view.length <= MOST_VIEW && VIEW.test(view) ? { projectId, view } : null
  }

  looking(projectId: string): string | null {
    return this.seen?.projectId === projectId ? this.seen.view : null
  }
}
