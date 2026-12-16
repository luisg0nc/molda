// What both sides of a toolkit are handed: where an item sits, the refs, the selection, the marks, what a build leaves
// behind, the features of a ref, the entries of the brief, what a scene does to an item beyond drawing it, a picture
// and a shelf entry.
//
// Lengths are millimetres and Z is up. A time is a string as `Date.toISOString` writes it.

/** A point or a direction. */
export type Vec3 = [number, number, number]

/** An open project. */
export interface ProjectRef {
  /**
   * The host's id of the project, the same for the same folder from run to run. A folder that is moved or renamed has
   * another, so nothing kept in a project may depend on it.
   */
  id: string
  /** The project's folder, by its whole path. A toolkit writes in it only under `MainHost.storage` and the build and export folders it is handed. */
  dir: string
  /** As the person reads it. */
  name: string
}

/** One item of the open project. */
export interface ItemInfo {
  /**
   * 1 to 40 small letters, digits and hyphens, a letter first, and none of the names the host keeps: `map`, `assembly`,
   * `scene`, `builds`, `export`, `exports`, `brief`, `shelf`, `project` and `history`. No 1.y keeps another from items:
   * a view or a room the host adds in a 1.y has a name no item id can be, with an underscore first. No two items of a
   * project, and no item and link, have the same one.
   */
  id: string
  /** The id of the toolkit that owns it. */
  toolkit: string
  /** One of that toolkit's kinds (`ToolkitManifest.items`). */
  kind: string
  /** The item's folder, by its whole path: the project's folder and the id. */
  dir: string
  /**
   * `true` for a reference, and absent (never `false`) otherwise: something that exists and is not made here, such as a
   * rig, a room or a machine that was bought, kept as an item so that other items can be checked against it. It is the
   * project's own record (`molda.json`), so it is the person's or the agent's to set, never the toolkit's; a kind says
   * only where a new item starts (`KindDef.startsAsReference`). A reference builds, is checked and is placed as any item
   * is. The host draws it in the Assembly as an item with its own switch, which starts off, and marks it as a reference
   * wherever it lists items. A bare picture of the Assembly leaves it out.
   */
  reference?: true
}

/**
 * Where an item sits in the project: millimetres, and degrees about the project's fixed axes, X first, then Y, then Z
 * (the matrix Rz·Ry·Rx, three.js Euler order 'ZYX'), applied before the position.
 */
export interface Frame {
  position: Vec3
  rotation: Vec3
}

/** The project's own frame: nowhere, turned no way. It is one object for all who use it, so it is frozen all through. */
export const ORIGIN: Frame = Object.freeze({
  position: Object.freeze<Vec3>([0, 0, 0]) as Vec3,
  rotation: Object.freeze<Vec3>([0, 0, 0]) as Vec3
})

const radians = (degrees: number): number => (degrees * Math.PI) / 180

/** The frame as a 4x4 matrix, 16 numbers, column-major (as three.js `Matrix4.elements`). */
export function frameMatrix(frame: Frame): number[] {
  const [x, y, z] = frame.rotation.map(radians)
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)]
  const [px, py, pz] = frame.position
  // One column of Rz·Ry·Rx on each line, then the position. `0 - sy` has no negative zero, which `-sy` has.
  return [
    cz * cy, sz * cy, 0 - sy, 0,
    cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx, 0,
    cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx, 0,
    px, py, pz, 1
  ]
}

/** A point of the item's frame, in the project's. */
export function applyFrame(frame: Frame, point: Vec3): Vec3 {
  const m = frameMatrix(frame)
  const [x, y, z] = point
  const along = (row: number): number => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12]
  return [along(0), along(1), along(2)]
}

/**
 * The name of an item, or of something in one: `<item>` or `<item>/<rest>`, at most 200 characters. The rest is the
 * toolkit's to define. It is not empty and has no white space. The host reads nothing into it.
 */
export type Ref = string

/** The points p with (p - at)·normal = 0, mm. What lies on the side `normal` points to is cut away. */
export interface Plane {
  at: Vec3
  normal: Vec3
}

