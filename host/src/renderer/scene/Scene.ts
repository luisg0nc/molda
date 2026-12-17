// The shared scene: the items of a project, each at its place, with the camera, the controls, picking, the highlight
// of what is selected and the toolkits' layers. The Assembly, an item's own 3D view and a picture are each a Scene.
// Z is up and a unit is a millimetre. With no WebGL it draws nothing and says so; all else of it works.

import { type Frame, frameMatrix, type Mark, ORIGIN, type ProjectRef, type Ref, type SceneControls, type Vec3 } from '@molda/sdk'
import {
  Box3, Group, type Intersection, type Line, type Material, MathUtils, Matrix4, type Mesh, OrthographicCamera, PerspectiveCamera, Plane, Raycaster,
  type Object3D, Scene as World, Sphere, Vector2, Vector3, WebGLRenderer
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { AlternateName } from '../../shared/alternates'
import { APP_TITLE } from '../../shared/app'
import { clipOf, hiddenWhole } from '../../shared/controls'
import type { DrawStyle } from '../../shared/display'
import { legendsShown, type SceneLegends } from '../../shared/legend'
import { parseRef } from '../../shared/ref'
import { type CameraState, CameraMove, swings } from './cameraMoves'
import { type Drawn, loadGlb, type LoadContent, type SceneItem, SceneItems, type SceneStatus } from './content'
import { applyControls, isCutAway, isDrawn, offsetInProject } from './controls'
import { Edges, FAINT_OPACITY, ownLines } from './edges'
import { FIRST_LOOK } from './facing'
import { type Drawable, Fader, type Look } from './fade'
import { type Floor, FloorGrid, floorOf } from './floor'
import { Glow, Pacer } from './glow'
import { isLightSurface, themeInks } from './ink'
import { Highlight } from './highlight'
import { type LayerBuilds, type LayerKind, SceneLayers } from './layers'
import { aimKeyLight, makeLights } from './lights'
import { MarkPins } from './marks'
import { partsIn, type ScenePart } from './parts'
import { patchAt } from './facePatch'
import { type FaceHit, litFace, surfaceThrough, UNCUT, unitOf } from './measure'
import { contentMeshes, NODE, nodeRefOfHit, OVERLAY, partsOfRef, rangeOfHit, refOfHit, type Part } from './picking'
import {
  type Axis, AXIS_INDEX, boxTogether, colourOf, cutPartsOf, cutPlane, isWhole, movedPlane, type SectionBar, type SectionCut, SectionFaces, type ToCut
} from './section'
import { type Eye, turnAbout } from './turn'

export type { SectionBar, SectionCut } from './section'

export type { CameraState } from './cameraMoves'
export type { SceneItem } from './content'

export const FOV = 30
/** Where the camera first looks from: a direction from the middle of what is drawn. */
const FIRST_FROM = new Vector3(...FIRST_LOOK).normalize()
/** Where each standard view looks from, as a direction from the middle of what is drawn. Z is up: the front is -Y. */
const SIDES = {
  top: [0, 0, 1],
  front: [0, -1, 0],
  right: [1, 0, 0],
  iso: [1, -1, 1],
  back: [0, 1, 0],
  left: [-1, 0, 0],
  bottom: [0, 0, -1]
} as const
export type StandardView = keyof typeof SIDES
export type Projection = 'perspective' | 'ortho'
/** The size of a scene nothing has told one, as a picture's before it asks for another. */
const FIRST_SIZE = { width: 1280, height: 800 }
/** A press that moves less than this many pixels is a click; more of it turned or panned the view. */
const CLICK_SLOP = 4
/** For where the window's stylesheet is not. */
const ACCENT = '#F5C400'

export interface Pick {
  /** Null where nothing is, or where the item's ref map says nothing. */
  ref: Ref | null
  item: string | null
  /** In the project's frame. */
  point: Vec3 | null
  /** The build of the item's content that was picked in, of one that is drawn from a build. */
  build?: number
}

export interface SceneOptions {
  /** What the layers are told they are drawn in. */
  project: ProjectRef
  /** How content is read, for tests. */
  load?: LoadContent
  /** The builds the layers are told to draw; none unless said. */
  builds?: LayerBuilds
}

const GROUND = '#DCE0E2'
/** For where the window's stylesheet is not: the light theme's ink, and its muted grey. */
const INK = '#1E2427'
const MUTED = '#515B61'
/** How opaque a ghost is drawn. */
export const GHOST_OPACITY = 0.1

/** How a scene draws what is in it, as the Display card chose (`shared/display.ts`); one nobody tells draws as 1.4.1. */
export interface SceneDisplay {
  style: DrawStyle
  /** The floor grid under what is drawn. */
  floor: boolean
}
const AS_BEFORE: SceneDisplay = { style: 'shaded', floor: false }
/** How opaque a style draws everything, of its own opacity. */
export const SEE_THROUGH = 0.3

/** A box of the project, in millimetres. */
export interface FloorBox {
  min: Vec3
  max: Vec3
}

/** How every mesh of the content is drawn in a style, before a part's own opacity. */
function styleLook(style: DrawStyle): Look {
  if (style === 'edges') return { opacity: 1, behind: true }
  if (style === 'see-through') return { opacity: SEE_THROUGH, behind: true }
  if (style === 'wireframe') return { opacity: 1, wireframe: true }
  return { opacity: 1 }
}

/** Whether a style draws the lines of what is drawn. */
const lined = (style: DrawStyle): boolean => style === 'edges' || style === 'see-through'

const sameFloor = (a: Floor | null, b: Floor | null): boolean =>
  a === b || (a !== null && b !== null && a.z === b.z && a.step === b.step && a.half === b.half && a.centre[0] === b.centre[0] && a.centre[1] === b.centre[1])

const sameBox = (a: FloorBox | null, b: FloorBox | null): boolean =>
  a === b || (a !== null && b !== null && a.min.every((n, i) => n === b.min[i]) && a.max.every((n, i) => n === b.max[i]))

const volume = (box: Box3): number => (box.isEmpty() ? -1 : (box.max.x - box.min.x) * (box.max.y - box.min.y) * (box.max.z - box.min.z))

/** A value of the window's stylesheet as it is now. */
export const tokenNow = (name: string, without: string): string =>
  typeof document === 'undefined' ? without : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || without

export class Scene {
  /** Why nothing is drawn, in words for the person; null when it draws. */
  readonly problem: string | null = null

  private readonly world = new World()
  private readonly held = new Group()
  private readonly perspective = new PerspectiveCamera(FOV, FIRST_SIZE.width / FIRST_SIZE.height, 1, 10_000)
  private readonly flat = new OrthographicCamera()
  /** The camera it is drawn with: one of the two. */
  private eye: PerspectiveCamera | OrthographicCamera = this.perspective
  private readonly target = new Vector3()
  private readonly projectionListeners = new Set<(projection: Projection) => void>()
  /** The selection the last Fit framed, so that the next one frames all; null once anything else moved the camera. */
  private fitted: string | null = null
  private readonly lights = makeLights()
  private readonly items: SceneItems
  private readonly layers: SceneLayers
  private readonly highlight = new Highlight()
  private readonly fader = new Fader()
  /** How it draws: as 1.4.1 until it is told otherwise. */
  private display: SceneDisplay = AS_BEFORE
  private readonly edges: Edges
  /** What is drawn has too many triangles for lines. */
  private tooMany = false
  private readonly grid = new FloorGrid()
  /** The items the floor stands under, at the frames given: none until it is told. */
  private floorItems: ReadonlyArray<{ id: string; frame: Frame }> = []
  /** A box the floor stands under too: the other side's of Compare. */
  private floorWith: FloorBox | null = null
  /** Of each item read here, the box of its content as it was built, in its own frame: kept once it is no longer fed. */
  private readonly builtBoxes = new Map<string, Box3>()
  private readonly boxed = new WeakSet<object>()
  private floorNow: Floor | null = null
  private ownFloorBox: FloorBox | null = null
  /** How far from the origin the floor reaches, for how far the camera sees. */
  private floorReach = 0
  private readonly floorListeners = new Set<(floor: Floor | null) => void>()
  /** By item id: the refs that are hidden, and drawn as ghosts of themselves. */
  private ghosts: Readonly<Record<string, readonly Ref[]>> = {}
  /** The meshes drawn as ghosts at the last drawing (`paint`), which whatever asks between drawings goes by. */
  private ghostsNow: ReadonlySet<Mesh> = new Set()
  /** What is lit faintly as pointed at, here or in the list of parts. */
  private readonly glow = new Glow()
  private glowRef: Ref | null = null
  /** What the pointer over the view points at, as last told. */
  private pointedRef: Ref | null = null
  /** Off until whoever shows the scene to the person turns it on (`SceneView`): a picture or a staged view lights nothing. */
  private pointing = false
  private pacer: Pacer | null = null
  private readonly pointListeners = new Set<(ref: Ref | null) => void>()
  /** The opacity of each part that is drawn to be seen through, by its ref. */
  private opacity: Readonly<Record<Ref, number>> = {}
  private readonly marks = new MarkPins()
  private readonly move = new CameraMove()
  private renderer: WebGLRenderer | null = null
  private controls: OrbitControls | null = null
  private size = { ...FIRST_SIZE }
  private selected: Ref[] = []
  /** What each item's content is cut, moved or hidden by here, by item id. */
  private dressed: Readonly<Record<string, SceneControls>> = {}
  /** The clip of each item that has one, in the project's frame, as its content is cut now. */
  private readonly clips = new Map<string, Plane>()
  /** The person's Section; null for none, and then nothing of it is made or walked. */
  private cut: SectionCut | null = null
  /** How far the Assembly's Explode draws each item from its place, by item id. */
  private itemMoves: Readonly<Record<string, Vec3>> = {}
  /** The plane each mesh the Section cuts is cut by, moved as the mesh is drawn. */
  private readonly sectionPlanes = new Map<Mesh, Plane>()
  /** How many times the view's tools had their work done here, for tests: bars, part boxes and cuts set. */
  private readonly work = { bars: 0, boxes: 0, cuts: 0 }
  /** Those planes by the step they are moved by, kept so that a drag changes their numbers and makes no material anew. */
  private readonly planesByStep = new Map<string, Plane>()
  private sectionFaces: SectionFaces | null = null
  /** The faces Measure lights, each laid over its mesh. */
  private litFaces: Mesh[] = []
  /** The height of what stands over the foot of the view: what is drawn moves up by half of it. */
  private foot = 0
  /** The camera has been put somewhere: what is read from now on does not move it. */
  private placed = false
  /**
   * A frame asked for while content was still being read, or before there was any item: the way the camera looked then,
   * and whether it had been put somewhere. Undefined for none.
   */
  private toFrame: { ref: Ref | null; from: Vector3; placed: boolean; told: Array<(drawn: boolean) => void> } | undefined
  /** How far from the origin what is drawn reaches, for how far the camera sees. */
  private reach = 0
  private tick = 0
  /**
   * The press there is on the view. `captured`: a layer took hold of it, so the camera stays until it is over.
   * `onTarget`: it began on a layer's target, so it is no click.
   */
  private pressed: { x: number; y: number; button: number; pointer: number; captured: boolean; onTarget: boolean } | null = null
  /** The person's turn under way: the camera as it began, and the point it turns about, in the project's frame. */
  private turning: { eye: Eye; pivot: Vec3 } | null = null
  /** The item a press that the layers heard began on. */
  private pressedItem: string | null = null
  /** The item the pointer was last told to as being over. */
  private overItem: string | null = null
  /** Where in the view the pointer was last told of. */
  private lastAt = { x: 0, y: 0 }
  /** The press being told of was captured by a layer: its up is that layer's alone, and nobody's once cancelled. */
  private gripped = false
  /** The last press told of began on a layer's target. */
  private beganOnTarget = false
  private isBusy = false
  private disposed = false
  private readonly busyListeners = new Set<(busy: boolean) => void>()
  private readonly renderedListeners = new Set<() => void>()
  private readonly cameraListeners = new Set<(camera: CameraState) => void>()
  private readonly changeListeners = new Set<() => void>()
  private readonly clickListeners = new Set<(pick: Pick, at: { x: number; y: number }) => void>()
  private readonly offDom: Array<() => void> = []

  /** `canvas` null is a scene off the screen, for pictures: it is drawn when `render` is called, and nothing moves it. */
  constructor(
    private readonly canvas: HTMLCanvasElement | null,
    { project, load = loadGlb, builds }: SceneOptions
  ) {
    this.flat.up.set(0, 0, 1)
    this.eye.up.set(0, 0, 1)
    this.eye.position.copy(FIRST_FROM).multiplyScalar(200)
    this.eye.lookAt(this.target)
    const { sky, key } = this.lights
    this.world.add(sky, key, key.target, this.held, this.grid.object)
    this.edges = new Edges(() => this.invalidate())
    this.layers = new SceneLayers(project, () => this.invalidate(), builds)
    this.items = new SceneItems(this.held, load, {
      // A ghost has no layers.
      shown: ({ item, group, alternate, ghost }) => void (ghost || this.layers.show({ id: item.id, toolkit: item.toolkit, kind: item.kind, ...(alternate ? { alternate: alternate.name } : {}) }, group)),
      hidden: (id) => this.layers.hide(id),
      replacing: () => {
        this.glow.clear()
        this.highlight.clear()
        this.fader.drop()
      },
      changed: () => this.changed()
    })
    try {
      if (typeof document === 'undefined') throw new Error('no document')
      // A picture is read from the canvas after it is drawn, so one off the screen keeps what it drew.
      this.renderer = new WebGLRenderer({ canvas: canvas ?? document.createElement('canvas'), antialias: true, alpha: true, preserveDrawingBuffer: canvas === null })
      // For the clip of an item, which is on its content's materials alone.
      this.renderer.localClippingEnabled = true
    } catch (e) {
      if (typeof document !== 'undefined') console.error(e)
      this.problem = `This computer gives ${APP_TITLE} no WebGL, so the 3D view cannot be drawn.`
    }
    if (canvas && this.renderer) this.listen(canvas)
  }

  /** The controls of a scene on the screen, and what is heard of the pointer. */
  private listen(canvas: HTMLCanvasElement): void {
    const controls = (this.controls = new OrbitControls(this.eye, canvas))
    // The wheel zooms towards what is under the pointer, in both projections, and the target stays in the middle of the
    // view (the controls pan in the plane of the screen).
    controls.zoomToCursor = true
    controls.addEventListener('change', () => {
      this.target.copy(controls.target)
      this.lens()
      this.invalidate()
    })
    // The person lets go of a turn, a pan or a zoom: the camera is where they left it. A turn of ours tells of itself as
    // it ends, which is after the controls hear the same release.
    controls.addEventListener('end', () => {
      if (!this.turning) this.cameraSet()
    })
    // The person takes the camera: it is theirs from where it is.
    controls.addEventListener('start', () => {
      this.move.drop()
      this.placed = true
      this.fitted = null
    })
    const on = <K extends 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerleave' | 'keydown' | 'blur'>(
      from: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      capture = false
    ): void => {
      from.addEventListener(type, fn as EventListener, capture)
      this.offDom.push(() => from.removeEventListener(type, fn as EventListener, capture))
    }
    const theme = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
    if (theme) {
      const inked = (): void => this.themeChanged()
      theme.addEventListener('change', inked)
      this.offDom.push(() => theme.removeEventListener('change', inked))
    }
    const at = (e: PointerEvent): [number, number] => {
      const box = canvas.getBoundingClientRect()
      return [e.clientX - box.left, e.clientY - box.top]
    }
    /** The camera is the person's again, once a press that was captured is over. */
    const letGo = (): void => {
      controls.enabled = true
    }
    /** The pointer is lost: no release of this press is to come. */
    const lost = (): void => {
      const from = this.pressed
      if (!from) return
      this.cancelPointer()
      this.pressed = null
      this.pressedItem = null
      this.busy(false)
      if (!from.captured) return
      letGo()
      // The camera's controls, which heard the press, are told it is over: they would turn with the next move.
      canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: from.pointer }))
    }
    /** Of another pointer than the one a layer holds, nothing is heard. */
    const another = (e: PointerEvent): boolean => this.pressed?.captured === true && e.pointerId !== this.pressed.pointer
    /** The pointer of our turn under way, and where in the page it began. */
    let turn: { pointer: number; x: number; y: number } | null = null
    /** The turn under way ends where it is. */
    const endTurn = (): void => {
      turn = null
      this.endTurn()
    }
    // Before the camera's controls hear the press: a mouse's or a pen's turn is ours, one finger's still theirs.
    on(canvas, 'pointerdown', (e) => void (controls.enableRotate = e.pointerType === 'touch'), true)
    on(canvas, 'pointerdown', (e) => {
      if (another(e)) return
      // One whose release was lost.
      endTurn()
      this.pressed = { x: e.clientX, y: e.clientY, button: e.button, pointer: e.pointerId, captured: false, onTarget: false }
      this.busy(true)
      this.pointer('down', ...at(e), e.button === 0)
      this.pressed.onTarget = this.pressedTarget
      if (!this.holding) {
        // The first button alone turns; with Ctrl, Cmd or Shift the controls pan.
        const turns = e.pointerType !== 'touch' && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey
        if (turns && this.beginTurn(...at(e))) turn = { pointer: e.pointerId, x: e.clientX, y: e.clientY }
        return
      }
      this.pressed.captured = true
      // After the camera's controls heard the press, which come before this: they turn nothing while they are off.
      controls.enabled = false
    })
    on(canvas, 'pointermove', (e) => {
      if (another(e)) return
      // A button held that is held no more: its release went somewhere that told nobody.
      if (this.pressed?.captured && e.buttons === 0) lost()
      this.pointer('move', ...at(e))
    })
    // Heard on the window, so that a turn goes on off the view.
    on(window, 'pointermove', (e) => {
      if (!turn || e.pointerId !== turn.pointer) return
      // Its release went somewhere that told nobody.
      if (e.buttons === 0) return endTurn()
      this.turnTo(e.clientX - turn.x, e.clientY - turn.y)
    })
    on(canvas, 'pointerleave', (e) => this.pointerLeft(...at(e)))
    // What the pointer is over is lit, at the pace a large scene can take, and with no button down.
    const pacer = (this.pacer = new Pacer((x, y) => this.pointAt(x, y)))
    on(canvas, 'pointermove', (e) => {
      if (e.buttons === 0) pacer.ask(...at(e))
    })
    const away = (): void => {
      pacer.stop()
      this.pointOff()
    }
    on(canvas, 'pointerleave', away)
    on(canvas, 'pointerdown', away)
    // Heard on the window: a press may be let go anywhere.
    on(window, 'pointerup', (e) => {
      if (turn?.pointer === e.pointerId) endTurn()
      const from = this.pressed
      if (!from || another(e)) return
      this.pressed = null
      this.busy(false)
      this.pointer('up', ...at(e))
      // A captured press was the layer's, cancelled or not: it is no click.
      if (from.captured) return letGo()
      // A handle is its layer's and not content: a press that began on one selects nothing and places no pin.
      if (from.onTarget || from.button !== 0 || e.target !== canvas || Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP) return
      this.click(...at(e))
    })
    on(window, 'pointercancel', (e) => {
      if (turn?.pointer === e.pointerId) endTurn()
      if (!another(e)) lost()
    })
    // Lost by the system, the focus gone to another window with it.
    on(window, 'blur', () => {
      endTurn()
      if (this.pressed?.captured) lost()
    })
    // Before anything else hears it: it is the drag that Escape ends, and nothing more. The camera stays until the
    // button is let go.
    on(
      window,
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !this.cancelPointer()) return
        e.preventDefault()
        e.stopImmediatePropagation()
      },
      true
    )
  }

  setItems(items: SceneItem[]): void {
    if (!this.disposed) this.items.set(items)
  }

  /** Draws these refs in the accent colour, and no others. Those of nothing drawn here are kept for when it is. */
  select(refs: Ref[]): void {
    this.selected = [...refs]
    this.paint()
    this.invalidate()
  }

  /** Draws these parts to be seen through, by ref, each from 0 to 1 of its own opacity, and every other as it is. */
  setOpacity(byRef: Readonly<Record<Ref, number>>): void {
    if (this.disposed) return
    this.opacity = { ...byRef }
    this.paint()
    this.invalidate()
  }

  /**
   * How it draws from now on: the style of what is drawn, and whether the floor grid is under it. A scene nobody tells
   * draws shaded with no floor, as pictures and staged views do.
   */
  setDisplay(display: SceneDisplay): void {
    if (this.disposed || (display.style === this.display.style && display.floor === this.display.floor)) return
    this.display = { ...display }
    this.paint()
    this.placeFloor()
    this.invalidate()
  }

  /** The theme changed: all is drawn again in its colours, the ghosts' grey, the lines and the floor. */
  themeChanged(): void {
    if (this.disposed) return
    this.paint()
    this.placeFloor()
    this.invalidate()
  }

  /** What the Display card says of what could not be drawn as chosen; null where all is. */
  displayNote(): string | null {
    if (!this.tooMany || !lined(this.display.style)) return null
    return this.display.style === 'edges' ? 'Too detailed for edges, so it is drawn shaded.' : 'Too detailed for lines, so it is drawn without them.'
  }

  /**
   * Draws these refs, which are hidden, as ghosts of themselves, by item id: faint, in grey, and never picked, framed or
   * highlighted. Every other that is hidden stays away.
   */
  setGhosts(hidden: Readonly<Record<string, readonly Ref[]>>): void {
    if (this.disposed) return
    this.ghosts = Object.fromEntries(Object.entries(hidden).filter(([, refs]) => refs.length > 0).map(([id, refs]) => [id, [...refs]]))
    this.paint()
    this.measure()
    this.invalidate()
  }

  /** The meshes drawn as ghosts: of a ghost item all, and those of the refs drawn as ghosts. */
  private ghostMeshes(): Set<Mesh> {
    const found = new Set<Mesh>()
    for (const { item, root, refs, ghost, alternate } of this.items.all()) {
      if (!root) continue
      if (ghost) for (const mesh of contentMeshes(root)) found.add(mesh)
      else if (refs && !alternate && Object.hasOwn(this.ghosts, item.id)) {
        for (const ref of this.ghosts[item.id]!) {
          const rest = parseRef(ref)?.rest
          for (const { mesh } of partsOfRef(root, refs, rest ?? null)) found.add(mesh)
        }
      }
    }
    return found
  }

  /**
   * A content's own lines that are a ghost's: all of a ghost item's, and of a ghost part those under its node, a sibling
   * primitive of its mesh and a node of lines alone within it alike. Ours (`OVERLAY`) are not a content's own.
   */
  private ghostLines(): Set<Line> {
    const found = new Set<Line>()
    for (const { item, root, refs, ghost, alternate } of this.items.all()) {
      if (!root || (!ghost && (!refs || alternate || !Object.hasOwn(this.ghosts, item.id)))) continue
      const ghostRefs = ghost ? null : new Set(this.ghosts[item.id])
      root.traverse((object) => {
        if (!(object as Line).isLine || object.userData[OVERLAY]) return
        if (!ghostRefs) return void found.add(object as Line)
        for (let at: Object3D | null = object; at && at !== root.parent; at = at.parent) {
          const name = at.userData[NODE] as string | undefined
          if (name !== undefined && Object.hasOwn(refs!.nodes, name) && ghostRefs.has(`${item.id}/${refs!.nodes[name]}`)) return void found.add(object as Line)
        }
      })
    }
    return found
  }

  /** Each mesh of the content as the style draws it, times the opacity of the part it is of; a ghost as a ghost. */
  private fade(ghosts: ReadonlySet<Mesh>, ghostLines: ReadonlySet<Line>): void {
    const base = { ...styleLook(this.display.style), ...(this.display.style === 'wireframe' ? { ink: tokenNow('--ink', INK) } : {}) }
    const wanted = new Map<Drawable, Look>()
    for (const { root } of this.items.all()) if (root) for (const mesh of contentMeshes(root)) wanted.set(mesh, base)
    for (const [ref, opacity] of Object.entries(this.opacity)) {
      if (opacity < 1) for (const { mesh } of this.partsOf(ref)?.parts ?? []) wanted.set(mesh, { ...base, opacity: base.opacity * opacity })
    }
    // What the Section cuts is cut by a plane of each mesh's own, which a material that meshes share cannot carry.
    for (const mesh of this.sectionCuts()) wanted.set(mesh, { ...wanted.get(mesh)!, own: true })
    const grey = tokenNow('--muted', MUTED)
    for (const mesh of ghosts) wanted.set(mesh, { opacity: GHOST_OPACITY, grey, behind: true })
    // A ghost's own lines, as faint as ours of a ghost, in its grey.
    for (const line of ghostLines) wanted.set(line, { opacity: FAINT_OPACITY, grey })
    // And a content's own lines the Section cuts, each by its part's plane.
    for (const { line } of this.sectionLines()) wanted.set(line, { ...(wanted.get(line) ?? { opacity: 1 }), own: true })
    this.fader.apply(wanted)
  }

  /**
   * The lines of what is drawn, where the style has them, and faint ones of the ghosts in every style: not over a
   * content's own. In Edges each part's are dark on a light part and light on a dark one; See-through's and the ghosts'
   * have the ground behind them, so they are the theme's. Asked before the highlight goes on, so it changes nothing.
   */
  private lines(ghosts: ReadonlySet<Mesh>): void {
    const all = lined(this.display.style)
    const meshes = this.items.all().flatMap(({ root }) => (root && !ownLines(root) ? contentMeshes(root).filter((mesh) => all || ghosts.has(mesh)) : []))
    if (meshes.length === 0) {
      this.edges.drop()
      this.tooMany = false
      return
    }
    const theme = tokenNow('--ink', INK)
    const inks = themeInks()
    const bySurface = this.display.style === 'edges'
    const inkOf = (mesh: Mesh): string => (bySurface && !ghosts.has(mesh) ? (isLightSurface(mesh.material) ? inks.onLight : inks.onDark) : theme)
    this.tooMany = this.edges.want(meshes, inkOf, ghosts).tooMany
  }

  /**
   * The items the floor stands under, at these frames, as they were built: uncut, not moved apart and all shown. An item
   * read here before and no longer fed keeps its box. `with` is a box it stands under too.
   */
  setFloorItems(items: ReadonlyArray<{ id: string; frame: Frame }>, also: FloorBox | null = null): void {
    if (this.disposed) return
    this.floorItems = items.map(({ id, frame }) => ({ id, frame }))
    this.floorWith = also
    this.placeFloor()
    this.invalidate()
  }

  /** The floor drawn, or null where there is none. */
  floor(): Floor | null {
    return this.floorNow
  }

  /** The box of the items the floor stands under, without the one it was given with them: what Compare's other side is told. */
  floorBox(): FloorBox | null {
    return this.ownFloorBox
  }

  /** Told when the floor or its own box becomes another. */
  onFloor(fn: (floor: Floor | null) => void): () => void {
    this.floorListeners.add(fn)
    return () => void this.floorListeners.delete(fn)
  }

  /** Keeps the box of each content read since, as it was built: before anything cuts, moves or hides it. */
  private keepBoxes(): void {
    for (const { item, group, root } of this.items.all()) {
      if (!root || this.boxed.has(root)) continue
      this.boxed.add(root)
      group.updateWorldMatrix(true, false)
      root.updateWorldMatrix(false, true)
      const toItem = group.matrixWorld.clone().invert()
      const box = new Box3()
      for (const mesh of contentMeshes(root)) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(new Matrix4().multiplyMatrices(toItem, mesh.matrixWorld)))
      }
      if (!box.isEmpty()) this.builtBoxes.set(item.id, box)
    }
  }

  private placeFloor(): void {
    const own = new Box3()
    for (const { id, frame } of this.floorItems) {
      const built = this.builtBoxes.get(id)
      if (built) own.union(built.clone().applyMatrix4(new Matrix4().fromArray(frameMatrix(frame))))
    }
    const ownBox: FloorBox | null = own.isEmpty() ? null : { min: own.min.toArray(), max: own.max.toArray() }
    const whole = own.clone()
    if (this.floorWith) whole.union(new Box3(new Vector3(...this.floorWith.min), new Vector3(...this.floorWith.max)))
    const next = this.display.floor && !whole.isEmpty() ? floorOf({ min: whole.min.toArray(), max: whole.max.toArray() }) : null
    this.grid.set(next, tokenNow('--ink', INK))
    const reach = next ? Math.hypot(Math.abs(next.centre[0]) + next.half, Math.abs(next.centre[1]) + next.half, next.z) : 0
    if (reach !== this.floorReach) {
      this.floorReach = reach
      // The far plane takes the grid in now, not at the camera's next move.
      this.lens()
    }
    if (sameFloor(next, this.floorNow) && sameBox(ownBox, this.ownFloorBox)) return
    this.floorNow = next
    this.ownFloorBox = ownBox
    for (const listener of [...this.floorListeners]) listener(next)
  }

  /** The opacity of each line a content brings of its own that is drawn, by item, as its material has it: for tests. */
  ownLinesDrawn(): Record<string, number[]> {
    const found: Record<string, number[]> = {}
    for (const { item, root } of this.items.all()) {
      if (!root) continue
      root.traverse((object) => {
        if (!(object as Line).isLine || object.userData[OVERLAY] || !object.visible) return
        ;(found[item.id] ??= []).push(([] as Material[]).concat((object as Line).material)[0]!.opacity)
      })
    }
    return found
  }

  /** The opacity of each part that is drawn to be seen through, as its material has it: for tests. */
  faded(): Record<Ref, number> {
    const found: Record<Ref, number> = {}
    const parts = this.parts()
    const ghosts = this.ghostsNow
    for (const { ref } of parts) {
      if (parts.some((one) => one.parent === ref)) continue
      for (const { mesh } of this.partsOf(ref)?.parts ?? []) {
        if (ghosts.has(mesh)) continue
        const [material] = ([] as Material[]).concat(mesh.material)
        if (material?.transparent && material.opacity < 1) found[ref] = Math.round(material.opacity * 100) / 100
      }
    }
    return found
  }

  private paint(): void {
    // The glow stays: it has a material of its own, and `relight` at the end keeps it where nothing of it changed.
    this.highlight.clear()
    const ghosts = (this.ghostsNow = this.ghostMeshes())
    // Under the highlight, which then keeps a faded part faded.
    this.fade(ghosts, this.ghostLines())
    // Before the highlight, whose accent says nothing of how light a part is.
    this.lines(ghosts)
    const accent = tokenNow('--accent', ACCENT)
    for (const ref of this.selected) for (const part of this.partsOf(ref)?.parts ?? []) if (!ghosts.has(part.mesh)) this.highlight.add(part, accent)
    // Taking the highlight off puts materials back, and putting it on makes more: all are cut as they now stand.
    this.dress()
    this.relight()
  }

  /**
   * What is under a point of the view is pointed at: the nearest part the list of parts has a row for, or its item.
   * Nothing while a button is down, a layer holds the pointer or pointing is off, and never a ghost, an alternate or
   * covered content. Whoever listens is told of a change.
   */
  pointAt(x: number, y: number): void {
    if (this.disposed || !this.pointing || this.isBusy || this.pressed || this.holding) return
    const found = this.hit(x, y)
    this.pointTo(found ? (nodeRefOfHit(found.one.item.id, found.one.refs!, found.hit.object) ?? found.one.item.id) : null)
  }

  /** The pointer points at nothing here: it left the view. */
  pointOff(): void {
    this.pacer?.stop()
    this.pointTo(null)
  }

  /** Whether the pointer over the view points at anything: off while a toolkit's tool is held. Off, what is lit goes. */
  setPointing(on: boolean): void {
    this.pointing = on
    if (!on) this.pointOff()
  }

  /** Told when what the pointer over the view points at becomes another, or nothing. */
  onPoint(fn: (ref: Ref | null) => void): () => void {
    this.pointListeners.add(fn)
    return () => void this.pointListeners.delete(fn)
  }

  /** Lights what a row of the list of parts is pointed at by, or nothing for null. Nobody is told. */
  point(ref: Ref | null): void {
    if (this.disposed || ref === this.glowRef) return
    this.glowRef = ref
    this.relight()
    this.invalidate()
  }

  private pointTo(ref: Ref | null): void {
    if (ref === this.pointedRef) return
    this.pointedRef = ref
    this.point(ref)
    for (const listener of [...this.pointListeners]) listener(ref)
  }

  /** Puts the glow on what is pointed at as it is drawn now: not on what is selected, hidden, a ghost or covered. */
  private relight(): void {
    const found = this.glowRef === null ? null : this.partsOf(this.glowRef)
    if (!found || found.drawn.covered) return this.glow.clear()
    const ghosts = this.ghostsNow
    const selected = new Set(this.highlight.parts().flatMap(({ mesh, spans }) => (spans === 'all' ? [mesh] : [])))
    const root = found.drawn.root!
    const parts = found.parts.filter(({ mesh }) => !ghosts.has(mesh) && !selected.has(mesh) && isDrawn(mesh, root))
    this.glow.set(parts, tokenNow('--accent', ACCENT))
  }

  /**
   * What each item's content is cut, moved or hidden by from now on, by item id: an item it does not name has none.
   * The camera stays where it is.
   */
  setControls(byItem: Readonly<Record<string, SceneControls>>): void {
    if (this.disposed) return
    this.dressed = structuredClone(byItem)
    this.dress()
    this.measure()
    // After the content is as they say, which a layer that hears of them may look at.
    this.layers.setControls(this.dressed)
    this.invalidate()
  }

  private controlsOf(id: string): SceneControls | undefined {
    return Object.hasOwn(this.dressed, id) ? this.dressed[id] : undefined
  }

  private dress(): void {
    this.items.cover((id) => this.controlsOf(id)?.hidden ?? [])
    this.clips.clear()
    for (const { item, root, refs } of this.items.all()) {
      if (!root || !refs) continue
      const controls = this.controlsOf(item.id)
      let clip: Plane | null = null
      if (controls?.clip) {
        const { normal, constant } = clipOf(controls.clip, item.frame)
        clip = new Plane(new Vector3(...normal), constant)
        // A toolkit's clip goes with its item where the Assembly's Explode draws it.
        const moved = this.moveOf(item.id)
        if (moved) clip.translate(moved)
        this.clips.set(item.id, clip)
      }
      applyControls(root, refs, clip, controls, Object.hasOwn(this.ghosts, item.id) ? this.ghosts[item.id] : [])
    }
    this.dressSection()
  }

  /**
   * The person's Section, which cuts across what is drawn here: from now on, or none for null. Each part is cut by the
   * plane moved as the part is drawn, so that the cut is where it stood with the others. A toolkit's clip of an item stays
   * on it, and the Section does not cut it.
   */
  setSection(cut: SectionCut | null): void {
    if (this.disposed) return
    const was = this.cut
    if (was && cut && was.axis === cut.axis && was.at === cut.at && was.flip === cut.flip && was.whole.join(' ') === cut.whole.join(' ')) return
    if (!was && !cut) return
    this.cut = cut && { ...cut, whole: [...cut.whole] }
    if (cut) this.work.cuts++
    // Its own copies of the materials are made or let go as it comes and goes.
    if ((was === null) !== (cut === null) || was?.whole.join(' ') !== cut?.whole.join(' ')) this.paint()
    else this.dressSection()
    this.invalidate()
  }

  /** How far the Assembly's Explode draws each item from its place, by item id: what a cut moves by with it. */
  setItemMoves(byItem: Readonly<Record<string, Vec3>>): void {
    if (this.disposed) return
    const next = Object.fromEntries(Object.entries(byItem).filter(([, by]) => by.some((n) => n !== 0)).map(([id, by]) => [id, [...by] as Vec3]))
    const same = (a: Readonly<Record<string, Vec3>>, b: Readonly<Record<string, Vec3>>): boolean =>
      Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, by]) => Object.hasOwn(b, id) && by.every((n, i) => n === b[id]![i]))
    if (same(next, this.itemMoves)) return
    this.itemMoves = next
    // Each item's group is drawn moved, with all it holds: its pins, its layers, what is laid over it.
    this.items.setMoves(next)
    this.world.updateMatrixWorld()
    this.dress()
    this.invalidate()
    // What is drawn over the view at the items' places (sizes, the arrow) is laid out again.
    for (const listener of [...this.changeListeners]) listener()
  }

  /** How far an item is drawn from its place: the Assembly's Explode. */
  private moveOf(id: string): Vector3 | null {
    return Object.hasOwn(this.itemMoves, id) ? new Vector3(...this.itemMoves[id]!) : null
  }

  /** How far a mesh is drawn from where it stands with the others: its toolkit's step and its item's move. */
  private stepOf(mesh: Object3D, { item }: Drawn): Vector3 {
    const step = offsetInProject(mesh, item.frame)
    const moved = this.moveOf(item.id)
    return moved ? step.add(moved) : step
  }

  /** The items the Section may cut: drawn, no ghost and not covered, without a toolkit's clip. */
  private sectionItems(): Drawn[] {
    if (!this.cut) return []
    return this.items.all().filter((one) => one.root && !one.ghost && !one.covered && !this.controlsOf(one.item.id)?.clip)
  }

  /** The meshes the Section cuts: of the items it may cut, those not left whole. */
  private sectionCuts(): Mesh[] {
    const whole = new Set(this.cut?.whole ?? [])
    return this.sectionItems().flatMap(({ item, root, refs, alternate }) =>
      contentMeshes(root!).filter((mesh) => !isWhole(whole, item.id, mesh, root!, alternate ? null : refs))
    )
  }

  /** A content's own lines the Section cuts (a toolkit's edges): of the items it may cut, those not left whole. */
  private sectionLines(): Array<{ line: Line; drawn: Drawn }> {
    const whole = new Set(this.cut?.whole ?? [])
    const found: Array<{ line: Line; drawn: Drawn }> = []
    for (const drawn of this.sectionItems()) {
      const { item, root, refs, alternate } = drawn
      root!.traverse((object) => {
        if (!(object as Line).isLine || object.userData[OVERLAY] || isWhole(whole, item.id, object, root!, alternate ? null : refs)) return
        found.push({ line: object as Line, drawn })
      })
    }
    return found
  }

  /** Puts the Section's planes on what it cuts, and its faces where it goes through each part. */
  private dressSection(): void {
    this.sectionPlanes.clear()
    const cut = this.cut
    if (!cut) {
      this.planesByStep.clear()
      if (this.sectionFaces) {
        this.sectionFaces.clear()
        this.sectionFaces.group.removeFromParent()
        this.sectionFaces = null
      }
      return
    }
    const base = cutPlane(cut)
    const whole = new Set(cut.whole)
    const used = new Set<string>()
    const toCut: ToCut[] = []
    for (const drawn of this.sectionItems()) {
      const { item, root, refs, alternate } = drawn
      root!.updateWorldMatrix(true, true)
      const map = alternate ? null : refs
      for (const part of cutPartsOf(item.id, root!, map, alternate?.label)) {
        const byStep = new Map<string, ToCut>()
        for (const mesh of part.meshes) {
          if (isWhole(whole, item.id, mesh, root!, map)) continue
          const step = this.stepOf(mesh, drawn)
          const key = step.toArray().map((n) => Math.round(n * 1e6) / 1e6).join(',')
          let plane = this.planesByStep.get(key)
          if (!plane) this.planesByStep.set(key, (plane = new Plane()))
          // Changed in place: what draws with it reads its numbers each frame.
          plane.copy(movedPlane(base, step))
          used.add(key)
          this.sectionPlanes.set(mesh, plane)
          const planes = [plane]
          mesh.traverse((object) => {
            if (object.userData[UNCUT]) return
            const { material } = object as Object3D & { material?: Material | Material[] }
            for (const one of Array.isArray(material) ? material : material ? [material] : []) one.clippingPlanes = planes
          })
          // What is hidden, or a ghost, is cut and has no face.
          if (!isDrawn(mesh, root!)) continue
          const group = byStep.get(key)
          if (group) group.meshes.push(mesh)
          else byStep.set(key, { part, meshes: [mesh], shift: step, colour: colourOf(part.meshes) })
        }
        toCut.push(...byStep.values())
      }
    }
    // A content's own lines are cut as their part is, by the plane moved as they are drawn.
    for (const { line, drawn } of this.sectionLines()) {
      const step = this.stepOf(line, drawn)
      const key = step.toArray().map((n) => Math.round(n * 1e6) / 1e6).join(',')
      let plane = this.planesByStep.get(key)
      if (!plane) this.planesByStep.set(key, (plane = new Plane()))
      plane.copy(movedPlane(base, step))
      used.add(key)
      for (const one of ([] as Material[]).concat(line.material)) one.clippingPlanes = [plane]
    }
    for (const key of [...this.planesByStep.keys()]) if (!used.has(key)) this.planesByStep.delete(key)
    if (!this.sectionFaces) {
      this.sectionFaces = new SectionFaces(() => this.invalidate())
      this.world.add(this.sectionFaces.group)
    }
    this.sectionFaces.set(toCut, base, { inks: themeInks(), pixelRatio: this.renderer?.getPixelRatio() ?? 1 })
  }

  /** The parts the Section's faces are drawn for, each with whether it is filled: for tests. */
  sectionFacesDrawn(): Array<{ ref: Ref | null; item: string; filled: boolean }> {
    return this.sectionFaces?.drawnFaces() ?? []
  }

  /** The middle of each of the Section's faces as drawn, by part (or item), in the project. */
  sectionFaceMiddles(): Record<string, Vec3> {
    return this.sectionFaces?.faceMiddles() ?? {}
  }

  /** Once the Section's faces are worked out: at once with none waiting. */
  sectionDrawn(): Promise<void> {
    return this.sectionFaces?.whenDrawn() ?? Promise.resolve()
  }

  /** Whether the Section's faces wait for the cut to stand before they are worked out. */
  get sectionPending(): boolean {
    return this.sectionFaces?.pending ?? false
  }

  /**
   * Where each item (`item`, the Assembly's bars) or each top part (`part`, an item's page) begins and ends along an axis
   * of the project, as the parts stand together, whole or not. An alternate, or what is within no part, is its item's bar.
   */
  sectionBars(axis: Axis, by: 'item' | 'part' = 'part'): SectionBar[] {
    this.work.bars++
    const i = AXIS_INDEX[axis]
    const bars: SectionBar[] = []
    this.world.updateMatrixWorld()
    for (const drawn of this.items.all()) {
      const { item, root, refs, ghost, covered, alternate } = drawn
      if (!root || ghost || covered) continue
      const parts = cutPartsOf(item.id, root, alternate ? null : refs, alternate?.label)
      const boxOf = (meshes: readonly Mesh[]): Box3 => {
        const box = new Box3()
        for (const mesh of meshes) if (isDrawn(mesh, root)) box.union(boxTogether(mesh, this.stepOf(mesh, drawn)))
        return box
      }
      if (by === 'item' || alternate) {
        const box = boxOf(parts.flatMap((part) => part.meshes))
        if (box.isEmpty()) continue
        const largest = parts.map((part) => ({ part, box: boxOf(part.meshes) })).sort((a, b) => volume(b.box) - volume(a.box))[0]
        bars.push({ ref: item.id, name: alternate && by === 'part' ? alternate.label : item.id, colour: colourOf(largest?.part.meshes ?? []), from: box.min.getComponent(i), to: box.max.getComponent(i) })
        continue
      }
      for (const part of parts) {
        const box = boxOf(part.meshes)
        if (box.isEmpty()) continue
        bars.push({ ref: part.ref ?? item.id, name: part.ref ? part.name : item.id, colour: colourOf(part.meshes), from: box.min.getComponent(i), to: box.max.getComponent(i) })
      }
    }
    return bars
  }

  /**
   * Where the arrow that drags the cut stands in the view, in its pixels, and how many of them one millimetre along the
   * axis is: on the cut, past the top of what is drawn (past its side for a cut across Z). Null with no cut, nothing
   * drawn, or the arrow behind the camera.
   */
  sectionArrow(): { at: { x: number; y: number }; along: { x: number; y: number } } | null {
    if (!this.cut) return null
    const box = new Box3()
    this.world.updateMatrixWorld()
    for (const drawn of this.items.all()) {
      if (!drawn.root || drawn.ghost || drawn.covered) continue
      for (const mesh of contentMeshes(drawn.root)) if (isDrawn(mesh, drawn.root)) box.union(boxTogether(mesh, this.stepOf(mesh, drawn)))
    }
    if (box.isEmpty()) return null
    const i = AXIS_INDEX[this.cut.axis]
    const margin = Math.max(box.getSize(new Vector3()).length() * 0.06, 1)
    const anchor = box.getCenter(new Vector3()).setComponent(i, this.cut.at)
    if (i === 2) anchor.x = box.max.x + margin
    else anchor.z = box.max.z + margin
    const at = this.project(anchor.toArray())
    const ahead = this.project(anchor.clone().setComponent(i, this.cut.at + 1).toArray())
    if (!at || !ahead) return null
    return { at, along: { x: ahead.x - at.x, y: ahead.y - at.y } }
  }

  /** From a mesh's own space to its item's frame, as it stands with the others: no step of Explode or a toolkit. */
  private toItem(mesh: Mesh, drawn: Drawn): Matrix4 {
    this.world.updateMatrixWorld()
    return this.toItemAsIs(mesh, drawn)
  }

  /** The same, with the matrices as they were last worked out: for many meshes after one update. */
  private toItemAsIs(mesh: Mesh, drawn: Drawn): Matrix4 {
    const frame = new Matrix4().fromArray(frameMatrix(drawn.item.frame ?? ORIGIN)).invert()
    const step = this.stepOf(mesh, drawn)
    return frame.multiply(new Matrix4().makeTranslation(-step.x, -step.y, -step.z)).multiply(mesh.matrixWorld)
  }

  /** The face a hit of the mesh is on, of a ref map's range where it is in one, else grown from the mesh. */
  private faceOfHit(mesh: Mesh, triangle: number, world: Vector3, drawn: Drawn): FaceHit {
    const alternate = drawn.alternate !== undefined
    const range = alternate || !drawn.refs ? null : rangeOfHit(drawn.item.id, drawn.refs, { object: mesh, faceIndex: triangle })
    const toItem = this.toItem(mesh, drawn)
    const patch = patchAt(mesh.geometry, triangle, range?.span, unitOf(toItem))
    const item = drawn.item.id
    const step = this.stepOf(mesh, drawn)
    const frame = new Matrix4().fromArray(frameMatrix(drawn.item.frame ?? ORIGIN)).invert()
    return {
      item,
      ref: range?.ref ?? null,
      part: (!alternate && drawn.refs && nodeRefOfHit(item, drawn.refs, mesh)) || item,
      ...(drawn.build === undefined ? {} : { build: drawn.build }),
      point: world.clone().sub(step).applyMatrix4(frame).toArray(),
      surface: patch.surface && surfaceThrough(patch.surface, toItem),
      alternate,
      mesh,
      triangles: patch.triangles
    }
  }

  /**
   * The face of the content at a point of the view, for Measure: flat, round or neither. `cut` where it is a face of the
   * Section, which is no face of the part; null for nothing. What is cut away is passed through, as for any pick.
   */
  faceAt(x: number, y: number): FaceHit | 'cut' | null {
    const found = this.hit(x, y, true)
    if (!found) return null
    const { hit, one } = found
    if (typeof hit.faceIndex !== 'number' || !(hit.object as Mesh).isMesh) return 'cut'
    return this.faceOfHit(hit.object as Mesh, hit.faceIndex, hit.point, one)
  }

  /** The face a ref names in what is drawn of its item now, as a range of its ref map: for a size taken again. */
  faceOfRef(item: string, ref: Ref, point: Vec3): FaceHit | null {
    const drawn = this.items.get(item)
    const rest = parseRef(ref)?.rest ?? null
    if (!drawn?.root || !drawn.refs || drawn.alternate || rest === null) return null
    for (const { mesh, spans } of partsOfRef(drawn.root, drawn.refs, rest)) {
      if (spans === 'all') continue
      const [from] = spans[0]!
      const world = new Vector3(...point).applyMatrix4(new Matrix4().fromArray(frameMatrix(drawn.item.frame ?? ORIGIN))).add(this.stepOf(mesh, drawn))
      const face = this.faceOfHit(mesh, from, world, drawn)
      // The face was asked for by its ref, which is what it stays.
      return { ...face, ref }
    }
    return null
  }

  /**
   * The face behind a flat one, through its part: from where it was pressed, straight in, to the next face of the same
   * part. Null where there is none, or the face is not flat.
   */
  wallBehind(face: FaceHit): FaceHit | null {
    const drawn = this.items.get(face.item)
    if (!drawn?.root || face.surface?.type !== 'plane') return null
    this.world.updateMatrixWorld()
    const frame = new Matrix4().fromArray(frameMatrix(drawn.item.frame ?? ORIGIN))
    const inward = new Vector3(...face.surface.normal).transformDirection(frame).negate()
    const from = new Vector3(...face.point).applyMatrix4(frame).add(this.stepOf(face.mesh, drawn))
    const ofPart = contentMeshes(drawn.root).filter(
      (mesh) => isDrawn(mesh, drawn.root!) && ((!drawn.alternate && drawn.refs && nodeRefOfHit(face.item, drawn.refs, mesh)) || face.item) === face.part
    )
    const near = Math.max(this.boxOf(face.item)?.getSize(new Vector3()).length() ?? 1, 1) * 1e-6
    const ray = new Raycaster(from, inward, near)
    // From inside, the far face is seen from its back: every side is hit while the ray goes, and put back at once.
    const sides = ofPart.map((mesh) => {
      const materials = ([] as Material[]).concat(mesh.material)
      const was = materials.map((material) => material.side)
      for (const material of materials) material.side = 2
      return () => materials.forEach((material, i) => (material.side = was[i]!))
    })
    let hits: Intersection[]
    try {
      hits = ray.intersectObjects(ofPart, false)
    } finally {
      for (const putBack of sides) putBack()
    }
    const far = hits.find((one) => typeof one.faceIndex === 'number' && !(one.object === face.mesh && face.triangles.includes(one.faceIndex!)))
    return far ? this.faceOfHit(far.object as Mesh, far.faceIndex!, far.point, drawn) : null
  }

  /** Lights these faces, over what else is drawn; none for none. */
  setLitFaces(faces: ReadonlyArray<{ mesh: Mesh; triangles: readonly number[] }>): void {
    for (const lit of this.litFaces) {
      lit.removeFromParent()
      lit.geometry.dispose()
      ;(lit.material as Material).dispose()
    }
    this.litFaces = []
    if (this.disposed) return
    const fill = tokenNow('--accent', ACCENT)
    for (const { mesh, triangles } of faces) {
      // A face of a build no longer drawn has nothing to light.
      if (!mesh.parent || triangles.length === 0) continue
      // Not cut: a chosen face in what a cut takes away is still shown, as its size's line is.
      const lit = litFace(mesh, triangles, fill, null)
      mesh.add(lit)
      this.litFaces.push(lit)
    }
    this.invalidate()
  }

  /** Where a point of an item's part, in the project's frame as it stands with the others, is drawn now, in pixels. */
  drawnAt(item: string, mesh: Mesh, point: Vec3): { x: number; y: number } | null {
    const drawn = this.items.get(item)
    const step = drawn && mesh.parent ? this.stepOf(mesh, drawn) : new Vector3()
    return this.project(new Vector3(...point).add(step).toArray())
  }

  /** The build of an item's content that is drawn; none while it draws nothing from one. */
  buildDrawn(item: string): number | undefined {
    return this.items.get(item)?.build
  }

  /** The frame each item drawn stands at, as it stands with the others. */
  frameOf(item: string): Frame | null {
    return this.items.get(item)?.item.frame ?? null
  }

  /**
   * The top parts of an item, each a group of parts as one, with its box in the item's frame as it stands: no offsets,
   * hidden or not. None for an alternate, which has no parts, nor for content with no ref map.
   */
  partBoxes(item: string): Array<{ ref: Ref; min: Vec3; max: Vec3 }> {
    const drawn = this.items.get(item)
    this.work.boxes++
    if (!drawn?.root || drawn.alternate || !drawn.refs || drawn.ghost) return []
    this.world.updateMatrixWorld()
    return cutPartsOf(item, drawn.root, drawn.refs).flatMap((part) => {
      if (!part.ref) return []
      const box = new Box3()
      for (const mesh of part.meshes) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(this.toItemAsIs(mesh, drawn)))
      }
      return box.isEmpty() ? [] : [{ ref: part.ref, min: box.min.toArray(), max: box.max.toArray() }]
    })
  }

  /**
   * The height in pixels of what stands over the foot of the view, such as the bench: what is drawn moves up by half of
   * it, and Fit fits what is left free. A pick at a point of the view goes by where things are drawn.
   */
  setFoot(pixels: number): void {
    const foot = Number.isFinite(pixels) ? Math.max(0, pixels) : 0
    if (this.disposed || foot === this.foot) return
    this.foot = foot
    this.lens()
    this.invalidate()
  }

  private partsOf(ref: Ref): { drawn: Drawn; parts: Part[] } | null {
    const parsed = parseRef(ref)
    if (!parsed) return null
    const drawn = this.items.get(parsed.item)
    // An alternate has no refs, the item's own neither. A ghost is none of the item's.
    if (!drawn?.root || !drawn.refs || drawn.alternate || drawn.ghost) return null
    return { drawn, parts: partsOfRef(drawn.root, drawn.refs, parsed.rest) }
  }

  /** What is drawn in the accent colour, each part named as a click on it would, in order: for tests. */
  highlighted(): Ref[] {
    const named = this.highlight.parts().map(({ mesh, spans }) => {
      const drawn = this.items.all().find((one) => one.root && contentMeshes(one.root).includes(mesh))!
      const id = drawn.item.id
      return refOfHit(id, drawn.refs!, { object: mesh, faceIndex: spans === 'all' ? 0 : spans[0][0] }) ?? id
    })
    return [...new Set(named)].sort()
  }

  /** The box of a ref as it is drawn, or of everything for null; null for nothing drawn. */
  private boxOf(ref: Ref | null): Box3 | null {
    this.world.updateMatrixWorld()
    const box = new Box3()
    if (ref === null) {
      for (const { item, root, covered, ghost } of this.items.all()) {
        if (!root || covered || ghost) continue
        // What is hidden is not drawn, so with any of that the box is of what is left.
        if (!this.dressed[item.id]?.hidden.length) box.expandByObject(root)
        else for (const mesh of contentMeshes(root)) if (isDrawn(mesh, root)) box.expandByObject(mesh)
      }
    } else {
      const found = this.partsOf(ref)
      if (!found) return null
      for (const { mesh, spans } of found.parts) {
        if (!isDrawn(mesh, found.drawn.root!)) continue
        const points = mesh.geometry.getAttribute('position')
        const { index } = mesh.geometry
        const corners = index ?? points
        for (const [from, to] of spans === 'all' ? [[0, corners.count / 3]] : spans) {
          for (let i = from * 3; i < Math.min(to * 3, corners.count); i++) {
            box.expandByPoint(new Vector3().fromBufferAttribute(points, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld))
          }
        }
      }
      // A ref only its toolkit knows the place of: its item.
      if (found.parts.length === 0) box.expandByObject(found.drawn.root!)
    }
    return box.isEmpty() ? null : box
  }

  /** Brings the camera to a ref, or to the whole scene for null, still looking the way it did. */
  frame(ref: Ref | null): Promise<boolean> {
    return this.bring(ref, this.eye.position.clone().sub(this.target))
  }

  /** Turns the camera to a standard view of all that is drawn. */
  setView(view: StandardView): void {
    void this.bring(null, new Vector3(...SIDES[view]))
  }

  /** Frames what is selected and drawn here; with nothing of it, or asked again for the same, all that is drawn. */
  fit(): void {
    const refs = this.selected.filter((ref) => this.draws(ref))
    const key = refs.join(' ')
    if (refs.length === 0 || key === this.fitted || this.items.status().loading) return void this.frame(null)
    const box = new Box3()
    for (const ref of refs) box.union(this.boxOf(ref)!)
    this.placed = true
    this.dropFrame()
    this.fitted = key
    this.goBox(box, this.eye.position.clone().sub(this.target))
  }

  /** Frames what is at a point of the view, as a double click asks; nothing where nothing is, or on a layer's target. */
  frameAt(x: number, y: number): void {
    if (this.beganOnTarget) return
    const { ref, item } = this.pick(x, y)
    if (item !== null) void this.frame(ref ?? item)
  }

  /** A frame that will not happen: those that asked are told it is not known whether anything was drawn. */
  private dropFrame(): void {
    const told = this.toFrame?.told ?? []
    this.toFrame = undefined
    for (const tell of told) tell(true)
  }

  /**
   * Brings the camera to a ref, or to all for null, to look from a direction: once what is awaited is read. Answers
   * whether there was something of the ref to go to, once that is known (true where the frame is dropped).
   */
  private bring(ref: Ref | null, from: Vector3): Promise<boolean> {
    const told = this.toFrame?.told ?? []
    const placed = this.toFrame?.placed ?? this.placed
    this.placed = true
    this.fitted = null
    // Of an item the scene is yet to be given, as one switched on for this: it is waited for as one being read is.
    const awaited = ref !== null && !this.items.all().some((one) => one.item.id === parseRef(ref)?.item)
    return new Promise((answer) => {
      told.push(answer)
      if (this.items.status().loading || this.items.all().length === 0 || awaited) this.toFrame = { ref, from, placed, told }
      else {
        this.toFrame = undefined
        const went = this.goTo(ref, from)
        for (const tell of told) tell(went)
      }
    })
  }

  /** Whether there was something of the ref to go to. */
  private goTo(ref: Ref | null, from: Vector3, swing = true): boolean {
    const box = this.boxOf(ref)
    if (!box) return false
    this.goBox(box, from, swing)
    return true
  }

  private goBox(box: Box3, from: Vector3, swing = true): void {
    // The camera is sent elsewhere: a turn under way would bring it back to where the turn began.
    this.stopTurn()
    const sphere = box.getBoundingSphere(new Sphere())
    const { fov } = this.perspective
    const half = MathUtils.degToRad(fov / 2)
    // It fits what is left free over the foot, which is narrower or lower than the view.
    const { width, height } = this.size
    const free = Math.max(Math.min(width, height - this.foot), height * 0.05) / height
    const distance = (Math.max(sphere.radius, 0.5) * 0.98) / Math.sin(Math.atan(Math.tan(half) * free))
    const to: CameraState = {
      position: sphere.center.clone().addScaledVector(from.clone().normalize(), distance).toArray(),
      target: sphere.center.toArray(),
      fov,
      // An orthographic camera as far, at no zoom, takes in as much.
      ...(this.projection === 'ortho' ? { zoom: 1 } : {})
    }
    if (swing && this.controls && swings()) this.move.begin(this.camera(), to, performance.now())
    else this.put(to)
    this.invalidate()
  }

  camera(): CameraState {
    return {
      position: this.eye.position.toArray(),
      target: this.target.toArray(),
      fov: this.perspective.fov,
      ...(this.eye === this.flat ? { zoom: this.flat.zoom } : {})
    }
  }

  setCamera(camera: CameraState): void {
    this.move.drop()
    this.stopTurn()
    this.placed = true
    this.dropFrame()
    this.fitted = null
    this.put(camera)
    this.invalidate()
    this.cameraSet()
  }

  /**
   * Whether the camera has been put somewhere, by what was read or by whoever placed it, so that it is worth keeping.
   * Not while a frame waits for what is read, unless it had been put somewhere before.
   */
  get wasPlaced(): boolean {
    return this.toFrame === undefined ? this.placed : this.toFrame.placed
  }

  /** The camera as it stands, or of one on its way, where it goes. */
  cameraGoing(): CameraState {
    return this.move.goal ?? this.camera()
  }

  /** Told after the camera is put somewhere (`setCamera`) and after the person lets go of a turn, a pan or a zoom. */
  onCamera(fn: (camera: CameraState) => void): () => void {
    this.cameraListeners.add(fn)
    return () => void this.cameraListeners.delete(fn)
  }

  private cameraSet(): void {
    if (this.disposed) return
    const camera = this.camera()
    for (const listener of [...this.cameraListeners]) listener(camera)
  }

  /** How the camera turns what it looks at, for what is drawn over the view (`facing.ts`): its `matrixWorldInverse`. */
  viewMatrix(): number[] {
    this.eye.updateMatrixWorld()
    return [...this.eye.matrixWorldInverse.elements]
  }

  get projection(): Projection {
    return this.eye === this.flat ? 'ortho' : 'perspective'
  }

  /**
   * Draws in perspective or orthographic from now on, with what is looked at as large as it was: an orthographic camera
   * comes closer by its zoom, one in perspective by coming closer. A camera on its way goes there at once.
   */
  setProjection(projection: Projection): void {
    if (this.disposed || projection === this.projection) return
    const { position, target, fov, zoom = 1 } = this.move.goal ?? this.camera()
    this.move.drop()
    this.stopTurn()
    if (projection === 'ortho') this.put({ position, target, fov, zoom: 1 })
    else this.put({ position: position.map((n, i) => target[i]! + (n - target[i]!) / zoom) as Vec3, target, fov })
    this.invalidate()
  }

  /** Told when the projection becomes another, whoever asked. */
  onProjection(fn: (projection: Projection) => void): () => void {
    this.projectionListeners.add(fn)
    return () => void this.projectionListeners.delete(fn)
  }

  private put({ position, target, fov, zoom }: CameraState): void {
    const was = this.eye
    this.eye = zoom === undefined ? this.perspective : this.flat
    this.target.fromArray(target)
    this.eye.position.fromArray(position)
    this.perspective.fov = fov
    this.flat.zoom = zoom ?? 1
    // An orbit that keeps Z up says nothing of a camera looking straight along Z: it is leant by a hair.
    const offset = this.eye.position.clone().sub(this.target)
    const distance = offset.length()
    if (distance > 0 && Math.abs(offset.z) > distance * (1 - 1e-10)) this.eye.position.y -= distance * 1e-5
    this.eye.lookAt(this.target)
    this.lens()
    if (this.controls) {
      this.controls.object = this.eye
      this.controls.target.copy(this.target)
      this.controls.update()
    }
    if (this.eye !== was) for (const listener of [...this.projectionListeners]) listener(this.projection)
  }

  /** Sets how far the camera sees, and of the orthographic one how much it takes in, for where it stands. */
  private lens(): void {
    const distance = this.eye.position.distanceTo(this.target) || 1
    // The floor too, which may reach farther than what it stands under.
    const far = 2 * (distance + Math.max(this.reach, this.floorReach) + this.target.length()) + 100
    if (this.eye === this.flat) {
      const half = distance * Math.tan(MathUtils.degToRad(this.perspective.fov / 2))
      this.flat.top = half
      this.flat.bottom = -half
      this.flat.right = half * this.perspective.aspect
      this.flat.left = -this.flat.right
      // It sees behind itself too: zoomed in, it may stand among what is drawn.
      this.flat.near = -far
    } else this.eye.near = distance / 100
    this.eye.far = far
    // What is drawn moves up by half the foot, so that its middle is the middle of what is left free.
    const { width, height } = this.size
    if (this.foot > 0) this.eye.setViewOffset(width, height, 0, this.foot / 2, width, height)
    else this.eye.clearViewOffset()
    this.eye.updateProjectionMatrix()
  }

  /** Draws the pins of these marks, and no others. Those on nothing drawn here are kept for when it is. */
  setMarks(marks: Mark[]): void {
    if (this.disposed) return
    this.marks.set(marks)
    this.syncMarks()
    this.invalidate()
  }

  /** How many times the bars of the Section, the boxes of Explode's parts and a cut were worked out here: for tests. */
  worked(): { bars: number; boxes: number; cuts: number } {
    return { ...this.work }
  }

  /** The pins drawn here, each with where it is in the project. */
  pins(): Array<{ id: string; point: Vec3 }> {
    this.world.updateMatrixWorld()
    return this.marks.all().map(([id, sprite]) => ({ id, point: sprite.getWorldPosition(new Vector3()).toArray() }))
  }

  /**
   * A point of the project where things stand (as a pick answers it), in the frame of an item that is here; null for one
   * that is not. By the item's frame, never its group's matrix, which holds the Assembly's Explode move too.
   */
  inItemFrame(item: string, point: Vec3): Vec3 | null {
    const drawn = this.items.get(item)
    if (!drawn) return null
    const back = new Matrix4().fromArray(frameMatrix(drawn.item.frame ?? ORIGIN)).invert()
    return new Vector3(...point).applyMatrix4(back).toArray()
  }

  private changed(): void {
    // Before the controls are put on what was read.
    this.keepBoxes()
    this.paint()
    this.placeFloor()
    this.syncMarks()
    const whole = this.measure()
    const { loading } = this.items.status()
    if (this.toFrame !== undefined) {
      if (!loading && whole) {
        // A scene nothing has put a camera in, asked for what it does not draw, shows all it draws.
        const { ref, from, placed, told } = this.toFrame
        const went = this.goTo(ref, from, false)
        if (!went && !placed) this.goTo(null, FIRST_FROM, false)
        this.toFrame = undefined
        for (const tell of told) tell(went)
      }
    } else if (!this.placed && whole) {
      // Until all is read, each that comes is brought into view: one that is slow holds none of the others out of it.
      this.goTo(null, FIRST_FROM, false)
      this.placed = !loading
    }
    this.invalidate()
    for (const listener of [...this.changeListeners]) listener()
  }

  /** A pin is a place in the main content: none is drawn on an alternate. */
  private syncMarks(): void {
    this.marks.sync(this.items.all().filter((one) => !one.alternate && !one.ghost))
  }

  /** The items drawn here as an alternate, each with which. */
  alternates(): Array<{ item: string } & AlternateName> {
    return this.items.all().flatMap(({ item, root, alternate, ghost }) => (root && alternate && !ghost ? [{ item: item.id, ...alternate }] : []))
  }

  /**
   * The box of all that is drawn, which Fit frames, and with it how far the camera has to see: the ghosts too, which
   * are drawn and never framed.
   */
  private measure(): Box3 | null {
    const whole = this.boxOf(null)
    const seen = whole?.clone() ?? new Box3()
    for (const { item, root, ghost } of this.items.all()) if (root && (ghost || Object.hasOwn(this.ghosts, item.id))) seen.expandByObject(root)
    this.reach = seen.isEmpty() ? 0 : Math.max(seen.min.length(), seen.max.length())
    return whole
  }

  status(): SceneStatus {
    return this.items.status()
  }

  /** The parts of what is read here, item by item (`parts.ts`). */
  parts(): ScenePart[] {
    return this.items.all().flatMap(({ item, root, refs, covered, build, ghost }) => (root && refs && !ghost ? partsIn(root, refs, item.id, covered === true, build) : []))
  }

  /** The ids of the items whose content is not drawn because a follower's covers it. */
  covered(): string[] {
    return this.items.all().flatMap(({ item, root, covered }) => (root && covered ? [item.id] : []))
  }

  /**
   * The legends of what is drawn now: none for a content a follower's covers, nor for one hidden whole, as covering
   * says it too. A clip takes none away.
   */
  legends(): SceneLegends {
    return legendsShown(
      this.items.all().flatMap(({ item, root, refs, legend, covered, ghost }) =>
        root && refs && legend && !covered && !ghost && !hiddenWhole(item.id, refs, this.controlsOf(item.id)?.hidden ?? []) ? [{ id: item.id, legend }] : []
      )
    )
  }

  /** Where each item that draws is drawn, by item id: the position of its frame, and the Assembly's Explode's move. */
  framesDrawn(): Record<string, Vec3> {
    return Object.fromEntries(
      this.items.all().flatMap(({ item, root, ghost }) => {
        if (!root || ghost) return []
        const moved = this.moveOf(item.id)
        return [[item.id, (moved ? new Vector3(...item.frame.position).add(moved).toArray() : [...item.frame.position]) as Vec3]]
      })
    )
  }

  /** Answers once each item draws or says why not: what a picture waits for. */
  settled(): Promise<void> {
    return this.items.settled()
  }

  /** Told when an item draws, stops or says why not. */
  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn)
    return () => void this.changeListeners.delete(fn)
  }

  setLayerKinds(byKind: ReadonlyMap<string, LayerKind[]>): void {
    if (!this.disposed) this.layers.setKinds(byKind)
  }

  /** How many layers are attached to an item here. */
  layerCount(item: string): number {
    return this.layers.count(item)
  }

  resize(width: number, height: number, pixelRatio = 1): void {
    if (!(width > 0 && height > 0)) return
    this.size = { width, height }
    this.perspective.aspect = width / height
    this.lens()
    this.renderer?.setPixelRatio(pixelRatio)
    this.renderer?.setSize(width, height, false)
    this.sectionFaces?.pitch(pixelRatio)
    // The canvas is cleared by its new size, so it is drawn at once rather than a frame later.
    if (this.canvas) this.render()
  }

  /** Draws it as it stands. */
  render(): void {
    if (!this.renderer || this.disposed) return
    this.lens()
    this.marks.scaleBy(this.eye === this.flat ? this.eye.position.distanceTo(this.target) / this.flat.zoom : 1)
    aimKeyLight(this.lights.key, this.eye, this.target)
    this.renderer.render(this.world, this.eye)
    for (const listener of [...this.renderedListeners]) listener()
  }

  /** Told each time the scene has been drawn. */
  onRendered(fn: () => void): () => void {
    this.renderedListeners.add(fn)
    return () => void this.renderedListeners.delete(fn)
  }

  /** Draws it at the next frame: nothing is drawn unless something changed. */
  private invalidate(): void {
    if (!this.canvas || !this.renderer || this.disposed || this.tick) return
    this.tick = requestAnimationFrame((now) => {
      this.tick = 0
      const at = this.move.step(now)
      if (at) this.put(at)
      this.render()
      if (this.move.under) this.invalidate()
    })
  }

  private ray(x: number, y: number): Raycaster {
    this.world.updateMatrixWorld()
    this.eye.updateMatrixWorld()
    this.lens()
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2((x / this.size.width) * 2 - 1, 1 - (y / this.size.height) * 2), this.eye)
    // An orthographic ray starts where the camera stands: it is taken back to where the camera begins to see.
    if (this.eye === this.flat) ray.ray.origin.addScaledVector(ray.ray.direction, this.flat.near)
    return ray
  }

  /**
   * What is at a point of the view, in its pixels from the top left. The toolkits' layers are not picked, nor what is
   * hidden or cut away. What is drawn moved is answered where it was built.
   */
  pick(x: number, y: number): Pick {
    const found = this.hit(x, y)
    if (!found) return { ref: null, item: null, point: null }
    const { hit, one } = found
    const point = hit.point.clone().sub(this.stepOf(hit.object, one))
    return { ref: refOfHit(one.item.id, one.refs!, hit), item: one.item.id, point: point.toArray(), ...(one.build === undefined ? {} : { build: one.build }) }
  }

  /**
   * The nearest of what is picked at a point of the view, where it is drawn, with its item; null for nothing. With
   * `alternates`, what is drawn of an alternate too, which no pick answers but a turn goes about.
   */
  private hit(x: number, y: number, alternates = false): { hit: Intersection; one: Drawn } | null {
    const ray = this.ray(x, y)
    // What a follower covers is not drawn, so a click there is on the follower. Nothing in an alternate is picked.
    const drawn = this.items.all().filter((one) => one.root && !one.covered && !one.ghost && (alternates || !one.alternate))
    const owner = new Map(drawn.flatMap((one) => contentMeshes(one.root!).map((mesh) => [mesh, one] as const)))
    const seen = [...owner].filter(([mesh, one]) => isDrawn(mesh, one.root!)).map(([mesh]) => mesh)
    const ownerOf = (object: unknown): Drawn => owner.get(object as Parameters<typeof owner.get>[0])!
    const planeOf = (object: Object3D): Plane | null => this.clips.get(ownerOf(object).item.id) ?? this.sectionPlanes.get(object as Mesh) ?? null
    const hit = ray.intersectObjects(seen, false).find((one) => !isCutAway(planeOf(one.object), one.point))
    // A face of the Section is its part's, in front of what is behind it.
    const face = this.sectionFaces?.hit(ray.ray) ?? null
    if (face && (!hit || face.distance < hit.distance)) {
      const one = this.items.get(face.part.item)
      if (one?.root && (alternates || !one.alternate)) {
        return { hit: { object: face.part.node, point: face.point, distance: face.distance } as Intersection, one }
      }
    }
    return hit ? { hit, one: ownerOf(hit.object) } : null
  }

  /**
   * Begins the person's turn of the camera from a point of the view: about what is drawn there, where it is drawn, and
   * else about the target. Nothing moves until `turnTo`. None begins while a layer holds the press. Says whether one
   * began.
   */
  beginTurn(x: number, y: number): boolean {
    this.stopTurn()
    if (this.disposed || this.holding) return false
    // The person takes the camera, as at the start of the controls' own turn.
    this.move.drop()
    this.placed = true
    this.fitted = null
    const { position, target } = this.camera()
    this.turning = { eye: { position, target }, pivot: this.hit(x, y, true)?.hit.point.toArray() ?? target }
    // As the controls hear no wheel while they turn: a zoom now would be undone by the next move, from the eye kept here.
    if (this.controls) this.controls.enableZoom = false
    return true
  }

  /** The turn under way is no more, told to nobody: the wheel zooms again. */
  private stopTurn(): void {
    this.turning = null
    if (this.controls) this.controls.enableZoom = true
  }

  /**
   * The turn under way, by how far the pointer has gone from where it began, in pixels: one height of the view across is
   * a whole turn about Z, as the controls have it, and one down tips the view down. Nothing without a turn.
   */
  turnTo(dx: number, dy: number): void {
    const turning = this.turning
    if (!turning || this.disposed) return
    const full = (2 * Math.PI) / this.size.height
    const { position, target } = turnAbout(turning.eye, turning.pivot, -dx * full, -dy * full)
    const { fov, zoom } = this.camera()
    this.put({ position, target, fov, ...(zoom === undefined ? {} : { zoom }) })
    this.invalidate()
  }

  /** Ends the turn under way, which is told as the controls' end is. Says whether there was one. */
  endTurn(): boolean {
    if (!this.turning) return false
    this.stopTurn()
    this.cameraSet()
    return true
  }

  /** Whether anything of a ref, or of anything at all for null, is drawn here. */
  draws(ref: Ref | null): boolean {
    return this.boxOf(ref) !== null
  }

  /**
   * The scene as it stands, drawn and read as a PNG of its size, on the window's ground colour, with what `over` paints
   * on it, which is told the PNG's size in pixels.
   */
  async png(over?: (on: CanvasRenderingContext2D, width: number, height: number) => void): Promise<Uint8Array> {
    if (!this.renderer) throw new Error(this.problem ?? 'The scene is gone.')
    this.render()
    const drawn = this.renderer.domElement
    const paper = document.createElement('canvas')
    paper.width = drawn.width
    paper.height = drawn.height
    const on = paper.getContext('2d')!
    // What is drawn has no ground of its own, and a picture with none is read on whatever its reader has.
    on.fillStyle = tokenNow('--ground', GROUND)
    on.fillRect(0, 0, paper.width, paper.height)
    on.drawImage(drawn, 0, 0)
    over?.(on, paper.width, paper.height)
    const blob = await new Promise<Blob | null>((done) => paper.toBlob(done, 'image/png'))
    if (!blob) throw new Error('The picture could not be read.')
    return new Uint8Array(await blob.arrayBuffer())
  }

  /** The middle of a ref as it is drawn, in the project's frame; null for nothing drawn. It walks the ref's parts. */
  centreOf(ref: Ref): Vec3 | null {
    const box = this.boxOf(ref)
    return box ? box.getCenter(new Vector3()).toArray() : null
  }

  /** Where a point of the project is in the view, in its pixels; null for one behind the camera. */
  project(point: Vec3): { x: number; y: number } | null {
    this.eye.updateMatrixWorld()
    this.lens()
    const at = new Vector3(...point).project(this.eye)
    return at.z > 1 ? null : { x: ((at.x + 1) / 2) * this.size.width, y: ((1 - at.y) / 2) * this.size.height }
  }

  /** Where the middle of a ref is in the view, in its pixels; null for nothing drawn, or behind the camera. */
  screenPoint(ref: Ref): { x: number; y: number } | null {
    const centre = this.centreOf(ref)
    return centre ? this.project(centre) : null
  }

  /** A click at a point of the view: whoever listens is told what is there, and where it was. */
  click(x: number, y: number): Pick {
    const picked = this.pick(x, y)
    for (const listener of [...this.clickListeners]) listener(picked, { x, y })
    return picked
  }

  onClick(fn: (pick: Pick, at: { x: number; y: number }) => void): () => void {
    this.clickListeners.add(fn)
    return () => void this.clickListeners.delete(fn)
  }

  /**
   * Tells the layers of the pointer: those of the item under it, with the ref and the point in the item's frame. It is
   * under an item where one of that item's layers has a target there, whatever else is, and else where what is picked
   * there is. One whose item was pressed hears the release wherever it is, with neither when it is off the item. One the
   * pointer moves off hears one move with neither. A press by another button than the first (`first` false) takes hold
   * of no target. A layer that captured a press hears it alone, wherever the pointer is.
   */
  pointer(type: 'down' | 'move' | 'up', x: number, y: number, first = true): void {
    this.lastAt = { x, y }
    if (type === 'down') {
      // One still held had its release lost.
      this.layers.cancel()
      this.gripped = false
      this.beganOnTarget = false
    }
    const held = this.layers.holds
    if (type === 'up' && this.gripped) {
      this.gripped = false
      // Cancelled: the layer that held it has heard the end of it.
      if (held === null) return
    }
    if (held !== null) return this.heldPointer(held, type, x, y)
    if (!this.layers.listening()) return void (this.pressedItem = this.overItem = null)
    const picked = this.pick(x, y)
    const caster = this.ray(x, y)
    const noTargets = type === 'down' && !first ? ({ noTargets: true } as const) : {}
    const ofTarget = noTargets.noTargets ? null : this.layers.over(caster)
    if (type === 'down') this.beganOnTarget = ofTarget !== null
    const over = ofTarget ?? picked.item
    if (type === 'move') {
      if (this.overItem !== over) this.pointerLeft(x, y)
      this.overItem = over
    }
    const began = type === 'up' ? this.pressedItem : null
    if (type !== 'move') this.pressedItem = type === 'down' ? over : null
    const to = began ?? over
    if (to === null) return
    this.layers.pointer(to, { type, ...this.pickedOn(to, picked), ...noTargets }, caster)
    if (type === 'down') this.gripped = this.layers.holds !== null
  }

  /** What of a pick is of one item: the ref and the point in its frame, and neither when the pick is not on it. */
  private pickedOn(item: string, picked: Pick): { ref: Ref | null; point: Vec3 | null } {
    const point = picked.item === item && picked.point ? this.inItemFrame(item, picked.point) : null
    return point ? { ref: picked.ref, point } : { ref: null, point: null }
  }

  /** A move or the up of a captured press: for the item whose layer holds it, wherever the pointer is. */
  private heldPointer(item: string, type: 'down' | 'move' | 'up', x: number, y: number): void {
    // So that once it is let go, a move off the item tells its layers that the pointer went.
    this.overItem = item
    if (type === 'up') this.pressedItem = null
    this.layers.pointer(item, { type, ...this.pickedOn(item, this.pick(x, y)) }, this.ray(x, y))
  }

  /** Whether the last press began on a layer's target, captured or not. */
  get pressedTarget(): boolean {
    return this.beganOnTarget
  }

  /** Whether a layer holds the pointer: the camera is not the person's to move while one does. */
  get holding(): boolean {
    return this.layers.holds !== null
  }

  /** Ends a capture, as when the person presses Escape or the pointer is lost. Says whether there was one. */
  cancelPointer(): boolean {
    if (!this.layers.cancel()) return false
    this.pressedItem = null
    return true
  }

  /** The pointer is over no item: the one it was over hears it, once. With no place, it went from where it last was. */
  pointerLeft(x = this.lastAt.x, y = this.lastAt.y): void {
    const from = this.overItem
    if (from === null || this.holding) return
    this.overItem = null
    this.layers.pointer(from, { type: 'move', ref: null, point: null, noTargets: true }, this.ray(x, y))
  }

  /** Whether a pointer button is down in the view. */
  busy(busy: boolean): void {
    if (busy === this.isBusy) return
    this.isBusy = busy
    // Nothing is lit while a button is down.
    if (busy) this.pointOff()
    for (const listener of [...this.busyListeners]) listener(busy)
  }

  onPointerBusy(fn: (busy: boolean) => void): () => void {
    this.busyListeners.add(fn)
    return () => void this.busyListeners.delete(fn)
  }

  dispose(): void {
    if (this.disposed) return
    this.busy(false)
    this.setLitFaces([])
    this.disposed = true
    this.move.drop()
    this.stopTurn()
    if (this.tick) cancelAnimationFrame(this.tick)
    for (const off of this.offDom.splice(0)) off()
    this.controls?.dispose()
    this.busyListeners.clear()
    this.changeListeners.clear()
    this.clickListeners.clear()
    this.renderedListeners.clear()
    this.cameraListeners.clear()
    this.projectionListeners.clear()
    this.pacer?.stop()
    this.glow.clear()
    this.pointListeners.clear()
    this.highlight.clear()
    this.edges.dispose()
    this.grid.dispose()
    this.floorListeners.clear()
    this.marks.dispose()
    this.sectionFaces?.clear()
    this.items.clear()
    this.layers.dispose()
    this.renderer?.dispose()
    this.renderer?.forceContextLoss()
    this.renderer = null
  }
}
