// Loading and letting go of the toolkits' UI modules, as the list of toolkits says. A toolkit is trusted code, but its
// faults are its own: one whose module throws, hangs or registers what it should not is failed with why, and the rest
// of the window works.

import type { ToolkitUi } from '@molda/sdk/ui'
import { APP } from '../../shared/app'
import type { ToolkitState, UiState } from '../../shared/toolkits'
import { said, within } from '../../shared/within'
import { uiLayers } from '../scene/layers'
import { sceneTools } from '../state/sceneTools'
import { toolkitsStore } from '../state/toolkits'
import { makeUiHost } from './uiHost'
import { uiViews } from './views'

/** For the import and `activate` together. */
export const UI_TIMEOUT_MS = 10_000

/** The window keeps each module it has imported under its address: a query of its own for each load reads it anew. */
let loads = 0
const LOAD_QUERY = /\?load=\d+/g

type Import = (url: string) => Promise<unknown>

/** One start of a toolkit's UI, from the moment it is asked for until the toolkit goes, however it fared. */
interface Held {
  start: number
  /** It has failed or been let go: nothing more of it is taken. */
  over: boolean
  /** The module of one that has loaded, which is deactivated when it is let go. */
  module?: ToolkitUi
  release(): void
  settled: Promise<void>
}

type WithUi = ToolkitState & { uiModule: NonNullable<ToolkitState['uiModule']> }

const hasUi = (toolkit: ToolkitState): toolkit is WithUi => toolkit.status === 'loaded' && toolkit.uiModule !== undefined

function addressOf({ id, uiModule }: WithUi): string {
  const path = uiModule.path.split('/').filter((name) => name !== '' && name !== '.')
  return `${APP.name}-toolkit://${id}/${path.map(encodeURIComponent).join('/')}?load=${++loads}`
}

/** Tells a module to stop. It is not waited for: nothing of the window depends on it. */
function deactivate(id: string, module: ToolkitUi): void {
  void (async () => module.deactivate?.())().catch((e: unknown) => console.error(`${id}: deactivate failed: ${said(e)}`))
}

export class UiLoader {
  /** By toolkit. */
  private readonly held = new Map<string, Held>()
  /** The toolkits whose standing the views have been told. */
  private known = new Set<string>()

  constructor(private readonly importModule: Import = (url) => import(/* @vite-ignore */ url)) {}

  /**
   * Makes the UIs what the list says they are: loads what is new, each beside the others, and lets go of what has gone.
   * Answers once those of the list have loaded or failed. It does not reject.
   */
  async load(states: ToolkitState[]): Promise<void> {
    const wanted = states.filter(hasUi)
    for (const [id, one] of [...this.held]) {
      if (!wanted.some((toolkit) => toolkit.id === id && toolkit.uiModule.start === one.start)) this.drop(id, one)
    }
    const without = states.filter((toolkit) => toolkit.status === 'loaded' && !toolkit.uiModule).map((toolkit) => toolkit.id)
    const now = new Set([...without, ...wanted.map((toolkit) => toolkit.id)])
    for (const id of this.known) if (!now.has(id)) uiViews.stand(id, null)
    for (const id of without) uiViews.stand(id, { state: 'none' })
    this.known = now
    await Promise.all(wanted.map((toolkit) => (this.held.get(toolkit.id) ?? this.start(toolkit)).settled))
  }

  private start(toolkit: WithUi): Held {
    const { id, uiModule } = toolkit
    const one: Held = { start: uiModule.start, over: false, release: () => {}, settled: Promise.resolve() }
    this.held.set(id, one)
    uiViews.stand(id, { state: 'loading' })
    one.settled = this.activate(toolkit, one)
    return one
  }

  private async activate(toolkit: WithUi, one: Held): Promise<void> {
    const { id, uiModule } = toolkit
    const { host, release } = makeUiHost(toolkit, (reason) => this.fail(id, one, reason))
    one.release = release
    const url = addressOf(toolkit)
    // The import is timed with the call: a module may await at its top. Null once there is no use for it.
    const starting = (async (): Promise<ToolkitUi | null> => {
      const module = (await this.importModule(url)) as ToolkitUi
      if (one.over) return null
      if (typeof module?.activate !== 'function') throw new Error(`${uiModule.path} exports no activate`)
      await module.activate(host)
      return module
    })()
    try {
      const done = await within(starting, UI_TIMEOUT_MS)
      if (done) {
        const module = done.value
        if (!module) return
        // Failed or let go while it was starting.
        if (one.over) return deactivate(id, module)
        one.module = module
        uiViews.stand(id, { state: 'loaded' })
        this.report(id, one, { state: 'loaded' })
        return
      }
    } catch (e) {
      this.fail(id, one, said(e).replace(LOAD_QUERY, ''))
      return
    }
    this.fail(id, one, `did not finish loading in ${UI_TIMEOUT_MS / 1000} s`)
    // It may still finish: then it is told to stop.
    void starting.then(
      (module) => module && deactivate(id, module),
      () => {}
    )
  }

  /** Takes away what a UI registered. */
  private end(id: string, one: Held): void {
    one.over = true
    // The tools, the views and the layers first: what is held, mounted or attached is taken off while its host still
    // takes calls.
    sceneTools.remove(id)
    uiViews.remove(id)
    uiLayers.remove(id)
    one.release()
    const { module } = one
    delete one.module
    if (module) deactivate(id, module)
  }

  /** This start of the UI has failed: said once, to the views and to main. */
  private fail(id: string, one: Held, problem: string): void {
    if (one.over) return
    this.end(id, one)
    console.error(`${id}: its UI did not load: ${problem}`)
    uiViews.stand(id, { state: 'failed', problem })
    this.report(id, one, { state: 'failed', problem })
  }

  private drop(id: string, one: Held): void {
    this.held.delete(id)
    if (!one.over) this.end(id, one)
  }

  private report(id: string, one: Held, ui: UiState): void {
    window.molda.toolkitUi.report({ id, start: one.start, ui })
  }
}

const loader = new UiLoader()

export const loadToolkitUis = (states: ToolkitState[]): Promise<void> => loader.load(states)

/** The UIs follow the list of toolkits from now on, and as it is now. Returns what stops it. */
export function connectToolkitUis(): () => void {
  const follow = (list: ToolkitState[] | null): void => {
    if (list) void loadToolkitUis(list)
  }
  const off = toolkitsStore.subscribe((state, before) => {
    if (state.list !== before.list) follow(state.list)
  })
  follow(toolkitsStore.getState().list)
  return off
}
