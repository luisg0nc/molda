// The example toolkit's side in the app's window: its views in plain DOM (a note's text, with the marks on its lines, a note's staged Assembly and a tally's sum), its one panel, three scene tools, and a layer over its notes in the scene. A toolkit may bring any framework,
// bundled in. It imports the SDK's types only: all it reaches the app through is the host `activate` is handed.

import type { BuildState, Mark, SceneControls, Stage, StageCamera } from '@molda/sdk'
import type { SceneToolOffer, SceneToolState, UiHost } from '@molda/sdk/ui'
// three.js is not bundled (`build.mjs`): in the app's window these bare names are the app's own copy of it.
import * as THREE from 'three'
import { ConvexHull } from 'three/addons/math/ConvexHull.js'

/**
 * The line a mark of this view is on, counted from 1: what the view keeps in the anchor's `data`, which only it reads.
 * Null for a mark that is not one of a line of it.
 */
function lineOf({ anchor, status }: Mark, view: string): number | null {
  if (status === 'resolved' || anchor.in !== 'view' || anchor.view !== view) return null
  const line = (anchor.data as { line?: unknown } | null)?.line
  return typeof line === 'number' && Number.isInteger(line) && line >= 1 ? line : null
}

/** The pins a line of this view has, as the words that follow it. */
const pinsOn = (marks: Mark[], view: string, line: number): string =>
  marks.filter((mark) => lineOf(mark, view) === line).map((mark) => `  ● #${mark.id}`).join('')

/**
 * How the Frame size tool stands for a note, by what the note says of itself: a note with `[plain]` in it has no frame
 * size to choose, so the tool is not drawn for it; one with `[locked]` shows it dimmed, with the reason. Any other has
 * the tool as it is defined.
 */
export function offerOfNote(text: string): SceneToolOffer | null {
  if (text.includes('[locked]')) return { off: 'This note is locked.' }
  if (text.includes('[plain]')) return { shown: false }
  return null
}

/** A note's lines, each with its end. */
const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

// How the view and the panel look: with MOLDA's tokens alone (the SDK's `THEME_TOKENS`), so they follow the theme
// with no code. The window loads no stylesheet file of a toolkit's, so each mount brings its rules in a `<style>`
// element. A toolkit's class names begin with its id, and so would a custom property of its own: `--example-`.
const VIEW_CSS = `
.example-select {
  padding: 4px 12px;
  border: 1px solid var(--line-2);
  border-radius: var(--radius-control);
  background: var(--raised);
  color: var(--ink);
  font-family: var(--font-ui);
  cursor: pointer;
}
.example-note {
  margin: 8px 0 0;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--raised);
  color: var(--ink);
  font-family: var(--font-mono);
  white-space: pre-wrap;
}
`
const PANEL_CSS = `
.example-lines {
  margin: 0;
  color: var(--ink-2);
  font-family: var(--font-ui);
}
.example-title {
  margin: 0;
  color: var(--ink-2);
  font-family: var(--font-ui);
}
.example-title-label {
  display: grid;
  gap: 4px;
  margin-bottom: 6px;
}
`
const TALLY_CSS = `
.example-tally {
  margin: 8px 0 0;
  padding: 0 0 0 20px;
  color: var(--ink);
  font-family: var(--font-ui);
}
.example-tally-empty {
  margin: 8px 0 0;
  color: var(--ink-2);
  font-family: var(--font-ui);
}
.example-tally-failed {
  margin: 8px 0 0;
  color: var(--fail);
  font-family: var(--font-ui);
}
`
// The stage view's: its element is filled by the staged Assembly, and the button and the camera's words lie over its
// corner. The class names begin with the toolkit's id, as the others do.
const STAGE_CSS = `
.example-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 240px;
}
.example-stage-view {
  position: absolute;
  inset: 0;
}
.example-stage-bar {
  position: absolute;
  top: 8px;
  left: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-2);
  font-family: var(--font-mono);
}
.example-stage-words {
  margin: 0;
  color: var(--ink-2);
  font-family: var(--font-ui);
}
`
const CARD_CSS = `
.example-card {
  margin: 0;
  color: var(--ink);
  font-family: var(--font-ui);
}
`