/**
 * What a scene does to an item's content beyond drawing it. None of it changes a build, a ref or a measure. It acts on
 * the item's scene content only: the item's layers are neither cut by `clip` nor moved by `offsets` unless the layer
 * reads the controls and does so itself (its context's, `LayerContext.controls`), and marks are neither cut nor moved.
 * So a layer that draws a cut face is not cut away by its own plane.
 *
 * The host refuses controls, whole and in words, unless every ref in them is one of the item's, `offsets` and `hidden`
 * name at most 500 refs each, every number is finite and within 1e9 mm of zero, `clip.normal` is not zero and there is
 * no other field.
 */
export interface SceneControls {
  /** In the item's frame; null: not cut. */
  clip: Plane | null
  /**
   * By a ref the item's ref map names a node by: that node, with all under it, drawn moved by this (mm, item frame).
   * A ref the map does not name is ignored. Picking answers the ref as if it were not moved.
   */
  offsets: Record<Ref, Vec3>
  /** Refs of nodes, as above, not drawn and not picked. */
  hidden: Ref[]
}

/** Nothing cut, moved or hidden. It is one object for all who use it, so it is frozen all through. */
export const NO_CONTROLS: Readonly<SceneControls> = Object.freeze({
  clip: null,
  offsets: Object.freeze<Record<Ref, Vec3>>({}),
  hidden: Object.freeze<Ref[]>([]) as Ref[]
})

/**
 * A word set over a ref in a staged scene (`Stage.labels`). The host draws it, as a chip over the view or in a picture,
 * at the ref's place; a toolkit draws no label itself. `text` is 1 to 60 characters, on one line, with no control
 * character. The host refuses a stage with a label that is not so, or whose `ref` is not an item of `Stage.items` or a
 * ref of one.
 *
 * Since 1.4.
 */
export interface StageLabel {
  /**
   * What the label stands at: an item, or a ref below one, as the item's ref map names it. A ref the map does not name
   * is the item's: the label stands at the middle of the item.
   */
  ref: Ref
  text: string
}

/**
 * Which items of the project a staged scene draws, and how: the Assembly as a toolkit wants it shown, with no part of
 * the person's own view of it (the switches, the explode, the selection, the marks and the scene controls are neither
 * read nor changed). It is plain JSON. The host draws the newest good build of each item named, and no other.
 *
 * Every number is millimetres in the project's frame, finite and within 1e9 mm of zero. The host refuses a stage in
 * words, whole, unless `items` names at most 200 items of the project, none twice, and every ref in the other fields is
 * one of those items or one below it (`hidden` takes refs below an item only, never the item itself). `hidden`,
 * `moves` and `emphasis` name at most 500 refs each, `labels` at most 50, and there is no other field.
 *
 * Since 1.4.
 */
export interface Stage {
  /** The ids of the items drawn, in this order. One that is not placed, not built or gone is left out and said so. */
  items: string[]
  /** Nodes not drawn, as `SceneControls.hidden` has them: refs below an item of `items`. */
  hidden?: Ref[]
  /**
   * Things drawn moved, by how far, in the project's frame. A key that is an item moves it, and what is placed with it
   * (`Reads.placedWith`) moves with it; a key that is a ref below an item moves that node, as `SceneControls.offsets`
   * does, turned into the item's frame by the host.
   */
  moves?: Record<Ref, Vec3>
  /** Items and refs drawn in the host's highlight. */
  emphasis?: Ref[]
  /** Words over refs. */
  labels?: StageLabel[]
}

/**
 * Where a staged scene is looked at from: millimetres in the project's frame, Z up, with the host's field of view.
 * `position` and `target` are not one point, and every number is finite and within 1e9 mm of zero. The host refuses a
 * camera that is not so, in words.
 *
 * Since 1.4.
 */
export interface StageCamera {
  position: Vec3
  target: Vec3
}

