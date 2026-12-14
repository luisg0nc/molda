// `UiHost.scene.stage`: the host's Assembly, staged as the toolkit says, in an element of its own view.

import type { Stage, StageCamera } from '@molda/sdk'
import type { UiHost } from '@molda/sdk/ui'
import { jsonBody } from '../../../shared/uiBody'
import { cameraProblem, MOST_STAGED_VIEWS, stageProblem } from '../../../shared/stage'
import { StagedScene } from '../../scene/staged'
import { itemsStore } from '../../state/items'
import { store } from '../../state/store'
import { registerStaged } from '../../state/testHooks'
import type { UiPartContext } from './part'

/** What the toolkit gave, as JSON carries it, which is its own copy; or why it is not that. */
function copied<T>(value: unknown, what: string): T {
  const read = jsonBody(value)
  if (!read.ok) throw new Error(`scene.stage: ${read.problem.replace('the body', what)}`)
  return read.body as T
}

export function stagePart(part: UiPartContext): NonNullable<UiHost['scene']['stage']> {
  /** The toolkit's views that are alive: each lets itself go. */
  const live = new Set<() => void>()
  const projectItems = () => itemsStore.getState().list ?? []

  return (el, given, options) => {
    part.check()
    const project = store.getState().project
    if (!project) throw new Error('No project is open.')
    const first = copied<Stage>(given, 'the stage')
    const problem = stageProblem(first, projectItems())
    if (problem !== null) throw new Error(`scene.stage: ${problem}`)
    const asked = options?.camera
    const camera = asked === undefined ? undefined : copied<StageCamera>(asked, 'the camera')
    const wrong = camera === undefined ? null : cameraProblem(camera)
    if (wrong !== null) throw new Error(`scene.stage: ${wrong}`)
    if (live.size >= MOST_STAGED_VIEWS) throw new Error(`scene.stage: a toolkit has at most ${MOST_STAGED_VIEWS} staged views at once`)

    const scene = new StagedScene(el, project, first, camera)
    let seen = itemsStore.getState().list
    scene.items(seen ?? [])
    let disposed = false
    const offs: Array<() => void> = []
    /** Lets go of everything, once, whoever asks. */
    const finish = (): void => {
      if (disposed) return
      disposed = true
      live.delete(finish)
      for (const off of offs.splice(0)) off()
      scene.dispose()
    }
    live.add(finish)
    // The release of the toolkit lets it go, as it does what the toolkit listens to.
    const released = part.listen(finish)
    offs.push(
      released,
      registerStaged({ toolkit: part.toolkit.id, report: () => scene.report() }),
      // Each setState of the store calls this, the form's too: the view is told of a list that is another one alone.
      itemsStore.subscribe(({ list }) => {
        if (list === seen) return
        seen = list
        scene.items(list ?? [])
      }),
      // A view of a project that is no longer open has nothing to draw.
      store.subscribe((state) => {
        if (state.project?.id !== project.id) finish()
      })
    )

    /** A call of the view: not after it has been let go, and not after the host has released the toolkit. */
    const alive = (): void => {
      part.check()
      if (disposed) throw new Error('scene.stage: this view has been disposed')
    }
    return {
      set: (next) => {
        alive()
        const now = copied<Stage>(next, 'the stage')
        const why = stageProblem(now, projectItems())
        if (why !== null) throw new Error(`scene.stage: ${why}`)
        scene.set(now)
      },
      camera: {
        get: () => {
          alive()
          return scene.camera()
        },
        set: (next) => {
          alive()
          const now = copied<StageCamera>(next, 'the camera')
          const why = cameraProblem(now)
          if (why !== null) throw new Error(`scene.stage: ${why}`)
          scene.setCamera(now)
        },
        on: (fn) => {
          alive()
          const off = scene.onCamera((camera) => {
            try {
              fn(camera)
            } catch (e) {
              console.error(e)
            }
          })
          offs.push(off)
          return off
        }
      },
      dispose: finish
    }
  }
}
