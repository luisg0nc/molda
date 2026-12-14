// The window side of the contract, `@molda/sdk/ui`. A toolkit's UI module exports what ToolkitUi has, and `activate`
// is handed one UiHost: all it reaches the app through. Types, but for `THEME_TOKENS` and `KIT_CLASSES`. They need the
// DOM's types and three.js's, which the rest of the SDK does not.
//
// The module runs in the window under its content security policy: it cannot reach the network or load a stylesheet
// file of its own, and inline styles and `<style>` elements work. The host shares no framework with it. `three` and
// `three/addons/<path>.js` are the two names it may import and leave out of its bundle: both are the host's own copy of
// three.js, at `THREE_VERSION`, and no other name of three.js resolves.

import type * as THREE from 'three'
import type { BriefEntry, BuildProblem, BuildState, ItemInfo, Mark, MarkAnchor, Picture, ProjectRef, Ref, SceneControls, Selection, Stage, StageCamera, Vec3 } from './common'

export type { Picture } from './common'

/**
 * The CSS custom properties of MOLDA's look that a toolkit's UI may use, with `var(--name)` or, for a canvas,
 * `getComputedStyle(document.documentElement)`. A change of theme is heard with
 * `matchMedia('(prefers-color-scheme: dark)')`, which follows MOLDA's setting. Each is there in both themes, and its
 * value may change in any version, so a toolkit reads it and keeps no copy.
 *
 * - `--surface` is a surface of the window, `--raised` what is raised from one, such as a card, and `--sunk` what is
 *   sunk into one.
 * - `--ink`, `--ink-2` and `--muted` are text: the main one, a second one and a quieter one. `--ok`, `--warn` and
 *   `--fail` are states, as text. These six read at a contrast of at least 4.5:1 on `--surface` and `--raised`.
 * - `--line` and `--line-2` are borders and rules, the second the stronger.
 * - `--accent` is for what needs the person, `--accent-soft` a wash of it: both are fills, never text or a thin line.
 *   `--on-accent` reads on `--accent`; on `--accent-soft`, text is `--ink` or `--ink-2`.
 * - `--font-ui` is the face of the interface and `--font-mono` that of refs and code. `--font-name` is the condensed
 *   face of names and headings, promised since 1.4.
 * - `--radius` is the corners of a card, `--radius-control` those of a field or another control.
 *
 * Nothing else of the window's styles is promised but `KIT_CLASSES`. A toolkit sets none of these, on `:root` or on an
 * element of its own; its own properties start with `--<toolkit id>-`.
 */
export const THEME_TOKENS = [
  // Surfaces.
  '--surface',
  '--raised',
  '--sunk',
  // Text.
  '--ink',
  '--ink-2',
  '--muted',
  // Lines.
  '--line',
  '--line-2',
  // Fills, and the text on the accent.
  '--accent',
  '--accent-soft',
  '--on-accent',
  // States, as text.
  '--ok',
  '--warn',
  '--fail',
  // Faces: names and headings, the interface, and code.
  '--font-name',
  '--font-ui',
  '--font-mono',
  // Corners, of a card and of a field.
  '--radius',
  '--radius-control'
] as const

/** One of `THEME_TOKENS`. */
export type ThemeToken = (typeof THEME_TOKENS)[number]

/**
 * The classes of MOLDA's kit that a toolkit's UI may put on plain elements, and nothing else of the window's CSS.
 * `molda-button` goes on a `button`, which it draws as a line: for the plain case a toolkit writes it alone. Beside
 * it, on the same element, `molda-button-ink` is an ink fill and `molda-button-quiet` no frame until the pointer is
 * over it. `molda-button-line` asks by name for the line that the plain button already draws, so the plain case does
 * not need it.
 * `molda-field` goes on an `input`, a `select` or a `textarea`, and `molda-field-label` on the `label` around one, with
 * the field's name above it. How each looks may change in any version.
 *
 * What an element is doing is read from the element, never from another class: `:disabled`, `:focus-visible`,
 * `aria-pressed="true"` on a toggle button and `aria-invalid` on a field. A toolkit defines no class that starts with
 * `molda-`: its own start with `<toolkit id>-`.
 */