/**
 * What the shared scene draws of an item, as two files. The host draws them if both are under the toolkit's storage in
 * the project, each at most 256 MB, with no link that leads out of it. Content that breaks a rule here, or whose files
 * are not what they should be, is not drawn: the item says why and the others are drawn as ever.
 *
 * A ref its ref map names may mean something only in the build that wrote it, such as a face by its number. When a new
 * good build of an item becomes the drawn one, the host keeps a selected ref below the item only if the kind's
 * `lasting` says its rest lasts (`KindDef.lasting`; with no `lasting`, none does) or, for a kind with `carry`, once
 * that has said what it became (`KindDef.carry`). `<item>` is always kept. A mark keeps its point whatever becomes of
 * its ref.
 */
export interface SceneContent {
  /**
   * The whole path of a binary glTF (`.glb`), self-contained. For a kind with builds, a file inside the build's folder
   * (`BuildContext.out`); for `KindDef.scene`, one under the toolkit's storage (`MainHost.storage.dir`).
   */
  glb: string
  /**
   * The whole path of the ref map beside it, a JSON file: `{ "format": 1, "nodes": { <node name>: <rest> },
   * "ranges": [{ "node", "from", "to", "ref" }] }`. `nodes` gives a glTF node the rest of a ref (the part after
   * `<item>/`); a node it does not name goes by the nearest named one above it. A range gives the triangles of a
   * node's mesh from `from` up to, not including, `to`, counted from 0 through its primitives, the rest `ref`; it wins
   * over the node's own, and the first range wins where two lie over each other. At most 100000 ranges. Every node the
   * map names is in the `.glb`. A click where the map names nothing picks the item. A ref the map names a node by is
   * all of that node with all under it, for highlighting too.
   *
   * An optional `"aliases": { <rest>: [<rest>, ...] }` gives other names to what the map names. Each leads to 1 to 64
   * rests, each of which the map names by a node or a range. An alias is never a name the map itself gives, and never
   * leads to another alias; at most 2000. A ref that is an alias is all that its list names for show, select,
   * highlight and a mark's anchor. `SceneControls` (hidden refs, node offsets) take no alias: a ref there is one the
   * map names a node by, as before. A click that lands where aliases of one rest lead answers, of those that lead to
   * that rest alone, the one whose name sorts first (by code unit), in place of the map's own ref; an alias of several
   * rests is never a click's answer. The Parts panel lists no alias. A ref is known to the host by the kind's
   * `describe`, so a toolkit describes its aliases too. A map that breaks one of these rules is not read.
   */
  refs: string
  /** Changes whenever the content does, such as a hash: the window reads the files again only for a new one. */
  version: string
  /**
   * The space the `.glb` is in: `mm-z-up` (when not said) is the item's own, millimetres with Z up; `gltf` is what the
   * glTF standard says, metres with Y up. The host scales and turns a `gltf` one at its root, its +Y to the item's +Z
   * and its +Z to the item's -Y, so the item's frame, and all that is said in it, is millimetres with Z up either way.
   * The ref map is the same in both.
   */
  space?: 'mm-z-up' | 'gltf'
  /**
   * What its colours mean; none for a content whose colours mean nothing. One legend for a content. A legend that breaks
   * a rule of `Legend` fails the build; one a kind's `scene` answers leaves the item undrawn, with why.
   */
  legend?: Legend
  /**
   * Of an item placed with another (`Reads.placedWith`): this content stands in for that item's. Wherever both would be
   * drawn, the host draws this one and not the other's, and draws the other's again while this one is not drawn or is
   * hidden whole (`SceneControls.hidden` names all its nodes). Picking where the other would be answers this item's
   * refs. The follower's layers are drawn as ever. Without it, the follower's content is drawn over the other's with a
   * depth offset. Ignored on an item placed with none.
   */
  covers?: true
}

