// The UiHost a toolkit's UI module is handed: all it reaches the app through. What it registers and listens to is its
// own, and goes when it is released. A host that has been released takes no more calls: a module that was too slow, or
// failed, still holds one.

import type { UiHost } from '@molda/sdk/ui'
import * as THREE from 'three'
import { APP, APP_TITLE } from '../../shared/app'
import { BUILDS_ARE_THE_HOSTS, BUILDS_FOLDER } from '../../shared/builds'
import { ITEM_ID, parseRef } from '../../shared/ref'
import type { ToolkitState } from '../../shared/toolkits'
import { jsonBody } from '../../shared/uiBody'
import { uiLayers } from '../scene/layers'
import { briefActions } from '../state/brief'
import { composerInsert } from '../state/composerInsert'
import { markActions } from '../state/marks'
import { navActions } from '../state/nav'
import { inPress } from '../state/press'
import { selectionActions } from '../state/selection'
import { store } from '../state/store'
import { alternatesPart } from './uiParts/alternates'
import { buildsOn } from './uiParts/builds'
import { controlsPart } from './uiParts/controls'
import { itemsPart } from './uiParts/items'
import type { UiPartContext } from './uiParts/part'
import { sceneToolsPart } from './uiParts/sceneTools'
import { stagePart } from './uiParts/stage'
import { goodBuild, uiViews } from './views'

/** One name of a path, which can only lead one step down. */
const isName = (name: unknown): boolean => typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name)

/** A listener of a toolkit's, whose faults are logged. */
const guarded =
  <T>(fn: (value: T) => void) =>
  (value: T): void => {
    try {
      fn(value)
    } catch (e) {
      console.error(e)
    }
  }

/** By item, the build the views of each of these refs' items are told to draw; those with none are left out. */
function drawnBuilds(refs: unknown): Record<string, number> {
  const drawn: Record<string, number> = {}
  for (const ref of Array.isArray(refs) ? refs : []) {
    const item = typeof ref === 'string' ? parseRef(ref)?.item : undefined
    const build = item === undefined ? undefined : goodBuild(item)
    if (build !== undefined) drawn[item!] = build
  }
  return drawn
}

/**
 * `violated` is told when the module registers a view or a panel its manifest does not list: that is a failure of the
 * whole UI, whether or not the module lets the refusal through.
 */