export const KIT_CLASSES = [
  'molda-button',
  'molda-button-ink',
  'molda-button-line',
  'molda-button-quiet',
  'molda-field',
  'molda-field-label'
] as const

/** One of `KIT_CLASSES`. */
export type KitClass = (typeof KIT_CLASSES)[number]

/** What a view or a panel is told about where it is drawn. */
export interface ViewContext {
  project: ProjectRef
  item: Omit<ItemInfo, 'dir'>
  /** The marking tool the person holds: with 'pin', a click in the view is a new mark (`host.marks.add`). */
  tool: {
    get(): 'none' | 'pin'
    /** Calls `fn` at each change. The host stops it at the unmount, if what is returned has not. */
    on(fn: (tool: 'none' | 'pin') => void): () => void
  }
  /**
   * Called when `show` passes a place of this view: the `at` of a build's or a job's problem (`BuildProblem`). A place
   * shown before the view was mounted, or before it listened, is passed as it listens, for as long as the person
   * stays on what was shown. `data` is the toolkit's own anchor, passed back as it was given (as JSON carries it):
   * check it before trusting it, since one written by an older version of the toolkit may come back. It is for views:
   * it is never called for a panel, which can read the selection, nor in Compare, nor for a view mounted only to be
   * pictured. Returns what stops it; the host stops it at the unmount too.
   */
  onShow(fn: (data: unknown) => void): () => void
  /**
   * The build to draw: outside Compare the newest good one whose folder is there, and null if there is none; in
   * Compare the side's own. A view reaches its files only through `UiHost.builds.url`. The folder may be pruned while
   * the view is open, so a load may fail.
   */
  build: { number: number } | null
  /** Called by the host when the build to draw changes; never in Compare. Returns what stops it; the host stops it at the unmount too. */
  onBuild(fn: (b: { number: number } | null) => void): () => void
  /**
   * Null outside Compare. In it: which side this is, the number of the build on the other side, and the `data` of the
   * kind's `diff` (`KindDef.diff`), null for none; each mount has its own copy. A view that ignores it draws its
   * build.
   */
  compare: { side: 'from' | 'to'; other: number; data: unknown } | null
}

/** One way of looking at an item, shown as a tab of the item's page. */
export interface ViewDef {
  /**
   * Draws into `el`, which the host owns and sizes, and may resize while the view is mounted; answers the unmount.
   * The unmount stops what the view listens to through any `on` of the `UiHost`, wherever on it that `on` is: the host
   * does not stop those at an unmount, and one left runs until the toolkit is released. What the view listens to through
   * its `ctx` (`tool.on`, `onShow`, `onBuild`) the host stops at the unmount, if the view has not. A throw puts words
   * with the reason in the view's place.
   */
  mount(el: HTMLElement, ctx: ViewContext): () => void
  /**
   * A picture of the view as a PNG of exactly this size, 8 MB at most, for the agent's `look`; a view without it cannot
   * be pictured. `options` fit the shape main registered (`MainHost.views.captureOptions`), defaults filled in, and are
   * `{}` where it registered none. A view that is not on screen is mounted off screen first and unmounted after, and
   * the host does not wait for what `mount` started: `capture` gets what it needs itself. The whole `look` has 15 s.
   */
  capture?(options: Record<string, unknown>, size: { width: number; height: number }, ctx: ViewContext): Promise<Picture>
}

/** The line from the eye through the pointer, in the item's frame. */
export interface LayerRay {
  origin: Vec3
  /** Of length 1. */
  direction: Vec3
}

/**
 * What a layer hears of the pointer over its item or over one of its targets. As the pointer leaves them or the view,
 * it hears one `move` with `ref` and `point` null, and an item that was pressed hears the release, with both null when
 * that is off it. Layers are not picked: `ref` and `point` are never of what a layer draws. A 'down' on a target may
 * be captured. Every capture ends with one 'up' or one 'cancel': the person pressed Escape, the pointer was lost, or
 * the layer is about to be detached. A 'cancel' has `ref`, `point` and `target` null, and the last ray there was.
 */