/**
 * Another content of one build of an item, which the person may look at in the item's place, such as the same parts
 * laid out another way (`BuildAnswer.alternates`). Which one is drawn is `UiHost.scene.alternates`'.
 *
 * Only the item's own 3D view draws it, and a picture the agent's `look` is asked for it by name. The Assembly,
 * Compare and every other picture of the host's draw the main content (`BuildAnswer.scene`), `MainHost.scene.look`'s
 * too.
 *
 * In every 1.0 host it is for looking at. It has no ref map, so it has no refs: nothing in it is picked, selected,
 * marked, measured or carried. A click on it does nothing, with the pin too, and a drag turns the camera. While it is
 * drawn, so are no marks, no highlight of the selection and no content of another item placed with this one, and its
 * legend is drawn. A layer of the item is drawn as ever, hears the pointer over its targets alone, and is told which
 * content its scene draws (`LayerContext.alternate`). Of the item's scene controls the clip cuts it, and `offsets` and
 * `hidden` do nothing. A 1.y may give its content refs, as an optional field.
 */
export interface Alternate {
  /** The toolkit's own name for it, written as a panel's id is (`ToolkitManifest.panels`), once in a build. */
  name: string
  /** As the person reads it, such as "As printed": 1 to 40 characters on one line. */
  label: string
  /**
   * What is drawn: a scene's content with no `refs` and no `covers`, its `.glb` inside the build's folder. A build
   * fails, with why in its verdict, for a content that has either.
   */
  content: Omit<SceneContent, 'refs' | 'covers'>
}

/**
 * A picture of a shelf entry or a library entry, made by its toolkit (`ShelfKindDef.preview`, `LibraryDef.preview`): a
 * `glb`, or an `image`, never both. Both are whole paths of files inside the `out` folder the call was handed.
 *
 * - `glb` is a self-contained binary glTF, in `space` (`SceneContent.space`; `mm-z-up` when not said). The host draws
 *   its own picture of it, so a toolkit sets no camera, light or size. It has no ref map and is never picked.
 * - `image` is a PNG or an SVG of at most 1 MiB, told by its first bytes and not by its name. The host shows it only as
 *   an `<img>`, never inline, as it shows a logo: an SVG's scripts and links do nothing, and it should draw nothing it
 *   fetches.
 *
 * Anything else, a file outside `out`, one that is not what it says, or one over its limit, counts as no preview. The
 * host keeps the picture it makes in its own cache, never the toolkit's, and deletes `out` afterwards.
 */
export type Preview =
  | { glb: string; space?: SceneContent['space']; image?: never }
  | { image: string; glb?: never; space?: never }

/**
 * What the colours of a content mean: the host draws it beside the scene while the content is drawn, and into each
 * picture `look` takes of it. The content's colours are the toolkit's own (vertex colours of the `.glb`); the host draws
 * the ramp as given and does not check that they agree. It draws at most 3 at once, those of the items listed last, and
 * says how many more there are; none for a content that is hidden whole or covered. Each line of text here is one line.
 */
export interface Legend {
  /** Such as "Temperature at rest". 1 to 40 characters. */
  label: string
  /** Such as "mm". 1 to 12 characters. */
  unit: string
  /** The values at the ramp's two ends: finite, min < max. */
  min: number
  max: number
  /** 2 to 16 stops, `at` rising from 0 to 1 (first 0, last 1), each colour `#rrggbb`; between stops, linear in sRGB. */
  ramp: Array<{ at: number; colour: string }>
  /** At most 4 lines across the bar, each value within [min, max], such as a limit. Label 1 to 24 characters. */
  marks?: Array<{ value: number; label: string }>
  /** One line under it, such as "Estimate: from a coarse sample". At most 80 characters. */
  note?: string
}

/**
 * One thing that is wrong with a build, or with what a job made. The host keeps the first 100 of a build's or a job's,
 * in the order given, and numbers them from 1 in that order.
 */