function styleOf(el: HTMLElement, rules: string): HTMLStyleElement {
  const style = el.ownerDocument.createElement('style')
  style.textContent = rules
  return style
}

/** A picture of a note's text, as many lines of it as are asked: all of them, or `lines` from the top. */
async function pictureOfNote(text: string, lines: number | undefined, { width, height }: { width: number; height: number }, pins: (line: number) => string) {
  const size = Math.round(width / 50)
  // A canvas knows no `var()`: it is given each token's value, read from the root as it is now, in the theme on show.
  const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const font = `${size}px ${token('--font-mono')}`
  // Words drawn before their face has come are drawn in another, and stay so. A face that nothing on the page has used
  // is not on its way until it is asked for.
  await document.fonts.load(font, text)
  await document.fonts.ready
  // Drawn on a canvas of its own, so the view need not be on the screen.
  const canvas = new OffscreenCanvas(width, height)
  const on = canvas.getContext('2d')!
  on.fillStyle = token('--raised')
  on.fillRect(0, 0, width, height)
  on.fillStyle = token('--ink')
  on.font = font
  on.textBaseline = 'top'
  const shown = text.replace(/\n$/, '').split('\n').slice(0, lines)
  shown.forEach((line, i) => on.fillText(line + pins(i + 1), size, size + i * size * 1.5))
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return { data: new Uint8Array(await blob.arrayBuffer()), mimeType: 'image/png' as const, width, height }
}

/**
 * The stage this toolkit's note stands in: the Assembly with all of the project's items, and this note lifted 30 mm,
 * drawn in the host's highlight, with its `hole` node not drawn and its name over it. A stage is plain JSON: the host
 * draws it, and the toolkit is handed no three.js object of the scene. The export on the main side stages the same.
 */
const stageOf = (note: string, items: string[]): Stage => ({
  items,
  moves: { [note]: [0, 0, 30] },
  emphasis: [note],
  hidden: [`${note}/hole`],
  labels: [{ ref: note, text: note }]
})

/** Where "From above" puts the camera: over the lifted note, looking straight down at it. Millimetres, Z up. */
const FROM_ABOVE: StageCamera = { position: [30, 0, 400], target: [30, 0, 0] }

