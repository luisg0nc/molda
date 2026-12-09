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
 * The window could not take the question: there is none, it was closed, its page is gone or does not respond, or it
 * did not say it had the question in its `heardMs`. Whoever asked may go on as if there were no window to ask.
 */
export class NotHeard extends NoAnswer {}

/** Of each window `watchRenderer` was handed: whether its page is gone, or does not respond now. */
const renderers = new WeakMap<BrowserWindow, { gone: boolean; stuck: boolean }>()

/**
 * Keeps how the window's page stands, for the questions asked of it: gone (`render-process-gone`, until a page loads
 * again) and not responding (`unresponsive`, until `responsive`). Called once, as the window is made.
 */
export function watchRenderer(win: BrowserWindow): void {
  const state = { gone: false, stuck: false }
  renderers.set(win, state)
  win.on('unresponsive', () => void (state.stuck = true))
  win.on('responsive', () => void (state.stuck = false))
  win.webContents.on('render-process-gone', () => void (state.gone = true))
  win.webContents.on('did-finish-load', () => void (state.gone = false))
}

/** Why the window's page cannot take a question now; null when it can. */
function down(win: BrowserWindow): string | null {
  const state = renderers.get(win)
  if (state?.gone || win.webContents.isCrashed?.()) return "the window's page is gone"
  return state?.stuck ? "the window's page does not respond" : null
}

/**
 * Asks the window to do something it alone can, and waits for what it answers. Rejects with the window's own words when
 * it answers `{ error }`, and with `NoAnswer` when it does not answer in time. Rejects with `NotHeard` when there is no
 * window, it is closed meanwhile, its page is gone or does not respond (before or while it is asked), or, with
 * `heardMs`, when it has not said it has the question (`takeHeard`) by then.
 */
export type AskWindow = <T>(kind: AskKind, request: unknown, timeoutMs: number, opts?: { heardMs?: number }) => Promise<T>

export function windowAsker(window: () => BrowserWindow | null): {
  askWindow: AskWindow
  takeAnswer(id: unknown, answer: unknown): void
  takeHeard(id: unknown): void
} {
  /** What waits for the answer to each question, by its id. */
  const waiting = new Map<number, (answer: unknown) => void>()
  /** What waits for the window to say it has the question, by its id. */
  const hearing = new Map<number, () => void>()
  let nextId = 1

  const askWindow = <T>(kind: AskKind, request: unknown, timeoutMs: number, opts?: { heardMs?: number }): Promise<T> => {
    const win = window()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return Promise.reject(new NotHeard('there is no window'))
    const why = down(win)
    if (why) return Promise.reject(new NotHeard(why))
    return new Promise<T>((resolve, reject) => {
      const id = nextId++
      let unheard: ReturnType<typeof setTimeout> | undefined
      const end = (): void => {
        waiting.delete(id)
        hearing.delete(id)
        clearTimeout(timer)
        clearTimeout(unheard)
        win.removeListener('closed', closed)
        win.removeListener('unresponsive', stuck)
        win.webContents.removeListener('render-process-gone', gone)
      }
      const give = (error: Error): void => {
        end()
        reject(error)
      }
      const closed = (): void => give(new NotHeard('the window was closed'))
      const stuck = (): void => give(new NotHeard("the window's page does not respond"))
      const gone = (): void => give(new NotHeard("the window's page is gone"))
      const timer = setTimeout(() => give(new NoAnswer(`the window did not answer in ${timeoutMs / 1000} s`)), timeoutMs)
      if (opts?.heardMs !== undefined) {
        const heardMs = opts.heardMs
        unheard = setTimeout(() => give(new NotHeard(`the window did not take the question in ${heardMs / 1000} s`)), heardMs)
        hearing.set(id, () => clearTimeout(unheard))
      }
      waiting.set(id, (answer) => {
        end()
        const error = (answer as { error?: unknown } | null | undefined)?.error
        if (typeof error === 'string') reject(new Error(error))
        else resolve(answer as T)
      })
      win.once('closed', closed)
      win.once('unresponsive', stuck)
      win.webContents.once('render-process-gone', gone)
      win.webContents.send('view:ask', { id, kind, request })
    })
  }

  return {
    askWindow,
    /** The window's answer to question `id`. One that is late, repeated or of no question is dropped. */
    takeAnswer(id, answer) {
      if (typeof id === 'number') waiting.get(id)?.(answer)
    },
    /** The window says it has question `id`, and will show it: its `heardMs` is over. */
    takeHeard(id) {
      if (typeof id === 'number') hearing.get(id)?.()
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