export type LayerPointer = {
  ref: Ref | null
  /** In the item's frame. */
  point: Vec3 | null
  /**
   * The object of this layer's `targets` that the pointer is on now; null for none, and in a 'cancel' and in a press by
   * any button but the first. Of the targets of all the layers of one item that the pointer is on, only the nearest is
   * given, to its own layer: the others have null.
   */
  target: THREE.Object3D | null
  ray: LayerRay
} & (
  | {
      type: 'down'
      /**
       * Gives this layer every move and the up until the button is let go, off the item and its meshes too, while the
       * host holds the camera still, and no other layer hears the pointer. Call it in the listener that is handed this
       * event: later it throws. It throws too where this event's `target` is null.
       */
      capture(): void
    }
  | { type: 'move' | 'up' | 'cancel' }
)

/** What a toolkit draws over one item in one scene. */
export interface Layer {
  /** In the item's frame. Only what the toolkit adds here is its own. */
  readonly group: THREE.Group
  /** Calls `fn` with what the layer hears of the pointer (`LayerPointer`). Returns what stops it. */
  onPointer(fn: (e: LayerPointer) => void): () => void
  /**
   * The objects of `group` that the pointer can hit, such as the handle of something the layer draws
   * (`LayerPointer.target`). A target is hit with all that is in it, by each object's `raycast`, while it and all above
   * it up to the group are in the group and visible, whatever is in front of it; it may reach past its item. Of one
   * target inside another, the inner one is hit. A press that began on one is no click, captured or not: it selects
   * nothing and places no pin; uncaptured, a drag from it still moves the camera. A handle cannot be reached by
   * keyboard: a layer with one must offer the same change by a field of a panel.
   */
  readonly targets: {
    add(object: THREE.Object3D): void
    remove(object: THREE.Object3D): void
  }
  /** Draws the scene again. Nothing is drawn unless something changed, so a layer calls it after it changes its own. */
  redraw(): void
}

/** What a layer is told of where it is attached: one item, in one scene. */
export interface LayerContext {
  project: ProjectRef
  item: Omit<ItemInfo, 'dir'>
  /**
   * What that scene does to this item's content (`SceneControls`). A layer draws from these alone, never from
   * `UiHost.scene.controls`, which is the window's and not that of the scene a picture is drawn in. In a scene of the
   * window they are the window's, as they change. In a picture's scene `get` always answers what the picture was asked
   * with, and `on` never calls.
   */
  controls: {
    /** This item's, whole: each field is there, with nothing cut, moved or hidden where the scene says nothing. */
    get(): SceneControls
    /** Calls `fn` with them each time they change, while the layer is attached. Returns what stops it. */
    on(fn: (controls: SceneControls) => void): () => void
  }
  /**
   * What this scene draws of this item: the name of an alternate (`Alternate`), or null for the main content. Only the
   * item's own 3D view and a picture of an alternate have a name here. It never changes while the layer is attached,
   * and there is nothing to listen to: when a scene goes between the main content and an alternate, or between two
   * alternates, the host detaches the item's layers and attaches them again.
   */
  alternate: string | null
  /**
   * The build of this item to draw, as a view is told it (`ViewContext.build`): the newest good one, and in a scene of
   * Compare the one of its side. A layer reaches its files through `UiHost.builds.url`. In a picture's scene it is the
   * newest good build as the layer was attached.
   */
  build: ViewContext['build']
  /**
   * Called by the host when the build to draw changes, while the layer is attached (`ViewContext.onBuild`). In a scene
   * of Compare and in a picture's it never calls. Returns what stops it.
   */
  onBuild: ViewContext['onBuild']
}

/**
 * How a scene tool stands for one item. `active` is held for a 'hold' and on for a 'switch', and always false for a
 * 'choice'. `choice` is the id of the option taken, which a choice has and no other tool does. Until one is taken, a
 * choice's `choice` is the first option offered for the item (`SceneToolOffer`, else the definition's). For an item the
 * tool has no options for, `get` answers no `choice`.
 */
export interface SceneToolState {
  active: boolean
  choice?: string
}

