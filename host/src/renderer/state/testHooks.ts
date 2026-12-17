// Only under test (`?test=1`, which main sets under MOLDA_TEST=1): what the e2e specs read, and the ways to open a
// folder and to add a toolkit that need no dialog.

import type { StageCamera, Vec3 } from '@molda/sdk'
import { APP } from '../../shared/app'
import type { NotDrawn } from '../../shared/look'
import type { SceneStatus } from '../scene/content'
import { sceneControls } from '../scene/controls'
import type { Scene } from '../scene/Scene'
import { pacedFrames } from './pacedFrames'
import { projects } from './projects'
import { actions, store } from './store'
import { toolkitActions } from './toolkits'
import { underTest } from './underTest'

/** What a scene draws, as the specs read it. */
export type SceneReport = SceneStatus & {
  problem: string | null
  layers: Record<string, number>
  highlighted: string[]
  pins: number
  covered: string[]
  faded: Record<string, number>
  alternates: string[]
  /** Where each item drawn stands: the position of its frame. */
  frames: Record<string, Vec3>
  /** The Section's faces drawn: one for each part cut and each place it is drawn at, filled or an outline alone. */
  cutFaces: Array<{ ref: string | null; item: string; filled: boolean }>
  /** The middle of each of those faces as drawn, in the project, by its part's ref (its item's id for none). */
  cutAt: Record<string, Vec3>
  /** How many times the tools of the view worked out their bars, boxes and cuts in this scene. */
  worked: { bars: number; boxes: number; cuts: number }
}
/** A picture of a stage says so, and the texts of the labels it painted. */
export type PicturedScene = SceneReport & { view: string; staged?: true; labels?: string[] }

/** What a staged view of a toolkit's draws, as the specs read it. */
export interface StagedReport {
  toolkit: string
  /** The items drawn, and where each stands. */
  drawn: string[]
  frames: Record<string, Vec3>
  /** The refs hidden, by item drawn. */
  hidden: Record<string, string[]>
  highlighted: string[]
  /** Each label of the stage whose item is drawn, and whether the view has it over a point now. */
  labels: Array<{ ref: string; text: string; shown: boolean }>
  notDrawn: NotDrawn[]
  camera: StageCamera
  problem: string | null
}

/** The staged views a toolkit's UI has made and has not let go of. */
const stagedViews = new Set<{ toolkit: string; report(): Omit<StagedReport, 'toolkit'> }>()

/** A staged view that is alive from now on. Returns what says it is no more. */
export function registerStaged(view: { toolkit: string; report(): Omit<StagedReport, 'toolkit'> }): () => void {
  stagedViews.add(view)
  return () => void stagedViews.delete(view)
}

/** The scene on show, with its canvas. */
let onShow: { scene: Scene; canvas: HTMLCanvasElement } | null = null

export type ComparedScene = SceneReport & { side: 'from' | 'to'; painted: number }

/** The scenes of Compare's two sides, while they are on show. */
const sides = new Map<'from' | 'to', { scene: Scene; canvas: HTMLCanvasElement }>()

/** A scene that is on show from now on, or with `side` one side of Compare. Returns what says it is no more. */
export function registerScene(scene: Scene, canvas: HTMLCanvasElement, side?: 'from' | 'to'): () => void {
  if (side) {
    const mine = { scene, canvas }
    sides.set(side, mine)
    return () => {
      if (sides.get(side) === mine) sides.delete(side)
    }
  }
  const mine = (onShow = { scene, canvas })
  return () => {
    if (onShow === mine) onShow = null
  }
}

/** What the last picture of a 3D view drew, as it stood when it was read. */
let pictured: PicturedScene | null = null

/** A scene off the screen is about to be read as a picture; of a stage, with the texts of its labels. Kept only under test. */
export function notePicture(view: string, scene: Scene, labels?: string[]): void {
  if (underTest()) pictured = { view, ...whatItDraws(scene), ...(labels ? { staged: true as const, labels } : {}) }
}

