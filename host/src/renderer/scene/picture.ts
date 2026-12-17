// A picture of a 3D view, the Assembly or one item's: a scene of its own off the screen draws what the one on screen
// would, with the selection, the marks and the toolkits' layers, is read once, and is let go with its WebGL context. The view the
// person has is not touched. The agent's own `look` (`own`) draws the Section and Explode the person has in the view too,
// and says them with the sizes they took there; no other picture has any of it.

import type { Frame } from '@molda/sdk'
import type { Picture, ThemeToken } from '@molda/sdk/ui'
import { controlsAlone } from '../../shared/controls'
import type { ItemState } from '../../shared/items'
import { LEGEND_BOX, legendFigure, legendTitle, markPlaces, type SceneLegends } from '../../shared/legend'
import { type LookRequest, type NotDrawn, type PicturedTools, type PictureSize, tooSlow } from '../../shared/look'
import { stagedScene } from '../../shared/stage'
import { assemblyOf } from '../../shared/place'
import { alternates } from '../state/alternates'
import { assemblyExplode, explodeMoves } from '../state/assemblyExplode'
import { assemblySwitches } from '../state/assemblySwitches'
import { markActions } from '../state/marks'
import { partsExplode } from '../state/partsExplode'
import { cutOf, section } from '../state/section'
import { sizedOf, sizes, sizeWords } from '../state/sizes'
import { selectionActions } from '../state/selection'
import { store } from '../state/store'
import { notePicture } from '../state/testHooks'
import { goodBuild, layersNow } from '../toolkits/views'
import { notDrawn } from '../ui/sceneWords'
import type { LoadContent } from './content'
import { sceneControls } from './controls'
import { SceneFeed } from './feed'
import { FOV, Scene, tokenNow } from './Scene'

/** What of a 2D context a legend is painted with. */
export type Pen = Pick<
  CanvasRenderingContext2D,
  'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textBaseline' | 'save' | 'restore' | 'scale' | 'fillRect' | 'strokeRect' | 'fillText' | 'measureText' | 'createLinearGradient'
>

/** What is painted over a scene's picture, which is told the picture's size in pixels. */
export type Over = (on: Pen, width: number, height: number) => void

export interface PictureDeps {
  /** How content is read, and how the drawn scene is read as a PNG: for tests. */
  load?: LoadContent
  read?(scene: Scene, size: PictureSize, over: Over): Promise<Uint8Array>
}

/** A token of the window's, with what stands for it where there is no stylesheet: the light theme's. */
const token = (name: ThemeToken, without: string): string => tokenNow(name, without)

/** The width of the card that says how many legends more there are. */
const MORE_WIDTH = 80
/** The size of a legend's text, and of the item's id above it. */
const TEXT = 12
const SMALL = 11