/**
 * What a toolkit says of one of its tools for one item, in place of what the tool's definition says
 * (`state(...).offer`). It is the toolkit's say and not the person's, so it is no part of `SceneToolState`. The host
 * keeps it in the window for the run, in no file. Each field is optional, and `{}` is the same as `null`: the definition back.
 */
export interface SceneToolOffer {
  /** `false`: the tool is not drawn for this item, and its key does nothing. There is no `true`: a tool is shown unless an offer says it is not. */
  shown?: false
  /**
   * The tool is drawn dimmed, cannot be pressed and its key does nothing, and these words say why, as its tooltip and its
   * accessible description: 1 to 120 characters on one line, for a person to read. It has no effect with `shown: false`.
   */
  off?: string
  /** Of a choice alone: this item's options in place of the definition's, 2 to 12, written as `SceneToolDef.options` are. An offer of fewer than 2 throws. */
  options?: Array<{ id: string; name: string }>
}

/**
 * A tool of a toolkit's for the person to use on its items of one kind, in the bar the host draws on a view
 * (`UiHost.scene.tools`). Where that bar shows is the host's and no promise. Today it is in an item's views that the
 * host draws as a scene, and in the Assembly for the selected item when exactly one is selected; not in Compare, not in
 * a picture and not in a view a toolkit draws itself. Tools show only while the item has content drawn. Their order is
 * the host's tools, then the item's toolkit's in the order registered.
 *
 * A 'hold' is a tool the person holds, as they hold the host's pin: the window holds one tool at a time. While a
 * toolkit's is held, a click on a scene's content selects nothing and places no pin; a drag still moves the camera
 * unless a layer captured the press, and a layer hears the pointer as ever, and asks `state` whether its tool is held.
 * Escape lets go first, and only then does what it would have done. The host lets go too when the person takes up
 * another tool, when the item they are on changes (in the Assembly, the selected one), when the item's content is
 * drawn no more, and when the item comes to be drawn as an alternate (`UiHost.scene.alternates`). A 'switch' is on or
 * off, and a 'choice' is one of its options.
 *
 * The host may show a switch, and turn it, for an item the person is not on (today: its row in the Assembly's list of
 * parts), so `changed` and `on` act for the item they are told, and do not count on the tool's card being mounted or
 * the item being in hand. A hold and a choice are only ever changed by the person for the item they are on; such a row
 * shows switches alone, never a hold or a choice, respects an offer (`SceneToolOffer`), and shows no card.
 */
export interface SceneToolDef {
  /** Written as a panel's id is (`ToolkitManifest.panels`), and once for a kind. The manifest does not list tools. */
  id: string
  /** 1 to 40 characters on one line, as the person reads it. */
  name: string
  /**
   * The path of an SVG file in the toolkit's folder, such as `icons/probe.svg`, written with `/` and with no "..". The
   * host draws it as a glyph of one colour, its own ink: only its shape and transparency count. Give it a `viewBox` of
   * 24 by 24. It has to be a regular file inside the toolkit's folder, under 16 KB, that starts as an SVG. A bad one
   * is a warning, never a refusal: the tool is drawn with its name.
   */
  icon: string
  /**
   * A key the toolkit asks for, never promised: one character, such as 'k', whatever Shift does. Every digit is the
   * host's, and its own keys win, then the item's toolkit's, in the order registered. A key another toolkit asks for is
   * dropped for that one. A key that is already taken is dropped for the tool that asked for it later. A dropped key is
   * logged once, and its tool's tooltip shows none. It acts only while the view
   * has the focus and no field is typed in: it takes up or puts down a hold, turns a switch, and takes a choice's next
   * option.
   */
  key?: string
  type: 'hold' | 'switch' | 'choice'
  /**
   * Of a 'choice' alone: 2 to 12, each id written as a panel's and there once, each name as the tool's. A choice may
   * have none: it is then not drawn for an item until an offer gives it options (`SceneToolOffer.options`).
   */
  options?: Array<{ id: string; name: string }>
  /**
   * What stands by the bar while the tool is active: a hold held or a switch on. Its `mount` is a panel's, and the
   * toolkit reads `state` there as anywhere. The host fixes the card's width and place, and scrolls it. Which cards
   * show when more than one tool is active is the host's; a toolkit does not count on its card being shown beside
   * another. A choice has none: one it is given is never shown.
   */
  card?: { mount(el: HTMLElement, ctx: ViewContext): () => void }
  /**
   * Called for each change of the tool's state for an item, whoever made it: the person, by a press or a key, the
   * toolkit's own `set`, or the host letting go. A `set` that changes nothing calls nothing.
   */
  changed?(state: SceneToolState, ctx: Pick<ViewContext, 'project' | 'item'>): void
}