function whatItDraws(scene: Scene): SceneReport {
  const status = scene.status()
  return {
    ...status,
    problem: scene.problem,
    layers: Object.fromEntries(status.drawn.map((id) => [id, scene.layerCount(id)])),
    highlighted: scene.highlighted(),
    pins: scene.pins().length,
    covered: scene.covered(),
    faded: scene.faded(),
    alternates: scene.alternates().map(({ item, name }) => `${item} ${name}`),
    frames: scene.framesDrawn(),
    cutFaces: scene.sectionFacesDrawn(),
    cutAt: scene.sectionFaceMiddles(),
    worked: scene.worked()
  }
}

/** How many pixels of a canvas something is drawn on, read as soon as it is drawn. */
function painted({ scene, canvas }: NonNullable<typeof onShow>): number {
  if (scene.problem !== null || !canvas.width || !canvas.height) return 0
  const copy = canvas.ownerDocument.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const on = copy.getContext('2d')!
  scene.render()
  on.drawImage(canvas, 0, 0)
  const { data } = on.getImageData(0, 0, copy.width, copy.height)
  let count = 0
  for (let i = 3; i < data.length; i += 4) if (data[i]) count++
  return count
}

/**
 * The scene drawn now, over its view's background as the window paints it (the ground's colour, and the squares of
 * Pattern), as a PNG's data address: what a spec compares, and keeps as a picture with no screenshot.
 */
function drawnPng({ scene, canvas }: NonNullable<typeof onShow>): string | null {
  const view = canvas.closest<HTMLElement>('.scene-view')
  if (scene.problem !== null || !view || !canvas.width || !canvas.height) return null
  const copy = canvas.ownerDocument.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const on = copy.getContext('2d')!
  const style = getComputedStyle(view)
  on.fillStyle = style.backgroundColor
  on.fillRect(0, 0, copy.width, copy.height)
  if (view.dataset.ground === 'pattern') {
    const k = canvas.width / (canvas.clientWidth || canvas.width)
    on.fillStyle = getComputedStyle(view.ownerDocument.documentElement).getPropertyValue('--line').trim()
    for (let x = 31; x < copy.width / k; x += 32) on.fillRect(x * k, 0, k, copy.height)
    for (let y = 31; y < copy.height / k; y += 32) on.fillRect(0, y * k, copy.width, k)
  }
  scene.render()
  on.drawImage(canvas, 0, 0)
  return copy.toDataURL('image/png')
}

if (underTest()) {
  if (window.requestAnimationFrame) {
    const paced = pacedFrames({ request: window.requestAnimationFrame.bind(window), cancel: window.cancelAnimationFrame.bind(window) })
    window.requestAnimationFrame = paced.request
    window.cancelAnimationFrame = paced.cancel
  }
  window[APP.testHook] = {
    probes: {},
    state: () => store.getState(),
    open: (dir) => projects.open(dir),
    addToolkit: (source) => {
      actions.showRoom('toolkits')
      return toolkitActions.addFrom(source)
    },
    scene: () => (onShow ? whatItDraws(onShow.scene) : null),
    pictured: () => pictured,
    staged: () => [...stagedViews].map((view) => ({ toolkit: view.toolkit, ...view.report() })),
    compared: () => [...sides].map(([side, one]) => ({ side, ...whatItDraws(one.scene), painted: painted(one) })),
    painted: () => (onShow ? painted(onShow) : 0),
    drawn: () => (onShow ? drawnPng(onShow) : null),
    floor: () => onShow?.scene.floor() ?? null,
    ownLines: () => onShow?.scene.ownLinesDrawn() ?? null,
    point: (ref) => onShow?.scene.screenPoint(ref) ?? null,
    pick: (x, y) => onShow?.scene.click(x, y) ?? null,
    camera: () => onShow?.scene.camera() ?? null,
    look: (camera) => onShow?.scene.setCamera(camera),
    project: (point) => onShow?.scene.project(point) ?? null,
    clip: (item, clip) => {
      const project = store.getState().project
      if (project) sceneControls.set(project.id, item, { clip })
    },
    offsets: (item, offsets) => {
      const project = store.getState().project
      if (project) sceneControls.set(project.id, item, { offsets })
    },
    controlsOf: (item) => {
      const project = store.getState().project
      return project ? sceneControls.get(project.id, item) : null
    }
  }
}
