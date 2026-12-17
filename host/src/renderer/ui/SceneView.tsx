// A shared scene in the window: these items, each at its place. A click selects what is there, or with the pin tool puts
// a mark there. What is selected is drawn in the accent colour, the marks' pins and the toolkits' layers over their
// items. In the lower left, the items that draw nothing and why, those drawn from an older build than one that failed,
// and under them the legends of what is drawn.
// At the top, what the scene controls do to an item here, with the way to undo it.

import { type Frame, NO_CONTROLS, ORIGIN, type SceneControls, type Vec3 } from '@molda/sdk'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AlternateName } from '../../shared/alternates'
import type { ItemState } from '../../shared/items'
import { parseRef } from '../../shared/ref'
import type { SceneLegends } from '../../shared/legend'
import type { SceneStatus } from '../scene/content'
import { sceneControls } from '../scene/controls'
import { SceneFeed } from '../scene/feed'
import { type LayerBuilds, uiLayers } from '../scene/layers'
import { type Floor, stepWords } from '../scene/floor'
import { pinOfClick } from '../scene/marks'
import type { ScenePart } from '../scene/parts'
import { type Projection, Scene } from '../scene/Scene'
import { alternates } from '../state/alternates'
import { assemblySwitches } from '../state/assemblySwitches'
import { cameras } from '../state/cameras'
import { useDisplay } from '../state/display'
import { floorBoxes } from '../state/floorBoxes'
import { itemsStore } from '../state/items'
import { type Only, onlyShown } from '../state/onlyShown'
import { partsExplode } from '../state/partsExplode'
import { markActions } from '../state/marks'
import { navActions } from '../state/nav'
import { pointed } from '../state/pointed'
import { type PartsView, partsView } from '../state/partsView'
import { sceneParts } from '../state/sceneParts'
import { sceneTools } from '../state/sceneTools'
import { selectionActions } from '../state/selection'
import { buildsStore } from '../state/builds'
import { store } from '../state/store'
import { registerScene } from '../state/testHooks'
import { goodBuild, layersNow, uiViews } from '../toolkits/views'
import { AxisMarker } from './AxisMarker'
import { Bench } from './bench/Bench'
import { Button } from './kit/Button'
import { Chip } from './kit/Chip'
import { showAll } from './PartsTree'
import { SceneLegend } from './SceneLegend'
import { ghostParts } from './ghosts'
import { emptyLine, notDrawn, saidStale,SCENE_HINT, selectionOfClick } from './sceneWords'
import { ViewControls } from './ViewControls'
import { backOfKey } from './viewKeys'

/** The projection the person chose last, for the run: each scene made from then on begins with it. */
let chosenProjection: Projection = 'perspective'

const NOTHING_YET: SceneStatus = { drawn: [], problems: [], loading: true }
const NO_LEGENDS: SceneLegends = { shown: [], more: 0 }

/** Hears an event of an element. Returns what stops it. */
function heard<K extends keyof HTMLElementEventMap>(from: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void): () => void {
  from.addEventListener(type, fn)
  return () => from.removeEventListener(type, fn)
}

export interface SceneViewProps {
  label: string
  /** Whose scene it is, for what Claude shows in it: `assembly`, or an item's id. */
  of: string
  items: ItemState[]
  /**
   * One side of Compare, which draws that build of its item. What is selected, the marks and what Claude shows are of
   * the item as it is now, so such a scene has none of them, and a click in it does nothing.
   */
  compared?: { side: 'from' | 'to'; build: number }
  /** The line over a scene that has nothing to draw, in the place of what the scene would say. */
  note?: string
  /**
   * The items the floor grid stands under, each at its place as built: of the Assembly, those it begins with or are
   * switched on, or were before "Only", where they stand before Explode. None said is the items drawn, where they are.
   */
  floorItems?: ReadonlyArray<{ id: string; frame: Frame }>
  /** Items drawn as ghosts, besides `items`: in the Assembly, those "Only" switched off. */
  ghosts?: ItemState[]
  /** It has the view's Section, Measure and Explode, with the bench at its foot: never a side of Compare. */
  tools?: boolean
  /** How far the Assembly's Explode draws each item from where it stands, by item id. */
  itemMoves?: Readonly<Record<string, Vec3>>
}