/** A text as lines no wider than `width`, cut between words, and in a word only where one alone is too wide. */
function wrapped(pen: Pen, text: string, width: number): string[] {
  const fits = (line: string): boolean => pen.measureText(line).width <= width
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ').filter(Boolean)) {
    const longer = line === '' ? word : `${line} ${word}`
    if (fits(longer)) {
      line = longer
      continue
    }
    if (line !== '') lines.push(line)
    line = word
    while (!fits(line) && line.length > 1) {
      let cut = line.length - 1
      while (cut > 1 && !fits(line.slice(0, cut))) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  return line === '' ? lines : [...lines, line]
}

/**
 * Paints a scene's legends where the window has them (`ui/SceneLegend.tsx`), over a view of this size, on a picture of
 * `pixels` pixels to one of the view. In a view with no room for them all, they are made smaller until they are in it.
 */
export function drawLegends(pen: Pen, { shown, more }: SceneLegends, width: number, height: number, pixels = 1): void {
  if (shown.length === 0) return
  const { left, bottom, pad, gap, bar, barWidth, row } = LEGEND_BOX
  const inner = LEGEND_BOX.width - 2 * pad
  const surface = token('--raised', '#F8F9F9')
  const ink = token('--ink', '#1E2427')
  const muted = token('--muted', '#515B61')
  const line = token('--line-2', 'rgba(30, 36, 39, 0.26)')
  const ui = `${TEXT}px ${token('--font-ui', 'sans-serif')}`
  const mono = `${SMALL}px ${token('--font-mono', 'monospace')}`

  pen.save()
  // The lines of each card, which say how tall it is: from its top, the id, the title, the bar, whose ends have half a
  // line of text past them, and the note.
  pen.font = ui
  const cards = shown.map(({ id, legend }) => {
    const title = wrapped(pen, legendTitle(legend), inner)
    const note = legend.note ? wrapped(pen, legend.note, inner) : []
    const barTop = pad + row * (1 + title.length) + gap + row / 2
    const tall = barTop + bar + row / 2 + (note.length > 0 ? gap / 2 + row * note.length : 0) + pad
    return { id, legend, title, note, barTop, tall }
  })
  const wide = cards.length * LEGEND_BOX.width + (cards.length - 1) * gap + (more > 0 ? gap + MORE_WIDTH : 0)
  const tallest = Math.max(...cards.map((card) => card.tall))
  const fit = Math.min(1, (width - 2 * left) / wide, (height - left - bottom) / tallest)
  pen.scale(pixels * fit, pixels * fit)
  /** The line the cards stand on, in what is painted from here on. */
  const floor = height / fit - bottom

  const box = (x: number, y: number, w: number, h: number): void => {
    pen.fillStyle = surface
    pen.fillRect(x, y, w, h)
    pen.strokeStyle = line
    pen.lineWidth = 1
    pen.strokeRect(x, y, w, h)
  }
  const write = (text: string, x: number, y: number, font: string, colour: string, most = inner): void => {
    pen.font = font
    pen.fillStyle = colour
    pen.fillText(text, x, y, most)
  }
  pen.textBaseline = 'middle'
  let x: number = left
  for (const { id, legend, title, note, barTop, tall } of cards) {
    const top = floor - tall
    box(x, top, LEGEND_BOX.width, tall)
    write(id, x + pad, top + pad + row / 2, mono, muted)
    title.forEach((text, i) => write(text, x + pad, top + pad + row * (i + 1) + row / 2, ui, ink))

    const from = top + barTop
    const ramp = pen.createLinearGradient(0, from + bar, 0, from)
    for (const { at, colour } of legend.ramp) ramp.addColorStop(at, colour)
    pen.fillStyle = ramp
    pen.fillRect(x + pad, from, barWidth, bar)

    const words = x + pad + barWidth + gap
    const room = inner - barWidth - gap
    write(legendFigure(legend.max), words, from, mono, ink, room)
    write(legendFigure(legend.min), words, from + bar, mono, ink, room)
    for (const mark of markPlaces(legend)) {
      // A line of ink with the card's colour on both sides of it reads on any colour of a ramp.
      pen.fillStyle = surface
      pen.fillRect(x + pad, from + mark.line - 1.5, barWidth + gap / 2, 3)
      pen.fillStyle = ink
      pen.fillRect(x + pad, from + mark.line - 0.5, barWidth + gap / 2, 1)
      write(mark.label, words, from + mark.text, ui, ink, room)
    }
    note.forEach((text, i) => write(text, x + pad, from + bar + row / 2 + gap / 2 + row * i + row / 2, ui, muted))
    x += LEGEND_BOX.width + gap
  }
  if (more > 0) {
    const tall = row + 2 * pad
    box(x, floor - tall, MORE_WIDTH, tall)
    write(`and ${more} more`, x + pad, floor - tall / 2, ui, muted, MORE_WIDTH - 2 * pad)
  }
  pen.restore()
}

/** The room round the text of a label, and the least a card is from the picture's edge. */
const LABEL_PAD_X = 6
const LABEL_PAD_Y = 4
const LABEL_EDGE = 2

/**
 * Paints the labels of a staged picture, each a card centred on its point and kept inside the picture, on a picture of
 * `pixels` pixels to one of the view. With the view's size they are kept in it; with none, they stand where they are put.
 */
export function drawLabels(pen: Pen, labels: Array<{ text: string; x: number; y: number }>, pixels = 1, view?: PictureSize): void {
  if (labels.length === 0) return
  const surface = token('--raised', '#F8F9F9')
  const ink = token('--ink', '#1E2427')
  const line = token('--line-2', 'rgba(30, 36, 39, 0.26)')
  pen.save()
  pen.scale(pixels, pixels)
  pen.font = `${TEXT}px ${token('--font-ui', 'sans-serif')}`
  pen.textBaseline = 'middle'
  const tall = TEXT + 2 * LABEL_PAD_Y
  for (const { text, x, y } of labels) {
    const wide = pen.measureText(text).width + 2 * LABEL_PAD_X
    const within = (at: number, size: number, room: number | undefined): number =>
      room === undefined ? at - size / 2 : Math.max(LABEL_EDGE, Math.min(at - size / 2, room - size - LABEL_EDGE))
    const left = within(x, wide, view?.width)
    const top = within(y, tall, view?.height)
    pen.fillStyle = surface
    pen.fillRect(left, top, wide, tall)
    pen.strokeStyle = line
    pen.lineWidth = 1
    pen.strokeRect(left, top, wide, tall)
    pen.fillStyle = ink
    pen.fillText(text, left + LABEL_PAD_X, top + tall / 2)
  }
  pen.restore()
}

/**
 * The picture `look` asks of a 3D view: `assembly`, which draws every item, or `<item>/scene`. It rejects with why
 * there is none, in a sentence; when the signal says the time is up, the scene is let go. With the picture it says
 * which items are left out of it.
 */
export async function scenePicture(
  { projectId, view, ref, camera, size, bare, controls, stage, alternate, own: agents }: LookRequest,
  items: ItemState[],
  signal: AbortSignal,
  { load, read = (scene, _size, over) => scene.png(over) }: PictureDeps = {}
): Promise<Picture & { notDrawn: NotDrawn[]; followers?: string[]; hidden?: string[]; references?: string[]; looking?: string; tools?: PicturedTools }> {
  const project = store.getState().project
  if (!project) throw new Error(`${view} cannot be pictured: no project is open.`)
  const { id, dir, name } = project
  const itemId = view === 'assembly' ? null : view.split('/')[0]
  // A stage is the Assembly of what the toolkit says alone: none of what the person switched, exploded, selected or marked.
  const staged = stage && itemId === null ? stagedScene(items, stage) : null
  // The Assembly is of what it draws on screen, but a picture MOLDA takes for itself (`bare`) is as the Assembly
  // begins, whatever the person switched there. An item's own view is of it, placed or not.
  const switched = bare || staged ? new Map<string, boolean>() : assemblySwitches.of(id)
  // The person's view tools are in the agent's own look alone: never a toolkit's, a stage or a picture MOLDA takes for itself.
  const own = agents === true && !bare && !staged
  /** The scene of the person's tools: the Assembly, or the item's own view. */
  const of = itemId ?? 'assembly'
  // Exploded as the person has it on screen, of the Assembly: the items are drawn moved, and stand where they are.
  const explode = itemId === null && own ? assemblyExplode.of(id) : null
  const exploded = explode !== null && explode.on && explode.amount > 0
  const drawn = staged ? staged.drawn : itemId === null ? assemblyOf(items, switched).placed : items.filter((item) => item.id === itemId)
  // The items whose parts their Explode moves apart, by its offsets: those are the item's in every view.
  const apart = own ? drawn.filter((item) => partsExplode.of(id, item.id).on && partsExplode.apart(id, item.id)).map((item) => item.id) : []
  const cutState = own ? section.of(id, of) : null
  /** The placed items the person switched off, which whoever asked is told of. Those that begin off are none. */
  const hidden = itemId === null && !staged ? items.filter((item) => item.frame && !item.placedWith && switched.get(item.id) === false).map((item) => item.id) : []

  // With no `subscribe`, each layer keeps the build it is attached with.
  const scene = new Scene(null, { project: { id, dir, name }, load, builds: { of: goodBuild } })
  let feed: SceneFeed | undefined
  // Letting the scene go ends the wait for its items.
  const letGo = (): void => {
    feed?.dispose()
    scene.dispose()
  }
  const inTime = (): void => {
    if (signal.aborted) throw new Error(tooSlow(view))
  }
  try {
    inTime()
    signal.addEventListener('abort', letGo, { once: true })
    scene.resize(size.width, size.height)
    scene.setLayerKinds(layersNow())
    // Those the picture was asked with, and never the window's: what the person has cut or moved is their view's.
    if (staged) scene.setControls(staged.controls)
    else if (controls) scene.setControls(controlsAlone(controls))
    else if (apart.length > 0) {
      scene.setControls(Object.fromEntries(apart.map((one) => [one, { clip: null, offsets: { ...sceneControls.get(id, one).offsets }, hidden: [] }])))
    }
    if (exploded) scene.setItemMoves(explodeMoves(items, explode))
    feed = new SceneFeed(projectId, window.molda.scene, (next) => scene.setItems(next))
    // The main content, whatever the person's own view is switched to, unless one is asked for by name.
    if (alternate !== undefined && itemId !== null) feed.show({ [itemId]: alternate })
    feed.set(drawn)
    if (staged) {
      scene.select(staged.emphasis)
    } else if (!bare) {
      scene.select(selectionActions.get().refs)
      scene.setMarks(markActions.all())
    }
    await scene.settled()
    inTime()
    // A blank picture would say that there is nothing there.
    const { drawn: there, problems } = scene.status()
    if (there.length === 0) {
      const why =
        staged ? 'nothing in its stage can be drawn'
        : itemId !== null && problems.length > 0 ? notDrawn(problems[0]).replace(`${itemId}: `, '')
        : hidden.length > 0 && drawn.length === 0 ? 'every item in it is switched off'
        : 'nothing in it can be drawn'
      throw new Error(`${view} cannot be pictured: ${why}.`)
    }
    // Another build may have landed since main looked: the main content is not pictured as what was asked for.
    if (alternate !== undefined && !scene.alternates().some((one) => one.name === alternate)) {
      throw new Error(`${view} cannot be pictured: its build has no alternate ${JSON.stringify(alternate)} now.`)
    }
    // The person's Section, held within what this picture draws, with its faces worked out before it is read.
    const cut = cutState?.on ? cutOf(cutState, scene.sectionBars(cutState.axis, itemId === null ? 'item' : 'part')) : null
    if (cut) {
      scene.setSection(cut)
      await scene.sectionDrawn()
      inTime()
    }
    if (ref !== null) {
      if (!scene.draws(ref)) throw new Error(`${ref} cannot be framed in ${view}: nothing of it is drawn.`)
      void scene.frame(ref)
    } else if (camera !== null) {
      scene.setCamera({ ...camera, fov: FOV })
    }
    // Where each label is in the view, now that the camera is: a ref of which nothing is drawn has no place, so no label.
    const labels = (staged?.labels ?? []).flatMap(({ ref: at, text }) => {
      const point = scene.screenPoint(at)
      return point ? [{ text, ...point }] : []
    })
    // The specs read what a `look` drew: a picture the app takes for itself is none.
    if (!bare) notePicture(view, scene, staged ? labels.map(({ text }) => text) : undefined)
    // A picture the app takes for itself is small and of the items alone, and a staged one has no legends.
    const legends = bare || staged ? { shown: [], more: 0 } : scene.legends()
    const data = await read(scene, size, (on, width) => {
      drawLegends(on, legends, size.width, size.height, width / size.width)
      drawLabels(on, labels, width / size.width, size)
    })
    inTime()
    if (staged) return { data, mimeType: 'image/png', ...size, notDrawn: [...staged.notDrawn, ...problems.map(({ id, problem }) => ({ id, problem }))] }
    const followers = itemId === null ? drawn.flatMap((one) => (one.placedWith ? [one.id] : [])) : []
    /** The references the Assembly drew, which begin off: a picture the app takes for itself has none. */
    const references = itemId === null ? drawn.flatMap((one) => (one.reference && !one.placedWith ? [one.id] : [])) : []
    /** The alternate of the item the person has on screen, which a picture of the main content is not of. */
    const looking = itemId !== null && alternate === undefined && !bare ? alternates.onScreen(projectId, itemId) : null
    const tools = own ? toolsOf(of, cut, exploded ? explode : null, apart, (item) => scene.frameOf(item)) : null
    return {
      ...(looking !== null ? { looking } : {}),
      data, mimeType: 'image/png', ...size, notDrawn: problems.map(({ id, problem }) => ({ id, problem })),
      ...(followers.length ? { followers } : {}),
      ...(references.length ? { references } : {}),
      ...(hidden.length ? { hidden } : {}),
      ...(tools ? { tools } : {})
    }
  } finally {
    signal.removeEventListener('abort', letGo)
    letGo()
  }
}

/** What of the person's view tools a picture drew, and the sizes they took in the view; null for none of it. */
function toolsOf(
  of: string,
  cut: { axis: 'x' | 'y' | 'z'; at: number; flip: boolean; whole: readonly string[] } | null,
  explode: { way: PicturedTools['exploded'] } | null,
  apart: string[],
  frameOf: (item: string) => Frame | null
): PicturedTools | null {
  const project = store.getState().project
  const said = project
    ? sizes.of(project.id, of).sizes.flatMap((size) => {
        const sized = sizedOf(size, frameOf)
        return sized ? [sizeWords(size, sized)] : []
      })
    : []
  const tools: PicturedTools = {
    ...(cut ? { section: { axis: cut.axis, at: cut.at, flip: cut.flip, whole: [...cut.whole] } } : {}),
    ...(explode ? { exploded: explode.way } : {}),
    ...(apart.length ? { apart } : {}),
    ...(said.length ? { sizes: said } : {})
  }
  return Object.keys(tools).length > 0 ? tools : null
}