export interface BuildProblem {
  /** The host keeps 2000 characters of it. */
  message: string
  /**
   * `error` when not said, or when it is none of these. An `info` is a note: it fails nothing and is told after the
   * errors and warnings.
   */
  severity?: 'error' | 'warning' | 'info'
  /** The toolkit's own name for this kind of problem. */
  code?: string
  /** Where it is, if the build can say. It means what it did in that build: see `SceneContent`. */
  ref?: Ref
  /**
   * A place that is not a ref: the anchor of a view of the toolkit's own, as a mark's. `view` is `<item>/<view id>`,
   * never the host's 3D view, and `data` is JSON, at most 4 KB, that only the toolkit reads: a build with more, or with
   * what is not JSON, fails, and so does a job. `show` passes it to that view (`ViewContext.onShow`).
   */
  at?: { view: string; data: unknown }
}

/**
 * One build of an item that was not cancelled. A build the host cancels (newer changes made it stale, a source changed
 * while it ran, its item was deleted, its toolkit was switched off, the project was closed (but for a long build, which
 * goes on), the app quit or, for a long build, the person pressed Cancel) leaves no record and takes no number: the next build of the item has the same
 * one. The refs in `problems` and in the content of `scene` are this build's: see `SceneContent`. The host keeps an
 * item's newest 500 records, and its newest `ok` one beside them when that is older.
 */
export interface BuildRecord {
  item: string
  /** Counts from 1 for each item, across runs. No two records of an item have the same one. */
  number: number
  status: 'ok' | 'failed'
  startedAt: string
  endedAt: string
  /** One line for a person and the agent: what the build made, or why it did not. */
  verdict: string
  problems: BuildProblem[]
  /** The SHA-256 of each source file, by its path inside the item. */
  sources: Record<string, string>
  /**
   * The SHA-256 of each shared file the build was made of (`KindDef.shared`), by its path from the project's folder.
   * Absent when the kind shares none, and on a record from before it did. A path here is never one of `sources`, which
   * are inside the item. The host's.
   */
  shared?: Record<string, string>
  /**
   * Sources and shared files left out of the build or of the history, with why (too large, a link, unreadable, too many).
   * A source is listed by its path inside the item. An entry of a shared file (`KindDef.shared`) says `shared: true`,
   * and lists it by its path from the project's folder: one string may be both, in two entries. An entry that does not
   * say is a source's.
   */
  skipped?: Array<{ path: string; why: string; shared?: true }>
  /** The scene the build answered. The host draws the one of the newest `ok` record when the project opens. */
  scene?: SceneContent | null
  /** The card picture the build answered (`BuildAnswer.card`): its path inside the build's folder, written with `/`. Since 1.4. */
  card?: string
  /** The other contents the build answered (`BuildAnswer.alternates`). Their files are in the build's folder, as long as it is `kept`. */
  alternates?: Alternate[]
  /** What the toolkit keeps of this build (`BuildAnswer.data`). Only the toolkit reads it: JSON, at most 64 KB. */
  data?: unknown
  /**
   * The build's own folder is still there, as the record was read. The host decides when it goes (`BuildContext.out`);
   * its path is asked for with `MainHost.builds.out`.
   */
  kept: boolean
  /**
   * How many problems of each severity the build answered. `problems` keeps the first 100 of them, so the counts may
   * come to more.
   */
  counts: { error: number; warning: number; info: number }
  /**
   * The build the person went back to, for the first build made after Go back. Go back never rewinds: this record has a
   * new number, and the ones between stay. The host's: a toolkit's answer cannot set it. No record has it when that
   * build was cancelled, or the sources had changed again by the time it read them.
   */
  backTo?: number
  /** The good build of each item this build read (`KindDef.reads`), by item id. The host's; a toolkit's answer cannot set it. */
  reads?: Record<string, number>
  /** Why the build was made. The host's; a toolkit's answer cannot set it. */
  cause?: BuildCause
  /**
   * The sources that differ from those of the item's previous record, whatever its status: added, removed or changed,
   * by their paths inside the item with `/`. At most 50, and `changedMore` counts the rest. Empty when none differ.
   * Absent on an item's first record, and on one whose build never read the sources. The host's.
   */
  changed?: string[]
  /**
   * The shared files that differ from those of the item's previous record, as `changed` says of sources: added, removed
   * or changed, by their paths from the project's folder, at most 50. `changedMore` counts the rest of both lists. Left
   * out when none differs, and when `changed` is. The host's.
   */
  changedShared?: string[]
  changedMore?: number
}

