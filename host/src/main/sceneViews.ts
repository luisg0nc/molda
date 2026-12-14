// `host.scene.look` and `host.scene.show`: a toolkit's picture of a view, held to the rules of the `look` tool, and its
// show of one, held to those of the `show` tool, each with scene controls. What a toolkit hands over is checked here.

import type { MainHost, SceneControls } from '@molda/sdk'
import { controlsProblem } from '../shared/controls'
import { LOOK_TIMEOUT_MS, tooSlow } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import { MAX_REF } from '../shared/ref'
import { cameraProblem, sizeProblem, stageProblem } from '../shared/stage'
import { said, within } from '../shared/within'
import { type LookDeps, picture } from './mcp/hostTools'
import { resolveShow, type ShowDeps } from './show'
import type { ViewDesk } from './window'

export type SceneViewsDeps = LookDeps & ShowDeps & { show: ViewDesk['show'] }

type Spec = Parameters<MainHost['scene']['look']>[1]
type Controls = NonNullable<Spec['controls']>

export interface SceneViews {
  look(project: ProjectInfo, spec: Spec): ReturnType<MainHost['scene']['look']>
  /** `stillAsked` throws once the show is no longer to be made, and is asked just before the window is. */
  show(project: ProjectInfo, spec: Spec, stillAsked: () => void): Promise<void>
}

/** The view and the ref of a spec, which a toolkit may have made out of anything. */
function read(spec: Spec): { view: string; ref?: string } {
  const { view, ref } = (spec ?? {}) as { view?: unknown; ref?: unknown }
  const fits = (words: unknown): boolean => typeof words === 'string' && words.length <= MAX_REF
  if (!fits(view) || (ref !== undefined && !fits(ref))) throw new Error(`A view and a ref are words of ${MAX_REF} characters at most.`)
  return { view: view as string, ...(ref === undefined ? {} : { ref: ref as string }) }
}

export function sceneViews(deps: SceneViewsDeps): SceneViews {
  /** A copy of the controls of a spec, once each is held to the rules, or undefined where it names none. */
  const controlsOf = async (project: ProjectInfo, given: unknown, on: ReadonlySet<string> | undefined): Promise<Controls | undefined> => {
    if (given === undefined) return undefined
    if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new Error('controls are by item id.')
    const entries = Object.entries(given as Record<string, unknown>)
    if (entries.length === 0) return undefined
    const ids = (await deps.items.list(project, on)).map((item) => item.id)
    for (const [id, controls] of entries) {
      if (!ids.includes(id)) throw new Error(`The controls name ${JSON.stringify(id)}, which is no item. The items are ${ids.join(', ') || 'none'}.`)
      const problem = controlsProblem(controls, id)
      if (problem !== null) throw new Error(`The controls of ${id}: ${problem}.`)
    }
    return structuredClone(Object.fromEntries(entries)) as Record<string, Partial<SceneControls>>
  }

  /** What a spec says of the stage, the camera and the size, once each is held to the rules; a copy, since a toolkit may change its own. */
  const stagingOf = async (project: ProjectInfo, spec: Spec, on: ReadonlySet<string> | undefined) => {
    const { stage, camera, size } = spec
    if (stage !== undefined) {
      const items = await deps.items.list(project, on)
      const problem = stageProblem(stage, items)
      if (problem !== null) throw new Error(`The stage: ${problem}.`)
    }
    if (camera !== undefined) {
      const problem = cameraProblem(camera)
      if (problem !== null) throw new Error(`The camera: ${problem}.`)
    }
    if (size !== undefined) {
      const problem = sizeProblem(size)
      if (problem !== null) throw new Error(`The size: ${problem}.`)
    }
    return {
      ...(stage === undefined ? {} : { stage: structuredClone(stage) }),
      ...(camera === undefined ? {} : { camera: structuredClone(camera) }),
      ...(size === undefined ? {} : { box: { width: size.width, height: size.height } })
    }
  }

  return {
    async look(project, spec) {
      const asked = read(spec)
      if (spec.stage !== undefined) {
        if (asked.view !== 'assembly') throw new Error('A stage is of the Assembly: give the view assembly.')
        if (spec.controls !== undefined) throw new Error('Give a stage or controls, not both.')
      }
      const deadline = Date.now() + LOOK_TIMEOUT_MS
      let name = asked.view
      const taken = async () => {
        // A staged look goes by the items as the window draws them, which `molda.json`'s switches say: not the chat's start.
        const on = spec.stage === undefined ? deps.sessionToolkits?.(project.id) : undefined
        const controls = await controlsOf(project, spec.controls, on)
        const staging = await stagingOf(project, spec, on)
        return picture(deps, project, { ...asked, ...staging }, deadline, (resolved) => (name = resolved), controls)
      }
      const done = await within(taken(), LOOK_TIMEOUT_MS)
      if (!done) throw new Error(tooSlow(name))
      const reply = done.value
      const image = reply.content.find((one) => one.type === 'image')
      if (reply.isError || !image) throw new Error(reply.content.map((one) => (one.type === 'text' ? one.text : '')).join('\n'))
      // The picture is held to its size and kind by then (`pictureProblem`), so its size is the one asked.
      const data = new Uint8Array(Buffer.from(image.data, 'base64'))
      const header = new DataView(data.buffer)
      return { data, mimeType: 'image/png', width: header.getUint32(16), height: header.getUint32(20) }
    },

    async show(project, spec, stillAsked) {
      const asked = read(spec)
      const on = deps.sessionToolkits?.(project.id)
      const resolved = await resolveShow(deps, project, asked, on)
      if ('refusal' in resolved) throw new Error(resolved.refusal)
      const controls = await controlsOf(project, spec.controls, on)
      stillAsked()
      const { request } = resolved
      try {
        const outcome = (await deps.show({ projectId: project.id, ...request, ...(controls ? { controls } : {}) }))?.outcome
        if (outcome !== 'shown' && outcome !== 'offered') throw new Error('it answered nothing that can be read')
      } catch (e) {
        throw new Error(`The window did not show ${request.view}: ${said(e)}.`)
      }
    }
  }
}
