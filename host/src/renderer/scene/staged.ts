// The Assembly, staged as a toolkit says (`Stage`), drawn in an element of the toolkit's own view (`UiHost.scene.stage`):
// a scene of its own with a canvas, the items the stage names at the places it puts them, and the labels as chips over
// it. It is made of the items of the open project and of nothing of the person's own view of the Assembly: no switch,
// no explode, no selection, no mark and no scene control is read or written, and a click in it selects nothing. The
// camera is the person's to turn, pan and zoom, and the toolkit's to move.

import type { ProjectRef, Ref, Stage, StageCamera, Vec3 } from '@molda/sdk'
import type { ItemState } from '../../shared/items'
import type { NotDrawn } from '../../shared/look'
import { type Staged, stagedScene } from '../../shared/stage'
import { buildsStore } from '../state/builds'
import type { StagedReport } from '../state/testHooks'
import { goodBuild, layersNow, uiViews } from '../toolkits/views'
import { notDrawn, saidStale } from '../ui/sceneWords'
import type { LoadContent } from './content'
import { SceneFeed } from './feed'
import { uiLayers } from './layers'
import { FOV, Scene } from './Scene'

export interface StagedDeps {
  /** How content is read: for tests. */
  load?: LoadContent
}

/** What a view says it draws, for the specs. */
export type StagedRead = Omit<StagedReport, 'toolkit'>

/** A reason as a line says it, with no full stop. */
const clause = (words: string): string => words.replace(/\.$/, '')

interface Chip {
  ref: Ref
  text: string
  shown: boolean
  /** Where its ref's middle is, kept until the scene changes: finding it walks the ref's parts. */
  at: Vec3 | null
  el: HTMLElement
}

export class StagedScene {
  private readonly holder: HTMLElement
  private readonly labelsEl: HTMLElement
  private readonly lineEl: HTMLElement
  private readonly scene: Scene
  private readonly feed: SceneFeed
  private readonly watched: ResizeObserver | null
  private readonly offs: Array<() => void> = []
  private chips: Chip[] = []
  private staged: Staged
  private list: ItemState[] = []
  private disposed = false

  constructor(
    el: HTMLElement,
    project: ProjectRef,
    private stage: Stage,
    camera?: StageCamera,
    { load }: StagedDeps = {}
  ) {
    const doc = el.ownerDocument
    const view = doc.defaultView
    const made = (tag: string, className: string): HTMLElement => {
      const one = doc.createElement(tag)
      one.className = className
      return one
    }
    this.holder = made('div', 'molda-stage')
    // A canvas of its own for each scene: one whose WebGL has been given up cannot be drawn on again.
    const canvas = made('canvas', 'molda-stage-canvas') as HTMLCanvasElement
    canvas.setAttribute('aria-label', 'The items in 3D')
    this.labelsEl = made('div', 'molda-stage-labels')
    this.lineEl = made('p', 'molda-stage-line')
    this.lineEl.hidden = true
    const problemEl = made('p', 'molda-stage-problem')
    problemEl.setAttribute('role', 'alert')
    problemEl.hidden = true
    this.holder.append(canvas, this.labelsEl, this.lineEl, problemEl)
    el.append(this.holder)

    const { id, dir, name } = project
    this.scene = new Scene(canvas, { project: { id, dir, name }, load, builds: { of: goodBuild, subscribe: (fn) => buildsStore.subscribe(fn) } })
    const { scene } = this
    if (scene.problem !== null) {
      problemEl.textContent = scene.problem
      problemEl.hidden = false
      this.labelsEl.hidden = true
    }

    const sized = (): void => scene.resize(this.holder.clientWidth, this.holder.clientHeight, view?.devicePixelRatio ?? 1)
    const Observer = (view as (Window & typeof globalThis) | null)?.ResizeObserver
    this.watched = Observer ? new Observer(sized) : null
    this.watched?.observe(this.holder)
    sized()

    const layers = (): void => scene.setLayerKinds(layersNow())
    this.feed = new SceneFeed(id, window.molda.scene, (next) => scene.setItems(next))
    // Where the toolkit says; with none given, what is drawn is framed as the Assembly's is at first.
    if (camera) scene.setCamera({ ...camera, fov: FOV })
    this.staged = stagedScene(this.list, stage)
    this.offs.push(
      buildsStore.subscribe(({ items: builds }) => this.feed.builds(builds)),
      uiLayers.subscribe(layers),
      uiViews.subscribe(layers),
      scene.onChange(() => this.dress()),
      scene.onRendered(() => this.place())
    )
    layers()
    this.apply(true)
  }