/**
 * A staged view of the Assembly (`UiHost.scene.stage`): the host's own 3D scene, drawn in an element of the toolkit's.
 *
 * Since 1.4.
 */
export interface StagedView {
  /**
   * Draws this stage in place of the one before, whole. The camera stays where it is. It throws, in words, for a stage
   * that breaks a rule of `Stage` for the project's items as they are now, and once the view has been disposed or the
   * host has released the toolkit. An item named that leaves the project later is not drawn and is said so in the
   * view, and nothing throws.
   */
  set(stage: Stage): void
  camera: {
    /** Where the view is looked at from now, as the person last left it or `set` put it: the toolkit's own copy. */
    get(): StageCamera
    /**
     * Moves the camera to here, at once, with the host's field of view. It throws, in words, for a camera that breaks a
     * rule of `StageCamera`. `on` is told of it.
     */
    set(camera: StageCamera): void
    /**
     * Calls `fn` after the person lets go of a turn, a pan or a zoom, and after `set`, with where the camera is then.
     * Returns what stops it.
     */
    on(fn: (camera: StageCamera) => void): () => void
  }
  /**
   * Takes the view out of its element and frees what it holds. The view calls it at its unmount: a view that is not
   * disposed keeps one of the toolkit's four places. A second call does nothing; every other call after it throws.
   */
  dispose(): void
}

/**
 * What a toolkit's UI is handed. Each toolkit has its own. When the host releases the toolkit it takes away what it
 * registered, stops what it listens to through this host, and every call on it throws. What is handed out of the
 * project (marks, the selection, entries, states) is a copy.
 */