const NO_MOVES: Readonly<Record<string, Vec3>> = Object.freeze({})

/**
 * What a chip's press takes off: `all` is what the tree's Show all does; `hidden` empties what those items hide and
 * touches no switch; `clip` and `offsets` set that field of the item alone.
 */
export type ChipDoes = 'all' | { hidden: string[] } | { clip: string } | { offsets: string }

export interface ControlChip {
  key: string
  words: string
  /** The press's words, and its accessible name. */
  press: string
  label: string
  does: ChipDoes
}

export interface ControlsChipsProps {
  /** Whose scene it is: `assembly`, or an item's id, whose chip needs no name. */
  of: string
  /** The items the scene is of, in their order. */
  ids: string[]
  /** The scene controls of the project's items that have any, by item id. */
  controls: Readonly<Record<string, SceneControls>>
  /** What is shown alone in the project, if anything: a chip of its own where it is of this scene. */
  only: Only | null
  /** Whether an item's offsets are its page's Explode's own: on the item's own page they have no chip, the switch says so. */
  ownApart?: (id: string) => boolean
  onPress(does: ChipDoes): void
}

/**
 * The chips over a scene, each of which says one thing and takes off that alone. While something is shown alone in this
 * scene, one says so in the place of what is hidden; else one says all that is hidden here. Then a cut and a move apart,
 * a chip each for each item.
 */
export function controlChips(
  of: string,
  ids: readonly string[],
  controls: Readonly<Record<string, SceneControls>>,
  only: Only | null,
  ownApart: (id: string) => boolean = () => false
): ControlChip[] {
  const itsOwn = (id: string): SceneControls | null => (Object.hasOwn(controls, id) ? controls[id]! : null)
  const hiding = ids.filter((id) => (itsOwn(id)?.hidden.length ?? 0) > 0)
  const where = (id: string): string => (id === of ? '' : ` in ${id}`)
  const chips: ControlChip[] = []
  if (only !== null && only.scene === of) {
    chips.push({ key: 'only', words: `Only ${only.name}`, press: 'Show all', label: `Show all, and leave Only ${only.name}`, does: 'all' })
  } else if (hiding.length > 0) {
    const words = hiding.length === 1 ? `Hidden${where(hiding[0]!)}` : `Hidden in ${hiding.length} items`
    const whose = hiding.length === 1 ? hiding[0]! : `${hiding.length} items`
    chips.push({ key: 'hidden', words, press: 'Show all', label: `Show all that is hidden in ${whose}`, does: { hidden: hiding } })
  }
  for (const id of ids) {
    const own = itsOwn(id)
    if (!own) continue
    if (own.clip) chips.push({ key: `clip:${id}`, words: `Cut${where(id)}`, press: 'Clear', label: `Clear the cut of ${id}`, does: { clip: id } })
    if (Object.values(own.offsets).some((by) => by.some((n) => n !== 0)) && !(id === of && ownApart(id))) {
      chips.push({ key: `offsets:${id}`, words: `Moved apart${where(id)}`, press: 'Clear', label: `Clear the moves of ${id}`, does: { offsets: id } })
    }
  }
  return chips
}

/**
 * Which alternate the list of parts says a scene is on: the one it draws, or of an item's own view (`own`) the one chosen
 * where that cannot be drawn, so that there is a way back from it. `names` are those of the item's build.
 */
export function alternateSaid(
  drawn: ReturnType<Scene['alternates']>,
  own: string | null,
  chosen: string | null,
  problems: ReadonlyArray<{ id: string }>,
  names: ReadonlyArray<AlternateName>
): { item: string; label: string } | undefined {
  if (drawn[0]) return { item: drawn[0].item, label: drawn[0].label }
  const wrong = own !== null && problems.some((one) => one.id === own) ? names.find((one) => one.name === chosen) : undefined
  return wrong && { item: own!, label: wrong.label }
}