/**
 * Why a build was made. A build that gathers several changes has the cause of the newest of them, and the record's
 * `changed` shows what they all changed.
 */
export interface BuildCause {
  /**
   * Who or what asked, and that only. `agent` is the chat's agent: one of its tool calls, or a source that a write or
   * an edit of its own named. `person` is the person in the window, and also a Go back (`BuildRecord.backTo` says which
   * build) and, since 1.3, a source the person changed in a toolkit's panel (`MainHost.items.writeSource`). `toolkit` is a `builds.request` the host could tie to neither. `outside` is any other change of a source,
   * also one made while the agent worked. `reads` is a change in what the item reads. `open` is a build made because the project was
   * opened, or the item was new to the host, and no build of it was current. A 1.y may add more: pass over one you do
   * not know.
   */
  by: 'agent' | 'person' | 'toolkit' | 'outside' | 'reads' | 'open'
  /**
   * The turn of the chat that was running when the change was seen, whatever `by` is. `prompt` is the id of its prompt
   * in the chat's log, and the log has the words.
   */
  turn?: { prompt: string }
  /** The words of the toolkit that asked (`MainHost.builds.request`): one line, at most 200 characters. */
  note?: string
}

/** How an item's builds stand. */
export interface BuildState {
  item: string
  /**
   * `pending` is a build on its way: a change is settling, or the build waits its turn. `building` is one that runs.
   * `ok` and `failed` are the last record's, and `idle` is an item with none.
   */
  status: 'idle' | 'pending' | 'building' | 'ok' | 'failed'
  /** Of the build the status is about; null when idle. */
  number: number | null
  /** There is something drawn, of an older build, and the item's last word is not that build. */
  stale: boolean
  /** The last record's, when the status is `ok` or `failed`. */
  counts?: BuildRecord['counts']
  /**
   * Of a build that runs, once it has said: the newest line it gave (`BuildContext.progress`), how far it is, 0 to 1,
   * when it said, and since when the line has stood.
   */
  progress?: { line: string; fraction?: number; since: string }
  /** Of a pending build: the items it waits for, whose builds are on their way. */
  waitsFor?: string[]
  /**
   * Why the item is not built now, when the cause is outside it and clears by itself: an item it reads has no good build
   * yet, or that item's toolkit is not loaded or is switched off. Such as "Not built: bracket has no good build yet".
   * There is no record, no number and no hold; it goes when the cause does, and the item is built then. The words are
   * for a person to read.
   */
  blocked?: string
  /**
   * Of an item whose kind's `reads` answered `onChange: 'wait'`: the items it reads whose newest good build is newer than
   * the one its newest good build read. Absent when none is, and for any other item. Since 1.1.
   */
  behind?: string[]
  /**
   * The item's newest record, when that build failed: its number and its verdict. What is drawn is then of an older good
   * build, or of none. It stays while the next build is pending or building, and is absent once a build is good. Since 1.4.
   */
  failed?: { number: number; verdict: string }
}

/** How a long job of an item ended (`MainHost.jobs`). */
export interface JobEnd {
  /** One line for a person and the agent. The host makes it one line and keeps 500 characters. */
  verdict: string
  /** Kept, cut and numbered as a build's. One with no `message` is left out. */
  problems?: BuildProblem[]
}

/**
 * What a kind says a ref has, in the item's own frame (mm, Z up), for the host's link checks. Every number is finite
 * and within 1e9 mm of zero, a `direction` and a `normal` are not of length zero, a box's `min` is nowhere above its
 * `max`, and an outline is flat to within 0.01 mm of the plane of its `normal` and encloses an area. If one feature of
 * an answer breaks a rule, the host uses none of them.
 */