  /** What the project's items now are, as the window has them: an item named that has left is not drawn. */
  items(items: ItemState[]): void {
    this.list = items
    this.apply(true)
  }

  /** The stage whole, in the place of the one before. The camera stays where it is. */
  set(stage: Stage): void {
    this.stage = stage
    this.apply(false)
  }

  camera(): StageCamera {
    const { position, target } = this.scene.camera()
    return { position, target }
  }

  setCamera(camera: StageCamera): void {
    if (!this.disposed) this.scene.setCamera({ ...camera, fov: FOV })
  }

  /** Told after the camera is set and after the person lets go of a turn, a pan or a zoom. Returns what stops it. */
  onCamera(fn: (camera: StageCamera) => void): () => void {
    return this.scene.onCamera(({ position, target }) => fn({ position, target }))
  }

  /** What it draws now, for the specs. */
  report(): StagedRead {
    const { staged, scene } = this
    return {
      drawn: scene.status().drawn,
      frames: scene.framesDrawn(),
      hidden: Object.fromEntries(Object.entries(staged.controls).map(([item, controls]) => [item, [...controls.hidden]])),
      highlighted: scene.highlighted(),
      labels: this.chips.map(({ ref, text, shown }) => ({ ref, text, shown })),
      notDrawn: this.notDrawn(),
      camera: this.camera(),
      problem: scene.problem
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const off of this.offs.splice(0)) off()
    this.watched?.disconnect()
    this.feed.dispose()
    this.scene.dispose()
    this.holder.remove()
  }

  /** What the stage comes to for the items there are now, put into the scene. */
  private apply(again: boolean): void {
    if (this.disposed) return
    const staged = (this.staged = stagedScene(this.list, this.stage))
    this.scene.setControls(staged.controls)
    this.scene.select(staged.emphasis)
    this.feed.set(staged.drawn, again)
    this.feed.builds(buildsStore.getState().items)
    this.chips = staged.labels.map(({ ref, text }) => {
      const chip = this.holder.ownerDocument.createElement('span')
      chip.className = 'molda-stage-label'
      chip.textContent = text
      chip.hidden = true
      return { ref, text, shown: false, at: null, el: chip }
    })
    this.labelsEl.replaceChildren(...this.chips.map(({ el }) => el))
    this.dress()
  }

  /** What is not drawn, from the stage and from the scene. */
  private notDrawn(): NotDrawn[] {
    return [...this.staged.notDrawn, ...this.scene.status().problems.map(({ id, problem }) => ({ id, problem }))]
  }

  /** The quiet line, and the labels over where their refs are. */
  private dress(): void {
    if (this.disposed) return
    const { problems, stale = [] } = this.scene.status()
    const said = [
      ...this.staged.notDrawn.map(({ id, problem }) => notDrawn({ id, problem: clause(problem) })),
      ...problems.map((one) => notDrawn({ ...one, problem: clause(one.problem) })),
      ...stale.map(saidStale)
    ]
    this.lineEl.textContent = said.join('; ')
    this.lineEl.hidden = said.length === 0
    for (const chip of this.chips) chip.at = this.scene.centreOf(chip.ref)
    this.place()
  }

  /** Each label over its ref's kept point, as the camera has it now; one whose ref draws nothing is not shown. */
  private place(): void {
    for (const chip of this.chips) {
      const at = this.disposed || !chip.at ? null : this.scene.project(chip.at)
      chip.shown = at !== null
      chip.el.hidden = at === null
      if (at) {
        chip.el.style.left = `${at.x}px`
        chip.el.style.top = `${at.y}px`
      }
    }
  }
}