/** The controls as they act on what is drawn: of an item drawn as an alternate, its clip alone. */
export function asDrawn(controls: Readonly<Record<string, SceneControls>>, drawn: ReadonlyArray<{ item: string }>): Record<string, SceneControls> {
  const clipped = drawn.flatMap(({ item }) => (Object.hasOwn(controls, item) ? [[item, { ...NO_CONTROLS, clip: controls[item]!.clip }] as const] : []))
  return { ...controls, ...Object.fromEntries(clipped) }
}

/**
 * Whether what is shown alone in a scene is there no more, so that the view would be empty with no way back from it: its
 * item has left the scene, draws nothing, or was built again without the part. Not while the item is still read.
 */
export function onlyGone(only: Only, ids: readonly string[], status: Pick<SceneStatus, 'drawn' | 'problems' | 'loading'>, parts: readonly ScenePart[]): boolean {
  const item = parseRef(only.ref)?.item ?? only.ref
  if (!ids.includes(item)) return true
  const drawn = status.drawn.includes(item)
  if (!drawn && status.problems.some((one) => one.id === item)) return true
  if (status.loading || !drawn) return false
  return item !== only.ref && !parts.some((part) => part.ref === only.ref)
}

/** The chips of `controlChips`, each with its press. */
export function ControlsChips({ of, ids, controls, only, ownApart, onPress }: ControlsChipsProps) {
  const chips = controlChips(of, ids, controls, only, ownApart)
  if (chips.length === 0) return null
  return (
    <ul className="scene-controls" aria-label="Scene controls">
      {chips.map(({ key, words, press, label, does }) => (
        <li key={key} data-chip={key}>
          <Chip>{words}</Chip>
          <Button variant="quiet" aria-label={label} onClick={() => onPress(does)}>
            {press}
          </Button>
        </li>
      ))}
    </ul>
  )
}

const NO_GHOSTS: ItemState[] = []