export type Feature =
  | { type: 'point'; at: Vec3 }
  /** A line through `at`; `direction` need not be of length 1. */
  | { type: 'axis'; at: Vec3; direction: Vec3 }
  /**
   * A closed flat polygon, 3 to 2000 points, in order, without the first again at the end. The outer loop only: a hole
   * inside it cannot be said yet.
   */
  | { type: 'outline'; points: Vec3[]; normal: Vec3 }
  /**
   * Square to its own item's axes. A check against a box is worked in that item's frame (the other ref's features are
   * moved into it), never as eight corners in the project's frame.
   */
  | { type: 'box'; min: Vec3; max: Vec3 }

/** The build a kind's `features`, a requirement check or an export reads, picked by the host: the item's newest good one. */
export interface CheckBuild {
  number: number
  /** Its folder: the toolkit reads only there. */
  out: string
}

/**
 * What face a ref is, in the item's frame (mm, Z up), as its kind says it (`KindDef.surface`): a flat one, by a point on
 * it and its normal, or a round one, by a point on its axis, the axis's direction and its radius. `normal` points out of
 * the material. Neither `normal` nor `direction` need be of length 1, and neither is of length zero. Every number is
 * finite and within 1e9 mm of zero, and `radius` is above 0. Since 1.5.
 */
export type Surface =
  | { type: 'plane'; at: Vec3; normal: Vec3 }
  | { type: 'cylinder'; at: Vec3; direction: Vec3; radius: number }

/**
 * What a size the person measures in MOLDA's view is: the distance between two ends, the angle between them, the
 * diameter or the radius of one round face, or the thickness of the material behind one point of a flat face. Since 1.5.
 */
export type SizeMeasure = 'distance' | 'angle' | 'diameter' | 'radius' | 'wall'

/** One end of a size: a face, by its ref. `axis`: the end is the axis of a round face, not the face. Since 1.5. */
export interface SizeEnd {
  ref: Ref
  axis?: true
}

/**
 * A size the person measured and is keeping, as a requirement check is handed it (`RequirementCheckDef.fromSize`).
 * Since 1.5.
 */
export interface MeasuredSize {
  measure: SizeMeasure
  a: SizeEnd
  /** Of a distance and an angle alone. */
  b?: SizeEnd
  /** Of a wall alone: the pressed point, in the item's frame. */
  at?: Vec3
  /**
   * mm, or degrees for an angle. An angle between two flat faces is between their outward normals, 0 to 180; one with an
   * end that is an axis is 0 to 90.
   */
  value: number
  /**
   * It came wholly from what toolkits said of the faces (`KindDef.surface`). When false, it was worked out from the
   * mesh, and the person sees it with "≈".
   */
  exact: boolean
}

/** What an entry of the brief is: the person's own words, a requirement, a decision, a question or a reference. */
export type EntryKind = 'words' | 'requirement' | 'decision' | 'question' | 'reference'

/** What an entry of the brief is about. */
export type EntryScope = { on: 'project' } | { on: 'item'; item: string } | { on: 'link'; link: string }

/** What the host checks a requirement by. */
export type EntryCheck =
  /** A link's: `a` is a ref of one of its items and `b` of the other. `mm`: the tolerance, the margin or the clearance. */
  | { test: 'lines-up' | 'fits-inside' | 'clearance'; a: Ref; b: Ref; mm: number }
  /** An item's: a check its toolkit registered (`MainHost.brief.registerCheck`), with params that fit its input. */
  | { test: 'toolkit'; toolkit: string; check: string; params: Record<string, unknown> }

/** The host's answer to an entry's `check`, as of when it was worked out. */
export interface Verdict {
  /**
   * `unchecked`: it could not be told, such as for an item with no good build or a toolkit that is off, missing, slow
   * or throwing. What stands in the way of a check is never `failing`.
   */
  state: 'passing' | 'failing' | 'unchecked'
  /** One line, such as "Passing, 0.12 mm" or "Not checked: the toolkit of box is not loaded". For a person to read. */
  words: string
  /** A number the check measures, in mm when it is a length. */
  value?: number
  /** When it was worked out; '' for one that has not been yet. */
  checkedAt: string
  /** The good build of each item the answer came from, as the host picked it. */
  builds?: Record<string, number>
  /** The last verdict that was not `unchecked`, kept beside an `unchecked` one. */
  last?: Omit<Verdict, 'last'>
}