export interface UiHost {
  /** This toolkit's id and version, as its manifest has them. */
  readonly toolkit: { id: string; version: string }
  /**
   * Asks the toolkit's main side: what it registered for `op` with `host.ui.handle`. It rejects, in words, for an op
   * with no handler, a handler that throws, after 30 s, and for a body or an answer that is not JSON or is over 4 MB.
   *
   * A call made in the handler of the person's own act (a press, a key, a choice in a field), before any timer or
   * awaited call there, and with the browser's transient activation, reaches the handler as one the person made: only
   * there is `MainHost.items.writeSource` honoured. Since 1.3.
   */
  call<T = unknown>(op: string, body?: unknown): Promise<T>
  /** Hears what the toolkit's main side sends with `host.ui.send`, from now on. Returns what stops it. */
  on(event: string, fn: (body: unknown) => void): () => void
  /**
   * The window goes to a view of the project, as the person's own act: call it from what they clicked. `view`, `ref` and
   * `problem` are what the agent's `show` tool takes, and it is held to the same rules: `view` is `map`, `assembly`,
   * `<item>` or `<item>/<view id>`, `problem` is a number of the item's latest build, as `builds.problems` numbers
   * them, and a ref or a problem is given, not both. With a problem, `build` is the build whose problems the number is
   * one of: the show is refused unless that is still the latest one. It is read with a problem alone. The window moves
   * at once, says nothing of the agent showing anything, and the view's `onShow` is passed a problem's place as the
   * tool's is. It rejects with why, in words, where the tool would refuse.
   */
  show(where: { view: string; ref?: Ref; problem?: number; build?: number }): Promise<void>
  views: {
    /**
     * A view is named by its kind and its id, as the manifest's `views` has it; once for each. One the manifest does not
     * list fails the whole UI module.
     */
    register(kind: string, viewId: string, view: ViewDef): void
  }
  panels: {
    /**
     * A panel stands beside an item's view, whichever tab is open; all of an item's show at once. It is named by its kind
     * and its id, as the manifest's `panels` has it, and registered by the rules of a view. Its `mount` is as a view's.
     * It is not pictured, and its `ctx.onShow` never calls.
     */
    register(kind: string, panelId: string, panel: { mount(el: HTMLElement, ctx: ViewContext): () => void }): void
  }
  builds: {
    /**
     * A URL of a file in the folder of a build of one of this toolkit's items, for the view to load. `inside` is one
     * name for each step, at least one; it throws for a name that is empty, "." or "..", or has a slash. A load fails
     * for a file over 256 MB, one that is not there, and one reached by a link out of the project's `.molda/`.
     */
    url(project: ProjectRef, itemId: string, number: number, ...inside: string[]): string
    /**
     * The problems of one recorded build of an item of the open project, in the order the host numbers them: problem 1
     * is the first, here as for the agent and `show`. A record keeps the first 100, and outlives its folder. It rejects
     * for a build with no record. Problems reach a UI through this, not over `ui.handle`.
     */
    problems(project: ProjectRef, itemId: string, number: number): Promise<BuildProblem[]>
    /**
     * How the builds of an item of the open project stand, any toolkit's: what the main side's `builds.state` answers.
     * `fn` is called with it as it stands, after `on` has returned and once the window has heard how the builds stand,
     * and then each time it changes, a new line of progress included. An item with no builds is `idle`. It hears of the
     * project open as it is called and of no other. Returns what stops it. It throws with no project open, and for what
     * is no item's id.
     */
    on(itemId: string, fn: (state: BuildState) => void): () => void
  }
  items: {
    /** The open project's items, of every toolkit. */
    list(): Array<Omit<ItemInfo, 'dir'>>
    /**
     * A new item of this toolkit's kind, after the person's yes in the host's dialog, which names the kind, the id and
     * the input. With no `id`, the host gives one. `input` fits the kind's `createInput`. With `pick`, the host first
     * asks for a file in its own dialog (`extensions` without the dot, [] for any); main puts its path at
     * `input[pick.key]`, a key `input` leaves out, and the path never reaches the toolkit's UI, in a refusal neither
     * (the yes shows the file's name). The kind's `create` is handed the whole path. One is asked about at a time, and
     * the yes is waited for 5 minutes. Null when the person says no or picks nothing; rejects with why, in words.
     * `reference` makes the item a reference (`ItemInfo.reference`) or not, over the kind's `startsAsReference`; it is
     * an argument beside the kind and the id, never part of the kind's input.
     */
    create(spec: { kind: string; id?: string; reference?: boolean; input?: Record<string, unknown>; pick?: { key: string; title: string; extensions: string[] } }): Promise<{ id: string } | null>
  }
  chat: {
    /**
     * Puts `text` into the chat's box at the caret, in place of what is selected there, and moves the focus to the box.
     * It never sends: the person reads it and sends it. 1 to 2000 characters, new lines allowed. Call it in the handler
     * of the person's own act (a press, a key, a choice made in a field) or in what the host calls from one, before
     * anything is awaited. After a timer or an answer it waited for, it throws. It throws with no project open too.
     * Nothing of the box can be read back.
     */
    insert(text: string): void
  }
  /** The open project's one selection, whoever set it. */
  selection: {
    get(): Selection
    /**
     * Takes the place of the whole selection, with `from` `view:<toolkit id>`. At most 50 refs, each of an item of the
     * project. It answers nothing: a list that is refused changes nothing, and why is written to the window's console.
     */
    set(refs: Ref[]): void
    /** Calls `fn` at each change. A ref the agent shows in a view arrives so. Returns what stops it. */
    on(fn: (s: Selection) => void): () => void
  }
  scene: {
    /** The app's own copy of three.js, at `THREE_VERSION`, the same module as `import 'three'` gives: a toolkit never bundles its core. */
    readonly three: typeof THREE
    /**
     * What each item's content is cut, moved or hidden by (`SceneControls`) in the window: how a panel or a view reads
     * and sets them. A layer reads its context's instead (`LayerContext.controls`).
     */
    controls: {
      /** This item's, whole. It throws with no project open, and for what is no item's id, as `set` does. */
      get(itemId: string): SceneControls
      /**
       * Changes the fields given and keeps the others, in this window, for every scene that draws the item. Kept for the
       * run, not saved. It throws, and changes nothing, for controls that break a rule of `SceneControls`.
       */
      set(itemId: string, change: Partial<SceneControls>): void
      /** Calls `fn` with them each time they change, whoever changed them. Returns what stops it. */
      on(itemId: string, fn: (controls: SceneControls) => void): () => void
    }
    /**
     * The choice of which content of an item its own 3D view draws: the main one, or an alternate its build answered
     * (`Alternate`). The window keeps it for the run, in no file. The Assembly and Compare draw the main content whatever
     * is chosen; what a layer's own scene draws is `LayerContext.alternate`. The camera stays where it is at a change. As
     * an item comes to be drawn as an alternate, the host lets go of a hold of a toolkit's (`SceneToolDef`), and when
     * the agent or `UiHost.show` frames a ref in the item's own 3D view the choice goes back to the main content, which
     * has the refs. The item's tools show while either content is drawn.
     */
    alternates: {
      /**
       * Draws the alternate of this name in the item's own 3D view, or with null the main content, whether or not that
       * view is on screen. It throws, and changes nothing, with no project open, for what is no item's id, and for a
       * name that is none of the alternates of the item's build to draw (`ViewContext.build`). The choice stands over
       * later builds that answer the same name, and goes back to the main content with the first good one that does
       * not.
       */
      show(itemId: string, name: string | null): void
      /**
       * The choice for the item's own view: the name of an alternate, or null for the main content. It is what `show`
       * set, or null where the host went back to the main content, and the same wherever it is asked for, with the
       * Assembly or Compare on screen too. It is not what a given scene draws: a layer reads `LayerContext.alternate`
       * for that. It throws with no project open, and for what is no item's id.
       */
      get(itemId: string): string | null
      /** Calls `fn` with the choice each time it changes, whoever changed it. Returns what stops it. */
      on(itemId: string, fn: (name: string | null) => void): () => void
    }
    /**
     * Draws the host's Assembly, staged as `stage` says (`Stage`), filling `el`, which the toolkit owns and sizes: the
     * newest good build of each item named, drawn as the builds land, with the host's own labels and highlight. The
     * person can turn, pan and zoom it; a click in it selects nothing. It draws what the stage says and nothing of the
     * person's own view of the Assembly: it follows none of the switches, the explode, the selection, the marks and the
     * scene controls, and changes none of them. The toolkit is handed no object of the scene, only `options.camera` and
     * what `StagedView.camera` gives and takes, which are JSON. With no camera given the scene is framed on what it
     * draws, as the Assembly is at first. The toolkit's own layers (`layers.register`) are attached to its items in it.
     * With no WebGL the host says so in `el` in words.
     *
     * It throws, in words, for a stage or a camera that breaks a rule of `Stage` or `StageCamera`, with no project open,
     * and when this toolkit already has 4 staged views that are not disposed. The view calls `StagedView.dispose` at its
     * unmount. The host disposes what is left when it releases the toolkit or the open project changes, after which each
     * call of the view throws.
     *
     * Absent on a host before 1.4: a toolkit that uses it checks `host.scene.stage` for presence. Since 1.4.
     */
    stage?(el: HTMLElement, stage: Stage, options?: { camera?: StageCamera }): StagedView
    layers: {
      /**
       * A layer for every item of this toolkit's of this kind, in every scene that draws it (the Assembly, the item's
       * own 3D view, each side of Compare, the one a picture is drawn in). The kind is one the manifest lists.
       * `attach` is called once for each, so one item can have several layers attached at once. What it answers is
       * called when the item leaves that scene, where it frees what it made. One whose `attach` throws is left off the
       * item. A picture does not wait for what a layer loads.
       */
      register(
        kind: string,
        layer: { attach(layer: Layer, ctx: LayerContext): () => void }
      ): void
    }
    tools: {
      /**
       * A tool for this toolkit's items of this kind (`SceneToolDef`). The kind is one the manifest lists. It throws
       * for an id the kind already has, for a 'choice' with options that are not 2 to 12, for options on another type, and for
       * anything else a field of `SceneToolDef` says it may not be, its icon and its key aside. A kind has at most 12
       * tools of a toolkit.
       */
      register(kind: string, tool: SceneToolDef): void
      /**
       * How one of this toolkit's tools stands for one of its items in the open project. The window keeps it for the
       * run, in no file. Which hold is held is the window's: one tool at a time, whatever the item. It throws with no
       * project open, and for an item or a tool there is not.
       */
      state(
        itemId: string,
        toolId: string
      ): {
        get(): SceneToolState
        /**
         * Changes the fields given and keeps the others. `active` true on a hold takes it up, and lets go of whatever
         * tool was held; it throws for an item the person is not on, since nothing would show it held. It throws, and
         * changes nothing, for a choice that is none of the options, a `choice` on another type and `active` true on a
         * choice.
         */
        set(change: Partial<SceneToolState>): void
        /**
         * Says how the tool stands for this item, in place of its definition's (`SceneToolOffer`); `null` puts the
         * definition back, as `{}` does. A new offer takes the place of the one before whole, and what the window holds for the
         * run stays until it is changed. An offer that hides the tool or turns it off lets go of it if it is held
         * and turns it off if it is a switch that is on; a choice whose option is no longer offered goes to the
         * first option offered. Each is a change of the state, so `changed` and `on` hear it. It throws, and changes
         * nothing, for an offer that breaks a rule of `SceneToolOffer`, for an `options` on a tool that is no choice, and with no
         * project open, and for an item or a tool there is not; for an item that has gone since, it does nothing. `set`
         * throws for a tool that is off or not shown for the item.
         */
        offer(offer: SceneToolOffer | null): void
        /** Calls `fn` with the state each time it changes, whoever changed it. Returns what stops it. */
        on(fn: (state: SceneToolState) => void): () => void
      }
    }
  }
  storage: {
    /**
     * A `molda-project://` URL of a file under `<project>/.molda/<toolkit id>/`, for the view to load, with one name for
     * each step, as `builds.url`. `builds` as the first name is refused: it is the host's, for build folders, whose
     * files `builds.url` names. A load fails as there.
     */
    url(project: ProjectRef, ...inside: string[]): string
  }
  /** The pins on the project's items. */
  marks: {
    /** All of an item's, resolved ones too. */
    list(itemId: string): Mark[]
    /** Calls `fn` at each change, with all the project's marks. Returns what stops it. */
    on(fn: (marks: Mark[]) => void): () => void
    /**
     * A new pin of the person's, from their click in a view while `ctx.tool` is 'pin': a draft, which goes to the agent
     * with their next prompt. An anchor in a view is one of this item's views that the manifest lists. It rejects with
     * why, in words: a project holds at most 500 marks that are not resolved, and a note is at most 2000 characters.
     */
    add(mark: { item: string; anchor: MarkAnchor; note: string }): Promise<Mark>
  }
  brief: {
    /** The entries that apply to the item, as main last told: its own and its links'. */
    list(itemId: string): BriefEntry[]
    /** Each change to that set, with the set as `list(itemId)` gives it. Returns what stops it. */
    on(itemId: string, fn: (entries: BriefEntry[]) => void): () => void
    /**
     * A new entry of the person's, from what they did in the view: call it for nothing else. A requirement may have a
     * `check`: one of this toolkit's own checks for the item's kind. It rejects with why, in words.
     */
    add(entry: { item: string; kind: 'words' | 'requirement' | 'decision'; text: string; check?: { check: string; params: Record<string, unknown> } }): Promise<BriefEntry>
  }
}

/** What a toolkit's UI module exports (`ToolkitManifest.ui`): one ES module, bundled for the browser. */
export interface ToolkitUi {
  /**
   * Called each time the toolkit's UI starts: here it registers its views, panels and layers. 10 s, the module's import
   * with it. One that throws, takes longer or registers a view or a panel the manifest does not list is failed: the
   * host takes away what it registered, says why in each view's place, and the main side keeps working.
   */
  activate(host: UiHost): void | Promise<void>
  /** Called when the UI is let go, after its views and layers are taken away. It is not waited for. */
  deactivate?(): void | Promise<void>
}