export function makeUiHost(toolkit: ToolkitState, violated: (reason: string) => void): { host: UiHost; release(): void } {
  const { id, version } = toolkit
  let released = false
  /** What stops each thing it listens to. */
  const listening = new Set<() => void>()

  const check = (): void => {
    if (released) throw new Error(`${APP_TITLE} has released the toolkit ${id}: this host takes no more calls.`)
  }
  const listen = (stop: () => void): (() => void) => {
    const off = (): void => {
      if (listening.delete(off)) stop()
    }
    listening.add(off)
    return off
  }
  /** What the pieces of the contract that live in `uiParts/` are handed. */
  const part: UiPartContext = { toolkit, check, listen }

  const scene: UiHost['scene'] = {
    get three() {
      check()
      return THREE
    },
    controls: controlsPart(part),
    alternates: alternatesPart(part),
    tools: sceneToolsPart(part),
    stage: stagePart(part),
    layers: {
      register: (kind, layer) => {
        check()
        if (!toolkit.items.some((one) => one.kind === kind)) throw new Error(`scene.layers.register: toolkit.json does not list the kind "${kind}"`)
        if (typeof layer?.attach !== 'function') throw new Error('a layer has an attach function')
        uiLayers.add(id, kind, (drawn, ctx) => layer.attach(drawn, ctx))
      }
    }
  }

  // What the toolkit is handed of the marks is its own copy.
  const marks: UiHost['marks'] = {
    list: (itemId) => {
      check()
      return structuredClone(markActions.of(itemId))
    },
    on: (fn) => {
      check()
      const hear = guarded(fn)
      return listen(markActions.on((all) => hear(structuredClone(all))))
    },
    // The person's own: their click in its view. Main holds it to its rules.
    add: async (mark) => {
      check()
      const read = jsonBody(mark)
      if (!read.ok) throw new Error(read.problem)
      const asked = read.body as Parameters<UiHost['marks']['add']>[0]
      return markActions.add({ ...asked, drawn: goodBuild(asked?.item) })
    }
  }

  /** A `molda-project://` URL of a file under this toolkit's folder in the project. */
  const fileUrl = (projectId: string, inside: string[]): string =>
    `${APP.name}-project://${[projectId, id, ...inside].map(encodeURIComponent).join('/')}`

  /** A view or a panel the module registers: one its manifest lists, with a mount. */
  const checkDrawn = (noun: 'view' | 'panel', kind: string, drawnId: string, def: { mount?: unknown } | undefined): void => {
    check()
    if (!toolkit.uiModule?.[`${noun}s`].some((one) => one.kind === kind && one.id === drawnId)) {
      const reason = `registers the ${noun} "${drawnId}" of the kind "${kind}", which toolkit.json does not list`
      violated(reason)
      throw new Error(reason)
    }
    if (typeof def?.mount !== 'function') throw new Error(`a ${noun} has a mount function`)
  }

  const brief: UiHost['brief'] = {
    list: (itemId) => {
      check()
      return briefActions.of(itemId)
    },
    on: (itemId, fn) => {
      check()
      return listen(briefActions.on(itemId, guarded(fn)))
    },
    // The person's own, from what they did in its view. Async, so that it rejects, as the contract says it fails.
    add: async (entry) => {
      check()
      if (entry?.check === undefined) return briefActions.add(entry)
      // Refused whole: an entry added without the check it was asked with would say it is checked by nothing.
      const { check: name, params } = (entry.check ?? {}) as { check?: unknown; params?: unknown }
      const read = jsonBody(params)
      if (typeof name !== 'string' || !read.ok || typeof read.body !== 'object' || read.body === null || Array.isArray(read.body)) {
        throw new Error("A check is a check's name and its params, which are JSON.")
      }
      // Its own: a toolkit names no other's check. Main holds it to the item's kind and the check's input.
      return briefActions.add(entry, { test: 'toolkit', toolkit: id, check: name, params: read.body as Record<string, unknown> })
    }
  }

  const host: UiHost = {
    toolkit: { id, version },
    call: async <T>(op: string, body?: unknown): Promise<T> => {
      // Asked before anything is awaited: whether the person's act is being dealt now, as `chat.insert` asks.
      const pressed = inPress() && globalThis.navigator?.userActivation?.isActive === true
      check()
      // Refused here, so that nothing of it is sent.
      const read = jsonBody(body)
      if (!read.ok) throw new Error(read.problem)
      const answer = await window.molda.toolkitUi.call(id, op, read.body, pressed)
      if (!answer.ok) throw new Error(answer.problem)
      return answer.value as T
    },
    on: (event, fn) => {
      check()
      const hear = guarded(fn)
      return listen(
        window.molda.toolkitUi.onEvent((m) => {
          if (m.id === id && m.event === event) hear(m.body)
        })
      )
    },
    show: async (where) => {
      check()
      const project = store.getState().project
      if (!project) throw new Error('No project is open.')
      const { view, ref, problem, build } = where
      // The build says which list a problem's number is of, so it goes with a problem alone.
      const of = problem === undefined ? {} : { problem, ...(build === undefined ? {} : { build }) }
      const asked = { view, ...(ref === undefined ? {} : { ref }), ...of }
      const resolved = await window.molda.view.resolveShow(project.id, asked)
      // Main takes a while: the toolkit may have been released, or the project left, meanwhile.
      check()
      if (!resolved.ok) throw new Error(resolved.problem)
      const { request } = resolved
      if (store.getState().project?.id !== request.projectId) throw new Error('that project is not on show')
      await navActions.showFromPerson(request.view, request.ref, request.how, request.at)
    },
    views: {
      register: (kind, viewId, view) => {
        checkDrawn('view', kind, viewId, view)
        uiViews.add(id, kind, viewId, view)
      }
    },
    panels: {
      register: (kind, panelId, panel) => {
        checkDrawn('panel', kind, panelId, panel)
        uiViews.addPanel(id, kind, panelId, panel)
      }
    },
    builds: {
      url: (project, itemId, number, ...inside) => {
        check()
        const isBuild = ITEM_ID.test(itemId) && Number.isSafeInteger(number) && number >= 1
        if (!isBuild || !inside.length || !inside.every(isName)) {
          throw new Error(
            `builds.url takes an item's id, a build's number and the names that lead to a file in its folder, one for each step, none empty or "..": ${JSON.stringify([itemId, number, ...inside])}`
          )
        }
        // Where the app makes each build's folder (`main/builds/outs.ts`).
        return fileUrl(project.id, ['builds', itemId, String(number), ...inside])
      },
      problems: async (project, itemId, number) => {
        check()
        if (!ITEM_ID.test(itemId) || !Number.isSafeInteger(number) || number < 1) {
          throw new Error(`builds.problems takes an item's id and a build's number: ${JSON.stringify([itemId, number])}`)
        }
        return window.molda.builds.problems(project.id, itemId, number)
      },
      on: buildsOn(part)
    },
    items: itemsPart(part),
    chat: {
      insert: (text) => {
        check()
        composerInsert.insert(text)
      }
    },
    selection: {
      get: () => {
        check()
        return structuredClone(selectionActions.get())
      },
      set: (refs) => {
        check()
        // It answers nothing by the contract, so a refusal is said where whoever writes the toolkit looks.
        void selectionActions.set(refs, `view:${id}`, drawnBuilds(refs)).then((result) => {
          if (!result.ok) console.warn(`${id}: its selection was refused: ${result.problem}`)
        })
      },
      on: (fn) => {
        check()
        const hear = guarded(fn)
        return listen(selectionActions.on((selection) => hear(structuredClone(selection))))
      }
    },
    get scene() {
      check()
      return scene
    },
    storage: {
      url: (project, ...inside) => {
        check()
        if (!inside.length || !inside.every(isName)) {
          throw new Error(`storage.url takes the names that lead to a file, one for each step, none empty or "..": ${JSON.stringify(inside)}`)
        }
        if (inside[0] === BUILDS_FOLDER) throw new Error(BUILDS_ARE_THE_HOSTS)
        return fileUrl(project.id, inside)
      }
    },
    get marks() {
      check()
      return marks
    },
    brief
  }

  return {
    host,
    release: () => {
      released = true
      for (const off of [...listening]) off()
    }
  }
}