export function activate(host: UiHost): void {
  // For MOLDA's own tests, and no part of a toolkit of yours: only a window under test has this hook. It hands them
  // what the toolkit's own import of three.js gave it, beside the host's.
  const probes = (globalThis as { __moldaTest?: { probes: Record<string, unknown> } }).__moldaTest?.probes
  if (probes) {
    probes.three = { Group: THREE.Group, hostGroup: host.scene.three.Group, Vector3: THREE.Vector3, ConvexHull }
    probes.attached = []
  }

  // The manifest lists the view: a note's `text`.
  host.views.register('note', 'text', {
    mount(el, ctx) {
      const select = el.ownerDocument.createElement('button')
      select.type = 'button'
      select.textContent = 'Select the title'
      select.className = 'example-select'
      select.onclick = () => host.selection.set([`${ctx.item.id}/title`])

      const text = el.ownerDocument.createElement('pre')
      text.className = 'example-note'
      el.replaceChildren(styleOf(el, VIEW_CSS), select, text)

      /** The note's lines, each with its end; null until they are read. */
      let lines: string[] | null = null
      const view = `${ctx.item.id}/text`

      // The view draws its own marks: a pin on a line, by its number. With the pin tool, a click on a line is a new one.
      const draw = (): void => {
        if (!lines) return
        const marks = host.marks.list(ctx.item.id)
        text.replaceChildren(
          ...lines.map((words, at) => {
            const line = el.ownerDocument.createElement('span')
            const pins = pinsOn(marks, view, at + 1)
            line.textContent = words.replace(/\n?$/, (end) => pins + end)
            line.onclick = () => {
              if (ctx.tool.get() !== 'pin') return
              host.marks
                .add({ item: ctx.item.id, anchor: { in: 'view', view, data: { line: at + 1 } }, note: '' })
                .catch((e: unknown) => console.warn(`example: no pin on line ${at + 1}: ${e instanceof Error ? e.message : String(e)}`))
            }
            return line
          })
        )
      }
      const off = host.marks.on(draw)

      // The window reads no file of a project's items: the toolkit's main side does, and is asked.
      let mounted = true
      host.call<{ text: string }>('read', { item: ctx.item.id }).then(
        (note) => {
          if (!mounted) return
          lines = linesOf(note.text)
          draw()
        },
        (e: unknown) => {
          if (mounted) text.textContent = e instanceof Error ? e.message : String(e)
        }
      )

      return () => {
        mounted = false
        off()
        el.replaceChildren()
      }
    },
    // What `look` is given of this view. The options are as the main side's shape has read them.
    async capture(options, size, ctx) {
      const note = await host.call<{ text: string }>('read', { item: ctx.item.id })
      const marks = host.marks.list(ctx.item.id)
      return pictureOfNote(note.text, options.lines as number | undefined, size, (line) => pinsOn(marks, `${ctx.item.id}/text`, line))
    }
  })

  // The second view the manifest lists: a note's `stage`, the Assembly drawn by the app in this view's element, with
  // the note lifted. `host.scene.stage` is there from SDK 1.4: a toolkit that also runs on an older MOLDA checks that
  // it is, as this does. (The example itself comes with the MOLDA it runs in.)
  host.views.register('note', 'stage', {
    mount(el, ctx) {
      if (typeof host.scene.stage !== 'function') {
        const words = el.ownerDocument.createElement('p')
        words.className = 'example-stage-words'
        words.textContent = 'This MOLDA cannot stage the Assembly.'
        el.replaceChildren(words)
        return () => el.replaceChildren()
      }

      // The app draws into an element of the toolkit's own, which it sizes: the staged view fills it.
      const root = el.ownerDocument.createElement('div')
      root.className = 'example-stage'
      const drawn = el.ownerDocument.createElement('div')
      drawn.className = 'example-stage-view'

      // The project's items are read as the view is mounted: a stage names the items it draws.
      const view = host.scene.stage(
        drawn,
        stageOf(
          ctx.item.id,
          host.items.list().map((item) => item.id)
        )
      )

      // `camera.set` moves the camera as the person's turn does, and `camera.on` hears both. Both are plain JSON.
      const above = el.ownerDocument.createElement('button')
      above.type = 'button'
      above.textContent = 'From above'
      above.className = 'molda-button example-from-above'
      above.onclick = () => view.camera.set(FROM_ABOVE)
      const where = el.ownerDocument.createElement('output')
      where.className = 'example-camera'
      const offCamera = view.camera.on(({ position }) => {
        where.textContent = position.map((mm) => Math.round(mm)).join(', ')
      })
      const bar = el.ownerDocument.createElement('div')
      bar.className = 'example-stage-bar'
      bar.append(above, where)
      root.append(drawn, bar)
      el.replaceChildren(styleOf(el, STAGE_CSS), root)

      // The view is the toolkit's to dispose (the host allows 4 live ones to a toolkit).
      return () => {
        offCamera()
        view.dispose()
        el.replaceChildren()
      }
    }
  })

  // A tally's `sum`: what the items it reads need, added up as its last good build made them (SDK 1.4). A tally draws
  // nothing in 3D, so this is its one view.
  host.views.register('tally', 'sum', {
    mount(el, ctx) {
      const doc = el.ownerDocument
      const said = doc.createElement('p')
      said.className = 'example-tally-empty'
      const list = doc.createElement('ul')
      list.className = 'example-tally'
      const failed = doc.createElement('p')
      failed.className = 'example-tally-failed'
      failed.hidden = true
      el.replaceChildren(styleOf(el, TALLY_CSS), said, list, failed)

      let mounted = true
      const draw = (lines: Array<{ count: number; name: string; for: string[] }>): void => {
        said.hidden = lines.length > 0
        said.textContent = lines.length > 0 ? '' : 'Nothing is needed yet.'
        list.replaceChildren(
          ...lines.map((one) => {
            const row = doc.createElement('li')
            row.textContent = `${one.count} ${one.name} (for ${one.for.join(', ')})`
            return row
          })
        )
      }
      const load = (): void => {
        host.call<{ lines: Array<{ count: number; name: string; for: string[] }> }>('tally', { item: ctx.item.id }).then(
          (answer) => {
            if (mounted) draw(answer.lines)
          },
          (e: unknown) => {
            if (!mounted) return
            list.replaceChildren()
            said.hidden = false
            said.textContent = e instanceof Error ? e.message : String(e)
          }
        )
      }
      load()

      // Asked again when a new good build lands. The first word is how the builds stand now, which `load` has read.
      let seen: number | null | undefined
      const off = host.builds.on(ctx.item.id, (state: BuildState) => {
        // While the newest build has failed (SDK 1.4), the sum is an older build's, or there is none.
        failed.hidden = !state.failed
        failed.textContent = state.failed ? `Build ${state.failed.number} failed: ${state.failed.verdict}` : ''
        const first = seen === undefined
        if (state.status !== 'ok' || state.number === seen) return
        seen = state.number
        if (!first) load()
      })
      return () => {
        mounted = false
        off()
        el.replaceChildren()
      }
    }
  })

  // Tools for the bar on a note's view, in the order the bar has them: one of each type. The manifest does not list
  // them. Each keeps a state for each note, which `tools.state` reads, sets and hears.
  const { tools } = host.scene

  // A hold: while it is held, a click on a note selects nothing, and its layer follows what is pointed at.
  /** By note, what the pointer was last on while Point was held. */
  const pointed = new Map<string, string>()
  const pointing = new Set<() => void>()
  const pointAt = (item: string, ref: string | null): void => {
    if ((pointed.get(item) ?? null) === ref) return
    if (ref === null) pointed.delete(item)
    else pointed.set(item, ref)
    for (const draw of pointing) draw()
  }
  tools.register('note', {
    id: 'point',
    name: 'Point',
    // A file of the toolkit's folder. `build.mjs` puts the icons in `dist/`, so that a packed toolkit has them.
    icon: 'dist/icons/point.svg',
    key: 't',
    type: 'hold',
    // A card stands by the bar while its tool is active. It mounts as a panel does.
    card: {
      mount(el, ctx) {
        const words = el.ownerDocument.createElement('p')
        words.className = 'example-card'
        const draw = (): void => {
          words.textContent = pointed.get(ctx.item.id) ?? 'Point at the note.'
        }
        pointing.add(draw)
        draw()
        el.replaceChildren(styleOf(el, CARD_CSS), words)
        return () => {
          pointing.delete(draw)
          el.replaceChildren()
        }
      }
    },
    // Heard whoever let go: the person, by a press, the key or Escape, or MOLDA.
    changed(state, { item }) {
      if (!state.active) pointAt(item.id, null)
    }
  })

  // A switch: a frame round the note, which the layer draws.
  tools.register('note', {
    id: 'frame',
    name: 'Frame',
    icon: 'dist/icons/frame.svg',
    type: 'switch',
    // Told for the item it is turned for, wherever it was turned: the bar, the panel, or its row in the Assembly's list,
    // where no card is mounted and the note may not be the one in hand. The line is what a spec reads.
    changed(state, { item }) {
      console.info(`example: frame ${item.id} ${state.active ? 'on' : 'off'}`)
    },
    card: {
      mount(el, ctx) {
        const words = el.ownerDocument.createElement('p')
        words.className = 'example-card'
        const size = tools.state(ctx.item.id, 'size')
        const say = ({ choice }: SceneToolState): void => {
          words.textContent = `A ${choice} frame.`
        }
        say(size.get())
        const off = size.on(say)
        el.replaceChildren(styleOf(el, CARD_CSS), words)
        return () => {
          off()
          el.replaceChildren()
        }
      }
    }
  })

  // A choice: how large that frame is. It is never active, and has no card.
  tools.register('note', {
    id: 'size',
    name: 'Frame size',
    icon: 'dist/icons/size.svg',
    type: 'choice',
    options: [
      { id: 'small', name: 'Small' },
      { id: 'large', name: 'Large' }
    ]
  })

  // A panel stands beside the item's view, whichever is on show. The manifest lists it as it does a view.
  host.panels.register('note', 'lines', {
    mount(el, ctx) {
      const words = el.ownerDocument.createElement('p')
      words.className = 'example-lines'
      // A toolkit turns its own switch with `set`, and the bar shows it.
      const framed = tools.state(ctx.item.id, 'frame')
      const turn = el.ownerDocument.createElement('button')
      turn.type = 'button'
      turn.textContent = 'Frame the note'
      turn.className = 'molda-button'
      const pressed = ({ active }: SceneToolState): void => turn.setAttribute('aria-pressed', String(active))
      pressed(framed.get())
      const offFrame = framed.on(pressed)
      turn.onclick = () => framed.set({ active: !framed.get().active })
      // And an alternate of the note's build, the title laid apart, which the note's 3D view then draws in its place.
      const lay = el.ownerDocument.createElement('button')
      lay.type = 'button'
      lay.textContent = 'Title apart'
      lay.className = 'molda-button'
      const laid = (name: string | null): void => lay.setAttribute('aria-pressed', String(name === 'apart'))
      laid(host.scene.alternates.get(ctx.item.id))
      // The app goes back to the main content by itself too, as when a build has no such alternate.
      const offAlternate = host.scene.alternates.on(ctx.item.id, laid)
      lay.onclick = () => {
        try {
          host.scene.alternates.show(ctx.item.id, host.scene.alternates.get(ctx.item.id) === 'apart' ? null : 'apart')
        } catch (e) {
          console.warn(`example: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // And a line for the chat's box, put there by the press itself: the host refuses it from a timer or an awaited call.
      const ask = el.ownerDocument.createElement('button')
      ask.type = 'button'
      ask.textContent = 'Ask about the note'
      ask.className = 'molda-button'
      ask.onclick = () => {
        try {
          host.chat.insert(`What is in the note ${ctx.item.id}? `)
        } catch (e) {
          console.warn(`example: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      // And the note's title, which the person sets here without asking Claude: the app writes note.md for them (SDK 1.3).
      // The field shows the title as it stands, and only the press of "Set title" writes, over the text that was read.
      const titled = el.ownerDocument.createElement('form')
      titled.className = 'example-title'
      titled.hidden = true
      const label = el.ownerDocument.createElement('label')
      label.className = 'example-title-label'
      label.textContent = 'Title'
      const field = el.ownerDocument.createElement('input')
      field.className = 'molda-field'
      field.maxLength = 120
      label.append(field)
      const set = el.ownerDocument.createElement('button')
      set.type = 'submit'
      set.textContent = 'Set title'
      set.className = 'molda-button'
      const told = el.ownerDocument.createElement('p')
      told.setAttribute('role', 'status')
      titled.append(label, set, told)
      /** The SHA-256 of note.md as the panel last read it, which a change is made over. */
      let was: string | null = null
      titled.onsubmit = (e) => {
        e.preventDefault()
        if (was === null) return
        // Called in the press itself, before any await: the app honours the change only from there.
        host.call<{ sha256: string }>('retitle', { item: ctx.item.id, title: field.value, was }).then(
          (written) => {
            was = written.sha256
            if (mounted) told.textContent = 'Set. The note builds again.'
          },
          (e: unknown) => {
            if (mounted) told.textContent = e instanceof Error ? e.message : String(e)
            read()
          }
        )
      }
      el.replaceChildren(styleOf(el, PANEL_CSS), words, turn, lay, ask, titled)
      let mounted = true
      type Note = { text: string; sha256?: string }
      const showTitle = (note: Note): void => {
        if (!mounted) return
        // An app before SDK 1.3 answers no hash: there the title is Claude's to set, and the field is not shown.
        titled.hidden = note.sha256 === undefined
        was = note.sha256 ?? null
        field.value = /^# +(.*\S)/m.exec(note.text)?.[1] ?? ''
      }
      const read = (): void => void host.call<Note>('read', { item: ctx.item.id }).then(showTitle, () => {})
      host.call<Note>('read', { item: ctx.item.id }).then(
        (note) => {
          const count = linesOf(note.text).length
          if (mounted) words.textContent = `${count} ${count === 1 ? 'line' : 'lines'}`
          showTitle(note)
          // What the note says of itself decides how its Frame size stands: a toolkit says how a tool stands for one item.
          try {
            tools.state(ctx.item.id, 'size').offer(offerOfNote(note.text))
          } catch (e) {
            console.warn(`example: ${e instanceof Error ? e.message : String(e)}`)
          }
        },
        (e: unknown) => {
          if (mounted) words.textContent = e instanceof Error ? e.message : String(e)
        }
      )
      return () => {
        mounted = false
        offFrame()
        offAlternate()
        el.replaceChildren()
      }
    }
  })

  // A layer: drawn over every note in every scene that draws it, with the app's own three.js. What it adds to
  // `layer.group`, in the item's frame, is its own to change and to free.
  const { three } = host.scene
  host.scene.layers.register('note', {
    attach(layer, { item, controls, alternate }) {
      // Also for MOLDA's own tests: what each scene told the layer it draws.
      ;(probes?.attached as string[] | undefined)?.push(`${item.id} ${alternate}`)

      // A square on the plane that cuts the note, where a toolkit's own drawing of a cut face would be. A layer is not
      // cut by the plane, and draws from the controls of its context alone: those of the scene it is in, which for a
      // picture are not the window's.
      const square = new three.PlaneGeometry(12, 12)
      const bright = new three.MeshBasicMaterial({ color: 0x00ffff, side: three.DoubleSide })
      const face = new three.Mesh(square, bright)
      const lieOn = ({ clip }: SceneControls): void => {
        face.visible = clip !== null
        if (!clip) return
        face.position.set(...clip.at)
        face.quaternion.setFromUnitVectors(new three.Vector3(0, 0, 1), new three.Vector3(...clip.normal).normalize())
      }
      lieOn(controls.get())
      const offControls = controls.on((next) => {
        lieOn(next)
        layer.redraw()
      })

      // A ring over the note, while its title is selected.
      const shape = new three.RingGeometry(23, 26, 64)
      const paint = new three.MeshBasicMaterial({ color: 0xd9822b, side: three.DoubleSide })
      const ring = new three.Mesh(shape, paint)
      ring.position.set(0, 0, 8)
      // On an alternate there is none: the ring lies where the title is in the main content.
      const follow = (refs: string[]): void => {
        ring.visible = alternate === null && refs.includes(`${item.id}/title`)
      }
      follow(host.selection.get().refs)
      layer.group.add(ring)
      layer.group.add(face)

      // The tools' part of the layer: a square frame while the switch is on, as large as the choice says. And while
      // Point is held, which the layer asks of its state, it follows what the pointer is on.
      const edge = new three.RingGeometry(34, 35.5, 4, 1, Math.PI / 4)
      const ink = new three.MeshBasicMaterial({ color: 0x2f6f4e, side: three.DoubleSide })
      const around = new three.Mesh(edge, ink)
      around.position.set(0, 0, 6)
      const framed = host.scene.tools.state(item.id, 'frame')
      const sized = host.scene.tools.state(item.id, 'size')
      const frame = (): void => {
        around.visible = framed.get().active
        const scale = sized.get().choice === 'large' ? 1.4 : 1
        around.scale.set(scale, scale, 1)
      }
      frame()
      layer.group.add(around)
      const redrawn = (): void => {
        frame()
        layer.redraw()
      }
      const offTools = [framed.on(redrawn), sized.on(redrawn)]
      const point = host.scene.tools.state(item.id, 'point')
      const offPointer = layer.onPointer((e) => {
        if (e.type === 'move' && e.ref !== null && point.get().active) pointAt(item.id, e.ref)
      })

      const off = host.selection.on((selection) => {
        follow(selection.refs)
        // Nothing is drawn unless something asks for it.
        layer.redraw()
      })
      return () => {
        off()
        offControls()
        offPointer()
        for (const stop of offTools) stop()
        layer.group.remove(around)
        edge.dispose()
        ink.dispose()
        layer.group.remove(ring)
        layer.group.remove(face)
        shape.dispose()
        paint.dispose()
        square.dispose()
        bright.dispose()
      }
    }
  })
}