export function SceneView({ label, of, items, compared, note, floorItems, ghosts = NO_GHOSTS, tools = false, itemMoves = NO_MOVES }: SceneViewProps) {
  /** The height the bench covers at the foot, which what stands there stands over. */
  const [foot, setFoot] = useState(0)
  const holder = useRef<HTMLDivElement>(null)
  const feed = useRef<SceneFeed | null>(null)
  const shownScene = useRef<Scene | null>(null)
  /** The same scene, for what is drawn over it and turns with its camera. */
  const [turning, setTurning] = useState<Scene | null>(null)
  const [projection, setProjection] = useState<Projection>(chosenProjection)
  const [status, setStatus] = useState<SceneStatus>(NOTHING_YET)
  const [parts, setParts] = useState<ScenePart[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [legends, setLegends] = useState<SceneLegends>(NO_LEGENDS)
  const projectId = store.getState().project?.id
  /** The alternates drawn here, which only an item's own view has any of. */
  const [drawnAlternates, setDrawnAlternates] = useState<ReturnType<Scene['alternates']>>([])
  const [controls, setControls] = useState<Record<string, SceneControls>>(() => (projectId ? sceneControls.of(projectId) : {}))
  const readOnly = (): Only | null => (projectId ? onlyShown.of(projectId) : null)
  const only = useSyncExternalStore(onlyShown.subscribe, readOnly, readOnly)
  const { ground, style, others } = useDisplay()
  /** The floor drawn, for the words of its step. */
  const [floor, setFloor] = useState<Floor | null>(null)
  /** What could not be drawn as the Display card chose, which the card says. */
  const [displayNote, setDisplayNote] = useState<string | null>(null)

  useEffect(() => {
    const project = store.getState().project
    if (!project) return
    // A canvas of its own for each scene: one whose WebGL has been given up cannot be drawn on again.
    const canvas = holder.current!.ownerDocument.createElement('canvas')
    canvas.setAttribute('aria-label', 'The items in 3D')
    holder.current!.replaceChildren(canvas)
    const { id, dir, name } = project
    // A side of Compare is of its one item, whose build does not change.
    const builds: LayerBuilds = compared ? { of: () => compared.build } : { of: goodBuild, subscribe: (fn) => buildsStore.subscribe(fn) }
    const scene = new Scene(canvas, { project: { id, dir, name }, builds })
    setProblem(scene.problem)
    shownScene.current = scene
    if (!compared) {
      // The camera the person left this view with, before anything is read, so that nothing read moves it; the first
      // time, all is framed. What Claude shows, or "Back to my view", comes after it (`sceneShown`) and wins.
      const kept = cameras.of(id, of)
      if (kept) scene.setCamera(kept)
      // Before anything is read too, so that what is framed first is framed in it: the projection in use now, whatever
      // it was when the camera was left.
      scene.setProjection(chosenProjection)
    }
    // Once its camera is where it starts, so that the cube and the marker show that from their first drawing.
    setTurning(scene)
    setProjection(scene.projection)

    const sized = (): void => scene.resize(holder.current!.clientWidth, holder.current!.clientHeight, window.devicePixelRatio)
    const watched = new ResizeObserver(sized)
    watched.observe(holder.current!)
    sized()

    const layers = (): void => scene.setLayerKinds(layersNow())
    const bridge = window.molda.scene
    const drawn = compared
      ? { ...bridge, content: (projectId: string, itemId: string) => bridge.content(projectId, itemId, compared.build) }
      : bridge
    const mine = new SceneFeed(id, drawn, (next) => scene.setItems(next))
    feed.current = mine
    /** An item's own view draws what is chosen for it; the Assembly and a side of Compare draw the main content. */
    const own = compared || of === 'assembly' ? null : of
    const choose = (): void => {
      const name = own === null ? null : alternates.get(id, own)
      mine.show(name === null ? {} : { [own!]: name })
    }
    choose()
    /** What it last drew as an alternate, so that coming to draw one lets go of a toolkit's tool that is held. */
    let drawnAs: string | undefined
    const drawnAlternatesNow = (): void => {
      const now = scene.alternates()
      setDrawnAlternates(now)
      const name = now[0]?.name
      // What `look` says the person is looking at.
      if (own !== null) alternates.drawnOnScreen(id, own, name ?? null)
      if (name === drawnAs) return
      drawnAs = name
      if (name !== undefined) sceneTools.letGo()
    }
    /**
     * A toolkit's tool was held as the press there is began: that click is the tool's even if what heard the press let
     * go of it. Heard on the way down, before the scene hears the press.
     */
    let heldAtPress = false
    const pressing = (): void => void (heldAtPress = sceneTools.held() !== null)
    const pressedOn = holder.current!
    pressedOn.addEventListener('pointerdown', pressing, true)
    /** What the toolkits' tools are told is drawn here. */
    const drawnNow = (): void => {
      if (compared) return
      const { drawn, loading } = scene.status()
      const covered = scene.covered()
      sceneTools.drawn(of, drawn.filter((one) => !covered.includes(one)), loading)
    }
    /** What a scene of the item as it is now has, and a side of Compare has not. */
    const asNow = (): Array<() => void> => [
      buildsStore.subscribe(({ items: builds }) => mine.builds(builds)),
      scene.onClick((picked) => {
        // While a toolkit's tool is held, a click on the content selects nothing and places no pin.
        const tools = heldAtPress || sceneTools.held() !== null
        heldAtPress = false
        // Nothing in an alternate is picked, so a click on one does nothing: the selection stays as it is.
        if (tools || scene.alternates().length > 0) return
        // Measure's press is the bench's (`useSizes`): it selects nothing and places no pin.
        if (markActions.tool() === 'measure') return
        if (markActions.tool() === 'pin') {
          const pin = pinOfClick(scene, picked)
          if (pin) void markActions.pin(pin)
          return
        }
        const drawn = picked.item !== null && picked.build !== undefined ? { [picked.item]: picked.build } : undefined
        void selectionActions.set(selectionOfClick(picked), 'scene', drawn).then((result) => {
          if (!result.ok) console.warn(`The click selected nothing: ${result.problem}`)
        })
      }),
      // Of the person's choosing or of a camera put back, as "Back to my view" does.
      scene.onProjection(setProjection),
      // With a tool in hand, the app's or a toolkit's, a double click is two uses of it.
      heard(canvas, 'dblclick', (e) => {
        if (markActions.tool() === 'none' && sceneTools.held() === null) scene.frameAt(e.offsetX, e.offsetY)
      }),
      selectionActions.on((selection) => scene.select(selection.refs)),
      // What the pointer is over here is lit in the list of parts too, and a row pointed at is lit here.
      scene.onPoint((ref) => {
        const now = pointed.get()
        if (ref !== null) pointed.set({ projectId: id, scene: of, ref, from: 'scene' })
        else if (now?.from === 'scene' && now.projectId === id && now.scene === of) pointed.set(null)
      }),
      pointed.subscribe(() => {
        const now = pointed.get()
        scene.point(now && now.projectId === id && now.scene === of ? now.ref : null)
      }),
      // Nothing is pointed at while a toolkit's tool is held.
      sceneTools.subscribe(() => scene.setPointing(sceneTools.held() === null)),
      () => {
        if (pointed.get()?.projectId === id && pointed.get()?.scene === of) pointed.set(null)
      },
      markActions.on((marks) => scene.setMarks(marks)),
      // Where Claude's `show` frames, and what says the person has a button down here.
      navActions.sceneShown(of, scene)
    ]
    /** The window's, which every scene that draws an item has, a side of Compare too. */
    const dress = (): void => {
      const next = sceneControls.of(id)
      setControls(next)
      scene.setControls(next)
      setLegends(scene.legends())
      // What a follower covers may be another.
      setParts(scene.parts())
      drawnNow()
    }
    dress()
    /** What is seen through is the window's too, whatever else of the list of parts is another. */
    let faded: PartsView['opacity'] | undefined
    const seeThrough = (): void => {
      const { opacity } = partsView.of(id)
      if (opacity !== faded) scene.setOpacity((faded = opacity))
    }
    seeThrough()
    const offs = [
      alternates.subscribe(choose),
      sceneControls.subscribe(dress),
      partsView.subscribe(seeThrough),
      scene.onFloor(setFloor),
      scene.onChange(() => {
        setDisplayNote(scene.displayNote())
        setStatus(scene.status())
        setParts(scene.parts())
        setLegends(scene.legends())
        drawnNow()
        drawnAlternatesNow()
      }),
      uiLayers.subscribe(layers),
      uiViews.subscribe(layers),
      registerScene(scene, canvas, compared?.side),
      ...(compared ? [] : asNow())
    ]
    // A side of Compare has no pointing.
    scene.setPointing(!compared && sceneTools.held() === null)
    if (!compared) {
      scene.select(selectionActions.get().refs)
      scene.setMarks(markActions.all())
    }
    layers()
    return () => {
      // Kept as the view goes, where a camera on its way goes, once it was put somewhere: but not of a project that is
      // closing or that another took the place of, whose cameras are forgotten.
      if (!compared && scene.wasPlaced && store.getState().project?.id === id) cameras.keep(id, of, scene.cameraGoing())
      for (const off of offs) off()
      pressedOn.removeEventListener('pointerdown', pressing, true)
      if (!compared) sceneTools.drawn(of, null)
      if (own !== null) alternates.drawnOnScreen(id, own, null)
      watched.disconnect()
      mine.dispose()
      feed.current = null
      shownScene.current = null
      scene.dispose()
      canvas.remove()
    }
  }, [projectId, compared?.side, compared?.build])

  // After the one above, which makes the feed.
  useEffect(() => {
    feed.current?.ghosts(new Set(ghosts.map((item) => item.id)))
    feed.current?.set(ghosts.length === 0 ? items : [...items, ...ghosts])
    if (!compared) feed.current?.builds(buildsStore.getState().items)
  }, [items, ghosts, projectId, compared?.side, compared?.build])

  // What "Only" hid in this scene is drawn as ghosts, while the Display card says so: never in Compare.
  useEffect(() => {
    if (!turning || !projectId) return
    const ghostly = !compared && others === 'ghosts' && only?.scene === of
    const lay = (): void => {
      const before = ghostly ? onlyShown.before(projectId) : null
      const now = Object.fromEntries(Object.entries(sceneControls.of(projectId)).map(([item, controls]) => [item, controls.hidden]))
      turning.setGhosts(before ? ghostParts(before.hidden, now) : {})
    }
    lay()
    return ghostly ? sceneControls.subscribe(lay) : undefined
  }, [turning, projectId, of, only, others, compared?.side])

  // How it draws, as the Display card chose: a side of Compare too.
  useEffect(() => {
    if (!turning) return
    turning.setDisplay({ style, floor: ground === 'floor' })
    setDisplayNote(turning.displayNote())
  }, [turning, style, ground])

  // Where the Assembly's Explode draws the items.
  useEffect(() => {
    turning?.setItemMoves(itemMoves)
  }, [turning, itemMoves])

  // What the floor stands under. The two sides of Compare stand on one floor: each says what it draws, and is told the other's.
  const standing = floorItems ?? items
  useEffect(() => {
    if (!turning) return
    const under = standing.map(({ id, frame }) => ({ id, frame: frame ?? ORIGIN }))
    if (!compared) return turning.setFloorItems(under)
    const { side } = compared
    const lay = (): void => turning.setFloorItems(under, floorBoxes.other(side))
    lay()
    const offs = [floorBoxes.subscribe(lay), turning.onFloor(() => floorBoxes.set(side, turning.floorBox()))]
    floorBoxes.set(side, turning.floorBox())
    return () => {
      for (const off of offs) off()
      floorBoxes.forget(side)
    }
  }, [turning, standing, compared?.side])

  const own = compared || of === 'assembly' ? null : of
  const builds = buildsStore.getState().items
  const said = alternateSaid(
    drawnAlternates,
    own,
    own === null ? null : alternates.get(projectId ?? '', own),
    status.problems,
    own !== null && Object.hasOwn(builds, own) ? (builds[own]!.alternates ?? []) : []
  )

  // What it has read of its parts is for the tree in the column beside it, and with it the alternate it is on, which
  // has none. A side of Compare has neither.
  useEffect(() => {
    if (compared) return
    const alternate = said && { ...said, onBack: () => alternates.set(projectId!, said.item, null) }
    return sceneParts.show(of, { parts, frame: (ref) => shownScene.current?.frame(ref), ...(alternate ? { alternate } : {}) })
  }, [of, parts, said?.item, said?.label, compared?.side])

  // What is shown alone here is put back by Escape, with Select in hand and no tool held, and as the scene comes to have it
  // no more, so that the view is never left empty by it. Neither a side of Compare.
  useEffect(() => {
    if (compared || !projectId) return
    const keyed = (e: KeyboardEvent): void => {
      if (onlyShown.of(projectId)?.scene !== of || !backOfKey(e, markActions.tool(), sceneTools.held() !== null)) return
      if (onlyShown.back(projectId)) e.preventDefault()
    }
    window.addEventListener('keydown', keyed)
    return () => window.removeEventListener('keydown', keyed)
  }, [projectId, of, compared?.side])
  useEffect(() => {
    if (compared || !projectId || only?.scene !== of) return
    if (onlyGone(only, items.map((item) => item.id), status, parts)) onlyShown.back(projectId)
  }, [projectId, of, only, items, status, parts, compared?.side])

  /** A chip's press: each takes off what it says alone. */
  const pressChip = (does: ChipDoes): void => {
    if (!projectId) return
    if (does === 'all') {
      const all = sceneControls.of(projectId)
      const assembly = of === 'assembly' ? { items: itemsStore.getState().list ?? [], switched: assemblySwitches.of(projectId) } : undefined
      showAll(projectId, parts, (item) => (Object.hasOwn(all, item) ? all[item]!.hidden : []), assembly, (next) => {
        for (const [itemId, hidden] of Object.entries(next)) sceneControls.set(projectId, itemId, { hidden })
      })
    } else if ('hidden' in does) for (const itemId of does.hidden) sceneControls.set(projectId, itemId, { hidden: [] })
    else if ('clip' in does) sceneControls.set(projectId, does.clip, { clip: null })
    else sceneControls.set(projectId, does.offsets, { offsets: {} })
  }

  const stale = status.stale ?? []
  const nothing = note ?? (problem === null ? emptyLine(status) : null)

  return (
    // The background behind the canvas is the one chosen, on a side of Compare too.
    <div className="scene-view" data-scene={label} data-ground={ground}>
      <div ref={holder} className="scene-canvas" />
      {problem !== null && (
        <p className="scene-no-gl selectable" role="alert">
          {problem}
        </p>
      )}
      {/* The chips in the top middle and the camera's controls in the top right, side by side so that neither covers the other. */}
      <div className="scene-top">
        <ControlsChips of={of} ids={items.map((item) => item.id)} controls={asDrawn(controls, drawnAlternates)} only={compared ? null : only}
          ownApart={(id) => projectId !== undefined && !compared && tools && partsExplode.apart(projectId, id)}
          onPress={pressChip}
        />
        {/* A scene that draws nothing has no camera to control. */}
        {!compared && nothing === null && (
          <div className="view-side">
            <ViewControls
              scene={turning}
              projection={projection}
              onView={(view) => shownScene.current?.setView(view)}
              onProjection={(next) => {
                chosenProjection = next
                shownScene.current?.setProjection(next)
              }}
              onFit={() => shownScene.current?.fit()}
              note={displayNote ?? undefined}
            />
          </div>
        )}
      </div>
      {/* Over the whole view, in the place of an empty grid. The canvas stays under it, for what is built next. */}
      {nothing !== null && (
        <p className="scene-empty" role="status">
          {nothing}
        </p>
      )}
      {/* What stands at the foot of the view stands over the bench while there is one. */}
      <div className="scene-foot" style={foot > 0 ? { bottom: foot } : undefined}>
      {!compared && nothing === null && <AxisMarker scene={turning} />}
      {/* Beside the marker, while the floor grid is drawn. */}
      {!compared && nothing === null && floor !== null && (
        <p className="floor-step">
          <i aria-hidden="true" />
          {stepWords(floor)}
        </p>
      )}
      {/* In the lower left, one above the other, over the axis marker where there is one. */}
      {nothing === null && (
        <div className="scene-corner">
          {(status.problems.length > 0 || stale.length > 0) && (
            <ul className="scene-problems selectable" aria-label={stale.length > 0 ? 'Not drawn, or stale' : 'Not drawn'}>
              {status.problems.map((one) => (
                <li key={one.id}>{notDrawn(one)}</li>
              ))}
              {stale.map((one) => (
                <li key={one.id}>{saidStale(one)}</li>
              ))}
            </ul>
          )}
          <SceneLegend legends={legends} />
        </div>
      )}
      {problem === null && nothing === null && !compared && <p className="scene-hint">{SCENE_HINT}</p>}
      </div>
      {/* Last, so that it comes after the rest of the view by Tab. */}
      {tools && !compared && projectId && nothing === null && (
        <Bench scene={turning} projectId={projectId} of={of} items={items.map((item) => item.id)} alternate={drawnAlternates.length > 0} onFoot={setFoot} />
      )}
    </div>
  )
}