/**
 * One entry of the brief, as a toolkit is handed it: a copy, as it was when asked for. The host's own record has more
 * (who wrote it first, in which prompt).
 */
export interface BriefEntry {
  /** `E<n>`, the host's, never given twice in a project. */
  id: string
  kind: EntryKind
  scope: EntryScope
  text: string
  /** Whose it is now: the person may take over one of the agent's. */
  by: 'person' | 'agent'
  /** When it was written. */
  madeAt: string
  /** When it was last changed; none for one that never was. */
  changedAt?: string
  /** Of a requirement that is checked. */
  check?: EntryCheck
  /** The host's, of an entry with `check`. Before the check has first been worked out it is `unchecked`, with `checkedAt` ''. */
  verdict?: Verdict
  /** Of a question. */
  question?: { options: string[]; multi: boolean; state: 'open' | 'answered' | 'dropped'; answer?: string }
  /** Of a reference that is a file. `file` is a path under the project's `.molda/brief/files/`. */
  reference?: { file: string; name: string; type: 'image' | 'pdf' | 'step'; bytes: number }
}

/** A picture: what a view's `capture` answers and what `MainHost.scene.look` answers. */
export interface Picture {
  /** The bytes of a PNG, at most 8 MB. */
  data: Uint8Array
  mimeType: 'image/png'
  /** In pixels, as `height`: the size of the PNG itself. */
  width: number
  height: number
}

/** One entry of the shelf, as a toolkit is handed it. */
export interface ShelfEntry {
  /** Small letters, digits and `_`, a letter first, 2 to 48 in all. Unique on the shelf. */
  id: string
  /** The toolkit whose kind of entry it is. */
  toolkit: string
  /** A shelf kind of that toolkit (`ShelfKindDef.kind`). */
  kind: string
  /** The name it was put on the shelf by, at most 80 characters. */
  name: string
  /** Counts from 1; each putting of the same id again adds 1. */
  version: number
  /** The entry's files, in the shelf. Read only: a toolkit never writes there. */
  dir: string
}

/** What is selected in the open project: one list for all who select, whoever set it last. */
export interface Selection {
  /** At most 50, each of an item of the project. */
  refs: Ref[]
  /** Where it was set: the 3D scene, the agent, the person, or a view of the toolkit with this id. */
  from: 'scene' | 'agent' | 'person' | `view:${string}`
}

/** Where a mark is: on the 3D scene, or in a view of a toolkit's own. */
export type MarkAnchor =
  /** `point` is in the item's frame. `ref` is what is there; null for none. */
  | { in: 'scene'; ref: Ref | null; point: Vec3 }
  /** `view` is `<item>/<view id>`. `data` is JSON, at most 4 KB, and only the toolkit reads it. */
  | { in: 'view'; view: string; data: unknown }

/**
 * A numbered pin with a note on something of an item. The host keeps them in the project, where the file may have been
 * written by an older version of a toolkit: check an anchor's `data` before trusting it.
 */
export interface Mark {
  /** A number, as a string. */
  id: string
  item: string
  kind: 'pin'
  /** At most 2000 characters. */
  note: string
  /** A mark of the person's is a `draft` until a prompt takes it to the agent; the agent's are `sent` from the start. */
  status: 'draft' | 'sent' | 'resolved'
  by: 'person' | 'agent'
  /** When it was made. */
  madeAt: string
  /**
   * When the ref of a scene anchor is one the kind carries to later builds (`KindDef.carry`), this is its like in the
   * newest good one; with no like, the mark keeps the old ref.
   */
  anchor: MarkAnchor
  /** What was said as it was resolved. */
  resolution?: string
}
