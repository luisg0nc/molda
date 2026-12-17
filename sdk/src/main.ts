// The main-process side of the contract. A toolkit's main module exports what ToolkitMain has, and `activate` is handed
// one MainHost: all it reaches the app through. Types only.
//
// What holds for all of it:
// - A function of a toolkit's that has a time limit has that long to answer: after it the host goes on without the
//   answer. Where such a function is handed a signal, the signal aborts when the time is up. The host cannot stop code
//   that goes on: a toolkit heeds its signals.
// - A toolkit's function that throws, is too slow or answers what cannot be read fails what asked it, and the app and
//   the other toolkits go on.
// - Where a host call refuses, it throws or its promise rejects. The words of a refusal are for a person to read, and
//   may change in any version.
// - Where a comment says how much of a text or a list the host keeps, the host cuts the rest.

// A toolkit's main side runs in Node, whose types name `AbortSignal` where there is no DOM.
/// <reference types="node" />

import type { ZodRawShape, z } from 'zod'
import type {
  Alternate, BriefEntry, BuildProblem, BuildRecord, BuildState, CheckBuild, Feature, Frame, ItemInfo, JobEnd, MarkAnchor, MeasuredSize,
  Picture, Preview, ProjectRef, Ref, SceneContent, SceneControls, ShelfEntry, Stage, StageCamera, Surface
} from './common'

export type { ItemInfo, ProjectRef } from './common'

/** One thing a toolkit needs on this computer, and whether it is there. */
export interface ReadinessCheck {
  /** The toolkit's own name for the check, once in an answer. The host reads nothing into it. */
  id: string
  /** What the person reads, whether it passed or not. The agent reads it of one that failed. */
  label: string
  ok: boolean
  /** What was found, such as a version. */
  found?: string
  /** What the person can do about it. */
  fix?: string
  /** A button beside the check, such as "Make it now". What it does is registered with `readiness.onAction`. */
  action?: { id: string; label: string }
  /**
   * The id of another check of the same answer that has to pass before this one can be judged. It counts only while this
   * check and that one are not ok: the person is then told it waits, and is shown no fix and no button for it, and a
   * refusal tells of the check at the end of the chain. It changes nothing about what runs. One that names no check of
   * the answer, or that goes round in a circle, is ignored.
   */
  waitsFor?: string
  /**
   * This fails because a first-run step has not been done, and its `action` does it. When every check that stands in
   * the toolkit's way (a failed required one, or the end of its chain) says so, the person and the agent are told the
   * toolkit is not set up yet rather than that it failed. It needs an `action`: without one it is ignored.
   */
  setup?: true
  /**
   * What the person can do about it themselves, folded under the check until they ask (Since 1.2): a label, a line of
   * what is wrong, and steps, each with the commands they run as they stand, which the room offers to copy. MOLDA runs
   * none of them. One that is not whole is left out, and the check stands without it.
   */
  how?: { label: string; intro: string; steps: Array<{ words: string; commands: string }> }
}

/** What a tool answers the agent. */
export interface ToolReply {
  /** The host passes on at most 8000 characters of it. */
  text: string
  /** The tool would not do what was asked; `text` says why. */
  refused?: boolean
  /** Pictures that go with the text. */
  images?: Array<{ data: Uint8Array; mimeType: 'image/png' | 'image/jpeg' }>
}

/** A tool the agent can call. */
export interface ToolDef<S extends ZodRawShape = ZodRawShape> {
  /**
   * Without the toolkit's id, which the app puts before it: the agent has it as `mcp__molda__<toolkit id>_<name>`. A
   * small letter, then small letters, digits and `_`; `<toolkit id>_<name>` is at most 52 characters.
   */
  name: string
  /** What the agent reads to choose the tool. */
  description: string
  /** The arguments the tool takes, as a zod 4 shape that can be written as JSON Schema; it takes no other. */
  input: S
  /** In the agent's context from the start, not only when it searches for it. */
  alwaysLoad?: boolean
  /**
   * Ids of this toolkit's readiness checks the tool needs. While one of them fails, by what the checks last found, the
   * app refuses the call in words, with the check's `label` and `fix`, and does not run the tool. Each must be in the
   * `optional` list given to `readiness.register` (a required check that fails stops every tool anyway): another id
   * fails the load.
   */
  needs?: string[]
  /**
   * Called with arguments that fit `input`, defaults filled in; a call that does not fit never reaches it. A throw is
   * answered to the agent as a refusal with the error's message. `signal` aborts when the agent cancels the call or
   * drops it, its session ends, the toolkit is released or switched off in the project while the call runs, or the
   * project closes. Once the call is answered it does not abort. The app waits for the answer all the same, with no
   * time limit: a tool that ignores the signal is answered as any other.
   */
  run(input: z.infer<z.ZodObject<S>>, ctx: { project: ProjectRef; signal: AbortSignal }): ToolReply | Promise<ToolReply>
}

/** What a toolkit adds to the agent's session. */
export interface SessionPart {
  /**
   * Lines added to each prompt of a session that started with the toolkit switched on in its project; '' for none. The host puts
   * the toolkit's name above them and cuts them to 2000 characters; all of a prompt's added lines, the host's own and
   * every toolkit's, are cut to 6000. It has 4 s: one that takes longer or throws adds nothing to that prompt.
   */
  promptContext?(project: ProjectRef, prompt: string): string | Promise<string>
}

/**
 * A process of the toolkit that the host owns, and whose pipes are the toolkit's to speak over, in any framing.
 *
 * It leads a process group of its own. The host ends it, with what is in its group, when the toolkit is released and at
 * a quit, in the way `dispose` does; when it exits by itself, what it left in its group is killed. A process that has
 * gone is not started again.
 */
export interface Engine {
  readonly stdin: NodeJS.WritableStream
  /** The host never reads it: what the engine says there waits for the toolkit to read it. */
  readonly stdout: NodeJS.ReadableStream
  /**
   * The last 200 lines the process wrote to stderr, each cut to its last 2000 characters. The host always reads stderr,
   * so the engine is never held up by it, and keeps it nowhere else. For a command that could not be run, it says why.
   */
  stderrTail(): string
  /**
   * Settles when the process has gone, whether or not its pipes have been read: its exit code, or the signal that ended
   * it; both null for a command that could not be run. It never rejects.
   */
  readonly exited: Promise<{ code: number | null; signal: string | null }>
  /**
   * Ends it: its input is closed; one still there after 2 s has its group sent SIGTERM, and after 2 s more SIGKILL.
   * Resolves once it has gone, or at the latest 2 s after the SIGKILL. In a container the SIGTERM is passed on to the
   * engine, and in place of the SIGKILL the container is killed by its name (5 s at most), then its client.
   */
  dispose(): Promise<void>
}

/** What a ref is, as the person and the agent read it. */
export interface Description {
  /** A few words. The host keeps 200 characters. */
  label: string
  /** One line. The host keeps 500 characters. */
  line: string
}

/** What a build of an item answers. */
export interface BuildAnswer {
  /**
   * false: nothing was made. The host records a failed build, and holds the agent's turn on it: once for each failed
   * build whose sources have not changed, asking the agent to fix it or say why not. true with problems of severity
   * `error`: made, with errors, shown with their counts and not held.
   */
  ok: boolean
  /**
   * One line for a person and the agent: what the build made, or why it did not. The host keeps 500 characters. A build
   * that throws has failed with the error's message as its verdict, and so has one whose answer cannot be read.
   */
  verdict: string
  /** The host keeps the first 100, so errors go first. `BuildRecord.counts` counts them all. */
  problems?: BuildProblem[]
  /**
   * What the scene draws of this build, as files inside `BuildContext.out`; on a failed build the last good one stays
   * drawn, marked stale. An ok build with no scene (or null) means the item has nothing to draw: the host removes what
   * it drew of the item before, not keeping it as stale. A path outside `out` fails the build. The host keeps the scene
   * in the build's record, and the folder of the item's newest good build, and draws it again when the project opens;
   * when that folder is gone, the item is built again.
   */
  scene?: SceneContent | null
  /**
   * Other contents of this build to look at in the item's own view (`Alternate`): at most 8, each with its `.glb`
   * inside `BuildContext.out`. The build fails, with why in its verdict, for a ninth, two of one name, a name or a label
   * or a legend that breaks its rule, a content with `refs` or `covers`, a path outside `out`, or alternates with no
   * `scene`. Empty is the same as none.
   */
  alternates?: Alternate[]
  /**
   * A picture for the item's card on the Map, in place of the picture the host takes of the item's scene: the whole path
   * of a `.png` or `.svg` file (lower case extension) inside `BuildContext.out`, at most 1 MiB, whose first bytes are
   * the type its extension says. The build fails, with why in its verdict, for a path outside `out`, one that is no
   * plain file or is a link, an empty path, a file over 1 MiB, or bytes that are not that type. The host keeps the file's path inside
   * the build's folder in the record (`BuildRecord.card`), and draws the card of the newest good build; where it cannot
   * be loaded the card shows what it would show with none. Absent or null is no card. Since 1.4.
   */
  card?: string | null
  /** What the build printed, for the agent. The host keeps the last 8 KB, in memory, until the item's next build. */
  output?: string
  /** What the toolkit wants of this build later: kept in its record, read only by the toolkit. JSON, at most 64 KB; more, or what is not JSON, fails the build. */
  data?: unknown
}

/** What a build is handed beside its item. */
export interface BuildContext {
  project: ProjectRef
  /** The record's number, if this build leaves one. A cancelled build takes none, so the next has the same number. */
  number: number
  /**
   * Aborts when the host cancels the build (newer changes make it stale, the item is deleted, the toolkit is switched
   * off or unloaded, the project is closed (but for a long kind's build, which goes on to its end), the app quits, an
   * item it reads lands a new good build, or the person cancels a long one) and when its time is up (10 minutes, or a long kind's `limitMinutes`), which records it as failed. For a cancelled build the host
   * still waits for `build` to return before it starts the item's next one; for one out of time it waits no longer. A
   * source that changed while `build` ran, which the host looks for when it returns, cancels it then too, after it has
   * answered: a toolkit that holds what a build made lets it go when this aborts. An answer may also be recorded as
   * failed with no abort, so what a toolkit keeps of a build it uses only for the record with that number and `status`
   * `ok`.
   */
  signal: AbortSignal
  /**
   * This build's own folder, empty, made by the host: `<project>/.molda/<toolkit id>/builds/<item id>/<number>/`. It is
   * where its files go. The host deletes it if the build is cancelled. Of an item's records the host keeps the folders
   * of the newest 5 and of the newest good one, and those a build that reads this item may still need (`KindDef.reads`),
   * and deletes the rest: a toolkit deletes none itself.
   */
  out: string
  /**
   * The source files of this build, by path inside the item, with their SHA-256: what goes in the record. These are the
   * files the host hashed for this build, so a build that reads only them is exactly what the history holds. One over
   * 2 MiB is here, though the history does not store it. A copy: changing it changes nothing.
   */
  sources: Readonly<Record<string, string>>
  /**
   * What the record's `skipped` will say: the matching files that are not in `sources` or `shared`, and those in them
   * that the history did not store, each with why. A source is listed by its path inside the item. An entry of a shared
   * file says `shared: true`, and lists it by its path from the project's folder: look for a source among those that do
   * not. Of the files past the first 2000, only the first is listed. A copy.
   */
  skipped: ReadonlyArray<{ path: string; why: string; shared?: true }>
  /**
   * The shared files of this build (`KindDef.shared`), by path from the project's folder, with their SHA-256: what goes
   * in the record's `shared`. Empty for a kind that shares none. A copy: changing it changes nothing.
   */
  shared: Readonly<Record<string, string>>
  /** The newest good build of each item `reads` named, by id, as it was when this build started. Read only; its folder stays until this build returns. */
  reads: Readonly<Record<string, CheckBuild>>
  /**
   * What the build is doing now, for the status line, the agent and its prompt. `fraction` 0 to 1. Cheap: call it
   * freely. The host keeps the newest line only, 200 characters of it, until the build ends, and tells the window at
   * most 4 times a second. A call after the build has ended or been cancelled is ignored.
   */
  progress(line: string, fraction?: number): void
}

/** What an item's build reads beyond its own sources (`KindDef.reads`). */
export interface Reads {
  /** Ids of other items of the project, at most 16, each of a kind that builds. */
  items: string[]
  /**
   * One of `items`: this item stands where that one stands, and moves with it. It has no frame of its own while this is
   * said: the agent's placing and `items.place` refuse it in words, and `items.frame` answers the other's. Where that
   * one is itself placed with a third, both stand where the third does. Where they go round in a circle, or the one
   * named has left the project, each stands at its own frame.
   */
  placedWith?: string
  /**
   * What a new good build of an item of `items` does to this one. `'build'`, the default, builds it again and cancels its
   * build that runs. `'wait'` does neither: the host builds it only for a change of its own sources, a
   * `builds.request`, the person's Rebuild and its first build, and a build of it that runs ends on what it was handed.
   * Meanwhile `BuildState.behind` names the items read that have a newer good build than the one its newest good build
   * read, and those it reads now that that build did not read and that have a good build, and the window says it is
   * out of date. For a build too long to start at each save of what it reads. The host keeps the folders of the builds
   * it read only while a build of it is on its way or runs: by the time it is built again they may have been pruned, so
   * such a kind keeps what it needs of a build it read (to compare frames, or to carry refs from) in its own build's
   * folder. Any other value is a fault of the item's own, as a bad answer is. Since 1.1.
   */
  onChange?: 'build' | 'wait'
}

/**
 * One line of what an item needs, as its kind answers `KindDef.needs`: something to buy, to order made, or to make.
 * The host never takes a line at its word. Since 1.4.
 */
export interface Need {
  /**
   * What the line is, for the toolkit's own use: 1 to 100 printable ASCII characters with no space
   * (`/^[\x21-\x7e]{1,100}$/`), each once in an answer. A line with a bad key, or one seen before in the answer, is left
   * out and counted in `ItemNeeds.leftOut`.
   */
  key: string
  /**
   * A word for the thing itself, which means the same in any item of any toolkit, such as `example:bolt`: whoever
   * gathers the needs of several items may add up the lines that share it. The host reads no meaning into it. Written as
   * `key` is; dropped from the line, with the rest kept, where it breaks that rule.
   */
  same?: string
  /**
   * A ref below the item that this line is about. Dropped from the line, with the rest kept, where the ref is not one
   * the kind's `lasting` keeps.
   */
  ref?: string
  /** Whether it is to be bought, ordered made, or made. A line with another group is left out. */
  group: 'buy' | 'order' | 'make'
  /** How many: a finite number above 0 and at most 1e9. A line whose count breaks that is left out. */
  count: number
  /** What `count` counts, one line of 1 to 20 characters; the host cuts it. Absent for pieces. */
  unit?: string
  /** What it is, one line of 1 to 120 characters, the host cutting longer. A line whose name is empty once made one line is left out. */
  name: string
  /** More about it, at most 2000 characters; the host cuts it. */
  words?: string
  /**
   * Where it comes from. `name` is 1 to 120 characters, and `id` the same, one line each and cut. `url` is an http or
   * https address of at most 2000 characters, and is dropped otherwise.
   */
  supplier?: { name: string; id?: string; url?: string }
}

/** What `MainHost.items.needs` answers: the needs of one build of an item. Since 1.4. */
export interface ItemNeeds {
  /** The number of the good build the needs were asked of. */
  build: number
  /** The lines the host kept, in the order the kind gave them: at most 500. */
  needs: Need[]
  /** How many lines of the answer were left out for breaking a rule, or for coming past the 500 kept. Absent when none. */
  leftOut?: number
}

/** A kind of item, and what the app asks the toolkit about one. */
export interface KindDef {
  /** A kind the manifest's `items` lists. */
  kind: string
  /** What the person reads. */
  name: string
  /**
   * The input a new item of this kind takes (the agent's, or `UiHost.items.create`'s), as a zod shape. The agent is told
   * each field's name and its `.describe()` text. Input that does not fit, a field the shape lacks included, is
   * refused in words, and no item is made. The host's own "New item" form draws no field of this shape: it makes the
   * item with `{}`, or with the one file `createPick` names, and lists a kind whose shape needs more as one to ask
   * Claude for.
   */
  createInput?: ZodRawShape
  /**
   * What the person picks to make an item of this kind in the host's own form: one file, whose whole path the host puts
   * in the input's field `key` before `createInput` reads it. The same rules as `UiHost.items.create`'s `pick`, which a
   * toolkit's own UI may still pass and which wins there. The kind needs a `createInput` with a string field `key`, or
   * the toolkit fails to load.
   */
  createPick?: { key: string; title: string; extensions: string[] }
  /**
   * Where a new item of this kind starts: true makes it a reference (`ItemInfo.reference`), such as a room or a bought
   * machine that nothing here makes. It says no more: the `reference` the agent's `item_new` and `UiHost.items.create`
   * take, beside the kind and the id, overrides it either way, and the person or the agent may change it later. It does
   * not change how the kind builds or what its items read.
   */
  startsAsReference?: boolean
  /**
   * The first files of a new item, by path inside its folder, written with `/`, each text or bytes. Called on an empty
   * folder, before the item is listed; the host does the writing, once the person has agreed where the chat's mode asks.
   * `input` is what `createInput` read, defaults filled in; `{}` for a kind with none. 30 s. A throw, no files, or a path
   * that leads out of the folder makes no item. A kind with no `create` makes no new item.
   */
  create?(
    item: ItemInfo,
    ctx: {
      project: ProjectRef
      input: Record<string, unknown>
      /**
       * True when the file in the pick's field was chosen by the person in the host's file dialog for this create (the
       * host's New item form, or `UiHost.items.create` with a pick), and they have said yes to the item. Absent for the
       * agent's `item_new`, whatever path its input names.
       */
      picked?: true
    }
  ): Record<string, string | Uint8Array> | Promise<Record<string, string | Uint8Array>>
  /**
   * What a ref of one of its items is; null for one it does not know, which the agent's showing and picturing then
   * refuse. 10 s, and a prompt that names a selected ref waits 1 s for the label before it gives the ref alone. With no
   * words from the kind, the host names the ref by its item, kind and toolkit.
   */
  describe?(ref: Ref, item: ItemInfo, ctx: { project: ProjectRef }): Description | null | Promise<Description | null>
  /**
   * What a ref of one of its items has for the host's link checks, in the item's frame, read from `ctx.build` only.
   * null for a ref it does not know; [] for one it knows that has none. At most 16 features. 10 s; `signal` aborts then,
   * and when the project closes. Not called for an item with no good build: the host answers that one `unchecked`
   * itself. A throw, too long, null or a feature that breaks a rule of `Feature` leaves the check `unchecked`, never
   * failing.
   */
  features?(ref: Ref, item: ItemInfo, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }): Promise<Feature[] | null>
  /**
   * What face a ref of one of its items is (`Surface`), in the item's frame, read from `ctx.build` only: what makes a
   * size the person measures on it exact. null for a face that is neither flat nor round, and for a ref it does not
   * know. 5 s; `signal` aborts then, when the toolkit is released and when the project closes. A throw, too long, or an
   * answer that breaks a rule of `Surface` leaves the size as MOLDA works it out from the mesh, with "≈", and says
   * nothing to the person. Not called for an item with no good build. The host keeps an answer by project, item, build,
   * ref and the toolkit's version, so it asks again for no more than that. A kind with none has every size of its items
   * from the mesh. Since 1.5.
   */
  surface?(ref: Ref, item: ItemInfo, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }): Promise<Surface | null>
  /**
   * What the shared scene draws of the item; null for nothing yet. It is for a kind with no builds: for a kind with
   * `build`, the scene is what its last good build answered. 30 s. The host asks when it needs to draw the item, after
   * `scene.changed` and at other times such as a change of the project's items, so it is cheap when nothing changed.
   */
  scene?(item: ItemInfo, ctx: { project: ProjectRef }): SceneContent | null | Promise<SceneContent | null>
  /**
   * Globs of the item's source files, matched against a file's whole path inside its folder, with `/`: `**` before a
   * `/` is any number of folders, `**` elsewhere is anything, `*` and `?` stay within one name, `{a,b}` is either; case counts. A change to one
   * starts a build. A kind has `sources` and `build` together, or neither. Names that start with a dot, `__pycache__`,
   * `node_modules` and `.venv` are passed over, and no link to a folder is followed. A matching file over 256 MiB, past
   * the first 2000, unreadable or a link out is no source, and is listed as skipped. The history stores each source of
   * 2 MiB or less. A file the build reads that is not a source starts no build, and the person's Go back leaves it as
   * it is.
   */
  sources?: string[]
  /**
   * Globs of files that every item of this kind is built from, though they are not in the item's folder: what the
   * project's items share, such as a `common/` folder their code imports. Written as `sources` are, but matched against
   * a file's whole path inside the project's folder. They never match inside an item's folder, whose files are that
   * item's, nor under `.molda/` or `exports/`. The names `sources` passes over hold here too. A shared file is a regular
   * file: a symbolic link that a glob matches is no shared file, wherever it leads, and is listed in `skipped` with
   * `shared: true`, not read.
   * A matching file is a source of every item of the kind: a change builds them all, once the changes have settled and
   * each in its turn. The host hashes it with each build (`BuildContext.shared`, `BuildRecord.shared`), keeps it in the
   * history under the same limits as a source, and counts it in the 2000 files. `builds.current` is false when one
   * differs from what a record was built from. Only for a kind with `sources`.
   *
   * In a 1.0 host, the person's Go back does not write a shared file, since that would change other items. Its plan lists
   * the shared files that differ from the build's and says they stay as they are, and the build that follows then has no
   * `backTo`. A later 1.y may offer to restore them.
   */
  shared?: string[]
  /**
   * Builds the item. The host calls it 300 ms after the last change to a source, when a project opens for an item whose
   * newest record does not match its sources or whose drawn build has lost its folder or files, when an item it reads
   * lands a good build, when the person asks for a rebuild and at `builds.request`. It does so whatever the readiness
   * checks say. An item has one build at a time: a change during one aborts it, and one more follows. Builds of
   * different items overlap, unless `atOnce` says otherwise. A build has 10 minutes, or a long kind's `limitMinutes`. See
   * `BuildRecord`.
   */
  build?(item: ItemInfo, ctx: BuildContext): Promise<BuildAnswer>
  /**
   * The most builds of this kind's items that run at once, over all projects, a whole number of at least 1; none: no
   * limit. A cancelled build keeps its place until `build` returns, and a `builds.hold` takes one too. Those that wait
   * start in the order they became ready; a change sends a waiting one to the back.
   */
  atOnce?: number
  /**
   * The items whose builds this item's build reads, from its sources. Asked when the project opens, after each change of
   * the item's sources and before its build is queued, and when the project's items change, a move of one included; 4 s,
   * and `signal` aborts then. What it answers holds until it is asked again.
   *
   * The host then: builds the item again after each new good build of an item it reads, unless it answered
   * `onChange: 'wait'`; does not start its build while one of those has a build on its way (`BuildState.waitsFor`);
   * cancels a build of it that runs when one of those lands a new good build, unless it answered `'wait'`; hands the build the newest good build of each (`BuildContext.reads`) and records their numbers
   * (`BuildRecord.reads`); counts a record as current only while those are still the newest good builds; and keeps the
   * folder of each build a running build was handed until that build has returned, whatever the newest 5 say. While a
   * build of the item waits or runs, it keeps too the folders its newest record, its newest good one and its last run
   * were handed.
   *
   * When it cannot build, the host does not call `build`, and what it does depends on whose fault it is:
   * - The item's own sources are wrong, which the agent can fix: `reads` throws or passes 4 s, names an item not in the
   *   project or one whose kind does not build, or the items read lead back to this one. The host records a failed
   *   build with why: a number, a record, and it holds the turn as any failed build does.
   *   That record has this one problem and `build` never runs, so a kind that wants its build to say every problem of a
   *   file it cannot read answers `{ items: [] }` for it here and throws nothing.
   * - The cause is outside the item: an item read has no good build yet and none on its way, or its toolkit is not
   *   loaded or is switched off. No record, no number, no hold: `BuildState.blocked` says it, and it clears by itself.
   */
  reads?(item: ItemInfo, ctx: { project: ProjectRef; signal: AbortSignal }): Promise<Reads>
  /**
   * Its builds may run for minutes. The host holds the agent's turn for one for 15 s as for any build, and then lets the
   * turn end instead of asking the agent to wait; the next prompt names it as still running, with its progress, and
   * says the agent may go on waiting. The prompt says how it ended once it has, and one that failed after the turn had
   * ended holds the next turn, as any failed build not yet answered does. The window offers Cancel beside it. A
   * person's Cancel leaves no record and no number, and the item is not built again until one of its sources changes,
   * an item it reads lands a good build, `builds.request` or the project is opened again. A build has 10 minutes, unless
   * `limitMinutes` says otherwise. One that runs when its project is closed, or another is opened, goes on to its end
   * and is recorded as any other; nothing else of that project starts meanwhile. From within its run what only reads
   * (`items.get`, `list`, `frame`, `builds.latest`, `state`, `current`, `out`, `storage.dir`) is answered as if the
   * project were open; what starts or writes throws or only logs, and a failure that is such a refusal (its error, a
   * cause of it, or its verdict or a problem says the refusal's words) is a cancel, with no record. What a build leaves
   * running keeps its mark while a build of that project goes on. A quit still ends it, after the person's yes, and so
   * does the open of another project where its toolkit, or one it uses, runs its engines in a container.
   */
  long?: true
  /**
   * With `long`, how long a build of this kind may run before the host stops it, in minutes: a whole number from 10 to
   * 720. Without it, 10. A build out of time is recorded as failed, and its words say the kind's minutes. `registerKind`
   * throws for another value, and for one with no `long`. Since 1.1.
   */
  limitMinutes?: number
  /**
   * Called once when the item is removed, its toolkit switched off in the project, or the project closed, after any
   * build of the item has ended, whether or not anything was built. A long build goes on after a close: `closed` comes
   * when it ends, and not at all when the project has been opened again by then. Until it returns, or its 5 s are up,
   * no build or hold starts in the item's folder. At a quit it is called and not waited for, and at an unload not at all: a
   * toolkit ends its processes in `deactivate` too.
   */
  forget?(item: ItemInfo, why: 'removed' | 'off' | 'closed'): void | Promise<void>
  /**
   * What an item needs, from one of its good builds: lines to buy, to order made and to make (`Need`), read from
   * `ctx.build` only. At most 500 lines are kept, and the host leaves out a line that breaks a rule of `Need` and
   * counts it in `ItemNeeds.leftOut`. 5 s, and `signal` aborts then, when the toolkit is released and when the project
   * closes. Not called for an item with no good build. A throw, too long, or an answer that is no list makes
   * `MainHost.items.needs` reject, in words, and is asked again the next time. The host keeps an answer by project,
   * item, build and the toolkit's version, so it asks again for no more than that. Since 1.4.
   */
  needs?(item: ItemInfo, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }): Promise<Need[]>
  /**
   * Says that the kind draws nothing: its items have no scene, no place in the Assembly and no picture taken of them,
   * and are never listed as not placed. Only `true` says it. The kind needs a view of its own in the manifest, and
   * `registerKind` throws for it with `scene`, and for any other value. A build of such a kind that answers a scene or
   * alternates fails. Since 1.4.
   */
  drawsNothing?: true
  /**
   * One line for the item's card on the Map: what the person should see of it at a glance, such as a count. The host
   * asks, and a kind never pushes it: when the project opens, when the toolkit is loaded or switched on in the open
   * project, after each build of the item ends (whatever its status, and a cancel too), and after
   * `MainHost.items.cardChanged`. Asks of one item never overlap: a reason that comes during an ask makes one more ask
   * after it. 2 s, and `signal` aborts then, when the toolkit is released and when the project closes. The host makes
   * runs of whitespace one space, trims it and keeps 60 characters, the last being `…` where it cut. null or empty is no
   * line. A throw, a slow answer or one that is not a string or null is no line, logged once, and says nothing to the
   * person. Since 1.4.
   */
  cardLine?(item: ItemInfo, ctx: { project: ProjectRef; signal: AbortSignal }): string | null | Promise<string | null>
  /**
   * Whether a ref's rest (what follows `<item>/`) names the same thing after another build. Pure and synchronous.
   * Without it, nothing below the item lasts. What does not last, the host drops from the selection at a new good build,
   * unless `carry` says what it became.
   */
  lasting?(rest: string): boolean
  /**
   * What changed between two builds of one item, from their records and folders: words, one fact to a line, and `data`
   * for the item's views in Compare (`ViewContext.compare`). The host keeps 200 lines of 500 characters. `data` is JSON
   * of at most 1 MB; what is larger belongs in a file the diff writes into `to.out` and names in `data`. Either build
   * may be the later one, and either may have failed. 30 s, and `signal` aborts only then. It does not take the item's
   * turn, and two may run on one pair at once: a file written into `to.out` is written under a name of its own and
   * renamed into place. With no `diff`, the host says that the toolkit has no words for what changed.
   */
  diff?(
    item: ItemInfo,
    from: { record: BuildRecord; out: string },
    to: { record: BuildRecord; out: string },
    ctx: { project: ProjectRef; signal: AbortSignal }
  ): Promise<{ lines: string[]; data?: unknown }>
  /**
   * Each ref of `from`'s build (a build of this item) as its like in `to`'s, or null for one with none. The host knows
   * which build each ref it holds is of (the selection, marks, link checks, and requirement params named in `refs`, for
   * the refs below the item that `lasting` does not keep), and asks with `from` that build and `to` the item's newest good
   * one, one call for each `from`: not only from the build before. So a ref held while the toolkit was off or failed is
   * carried when it is back. A ref whose `from` folder is gone is null, with no call. Asked after each new good build,
   * before older folders are pruned, when the person picks something of an older build, when the toolkit is loaded or
   * switched on again and when the project opens. 10 s; `signal` aborts then. A ref missing from the answer is null,
   * and after a throw, too long, or an answer that is not refs of this item or null, every ref of the call is. A ref
   * with no like leaves the selection, a mark keeps its point and old ref, and a check that names it reads `unchecked`.
   */
  carry?(refs: Ref[], item: ItemInfo, ctx: { project: ProjectRef; from: CheckBuild; to: CheckBuild; signal: AbortSignal }): Promise<Record<Ref, Ref | null>>
  /**
   * The person went back to `to`: its sources are in the item's folder again, and a new build (a new number, its record
   * saying it went back to `to.number`) follows. What the toolkit keeps of the item beside its sources may follow (from
   * `to.data`). Called once the files are written, before that build, and nothing is built in the folder until it
   * returns; 10 s, and `signal` aborts then. A throw is logged, nothing is undone and the build goes ahead. It must not
   * wait for a `builds.hold` of the item, whose turn cannot start.
   */
  wentBack?(item: ItemInfo, ctx: { project: ProjectRef; to: BuildRecord; signal: AbortSignal }): Promise<void>
}

/** What a requirement check answers. */
export interface CheckResult {
  /** `unchecked`: it cannot say yet, and `words` says why. */
  state: 'passing' | 'failing' | 'unchecked'
  /** One line, as `Verdict.words`. The host keeps 500 characters. */
  words: string
  /** A number the check measures, in mm when it is a length. */
  value?: number
}

/** A requirement of an item that the toolkit can check. A failing one never holds the agent's turn. */
export interface RequirementCheckDef<S extends ZodRawShape = ZodRawShape> {
  /** Small letters, digits and hyphens, a letter first; once per toolkit. */
  id: string
  /** A kind of this toolkit's: the check is offered for its items only. */
  kind: string
  /** What the person reads, such as "Fits within". */
  name: string
  /** What the agent reads to choose it and fill `params`. */
  description: string
  /** The shape of its params, as zod. An entry keeps its params: one whose params no longer fit reads `unchecked`. */
  input: S
  /**
   * Keys of `input` whose value is one ref of the item (a string) or a list of refs (strings), nothing nested: the host
   * carries them to each new good build (`KindDef.carry`). A key named here that `input` lacks, or that takes anything
   * else, fails the registration.
   */
  refs?: string[]
  /**
   * Reads `ctx.build` only. `params` fit `input`. 20 s; `signal` aborts then, at a release, at a project's close and
   * when the toolkit is switched off while it runs. Not called for an item with no good build: the host answers that one
   * `unchecked`, as it does a throw, too long or an answer it cannot read. The host runs it when the project opens, after
   * a good build of an item it checks, after a change of the project's items, places, links or toolkits, when the
   * entry's check is set or changed, when the agent asks and at `brief.checkAgain`. So it may be run at any time, and
   * changes nothing.
   */
  run(item: ItemInfo, params: z.infer<z.ZodObject<S>>, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }): Promise<CheckResult>
  /**
   * The params by which this check holds a size the person measured in MOLDA's view, or null where it has no check for
   * that size. MOLDA asks it when the person keeps a size as a requirement: the first check of the item's kind, in the
   * order registered, that answers makes the entry a checked one. It is asked only of a size whose ends are all of one
   * item of the check's `kind`. `target` is what the size is to be, in the size's own unit, and `tolerance` how far off
   * it may be. MOLDA also asks before the person presses, to say whether anything checks the size, with the size's own
   * value as `target` and no `tolerance`: fill in your own where there is none. It is synchronous and changes nothing. A
   * throw, or params that do not fit `input`, is no check, as null is. `ref`s of `size` that go into params named in
   * `refs` are carried to later builds as any are. Since 1.5.
   */
  fromSize?(size: MeasuredSize, held: { target: number; tolerance?: number }): z.infer<z.ZodObject<S>> | null
}

/**
 * Something a person takes out of MOLDA from one good build of an item: files in a set the host keeps. The host draws
 * the export page, makes each set's folder, keeps its record and prunes old sets.
 *
 * The names of its files carry no build number and no time: for the same options and pieces they are the same from build
 * to build. The person may save an export (its options and pieces) and run it again, or have it kept up to date, and the
 * host writes its files again under those names. It refuses a saved export whose names changed, and says which.
 */
export interface ExportDef<S extends ZodRawShape = ZodRawShape> {
  /** Small letters, digits and hyphens, a letter first, at most 40 characters; once per toolkit. */
  id: string
  /** A kind of this toolkit's: offered for its items only. */
  kind: string
  /** What the person reads, such as "Fab files for a board maker". 1 to 40 characters. */
  name: string
  /** One line of what it makes. */
  line: string
  /**
   * The options, each `z.number()`, `z.boolean()` or `z.enum([...])` with `.default(...)` and `.describe(label)`: the
   * export page draws a field for each. Another zod type fails the registration.
   */
  options: S
  /**
   * What the page says beside it for this item's build, such as which one fits how it is made; null for nothing. With
   * `suggest`, the page offers to save the export with those options and all its pieces, in one click; nothing is saved
   * until the person clicks. Where the host offers an item's usual export in one press, that is the first export
   * registered for the kind whose advice answers a `suggest` for the build, made with those options and all its pieces:
   * so suggest only where this export is what a person would most likely take of this build. 10 s, and `signal` aborts
   * then. The host keeps 300 characters of `line`.
   */
  advice?(
    item: ItemInfo,
    ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }
  ): Promise<{ line: string; suggest?: { options: Record<string, unknown>; pieces: 'all' } } | null>
  /**
   * The separate things of this build the export can make a file for, which the page lists with a tick each, all ticked
   * at first. A saved export of all of them takes in one that appears later. One of a chosen list keeps to it, and the
   * page says when the build has a piece the list leaves out, or lacks one it names. An export with no `pieces` has none
   * to choose. At most 2000, each `id` and `name` 1 to 200 characters. 10 s, and `signal` aborts then.
   */
  pieces?(item: ItemInfo, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }): Promise<Array<{ id: string; name: string }>>
  /**
   * Writes the files into `out`, which the host made empty, and names them: at least one, each by its path inside `out`
   * with `/`, a plain file that no link leads to. `options` fit the export's options, defaults filled in. `pieces` are
   * the ids of the ones to make a file for, of those `pieces` listed for this build; [] for an export with no `pieces`.
   * Runs as a job of the item (`MainHost.jobs`), with Cancel; `signal` aborts as a job's does, and `say` is a job's. A
   * throw, a cancel, or `files` naming what is not a file in `out`, makes no set: the folder is deleted and the job ends
   * with why. The same export, build, options and pieces asked for again answers the set there is, with no call.
   */
  make(
    item: ItemInfo,
    options: z.infer<z.ZodObject<S>>,
    ctx: { project: ProjectRef; build: CheckBuild; out: string; signal: AbortSignal; say(line: string): void; pieces: string[] }
  ): Promise<{ verdict: string; files: string[]; problems?: BuildProblem[] }>
}

/** A kind of shelf entry: a folder of files the shelf keeps across projects, and put into an item's folder. */
export interface ShelfKindDef {
  /** Small letters, digits and hyphens, a letter first; once per toolkit. */
  kind: string
  /** What the person reads. */
  name: string
  /** The item kinds of this toolkit an entry can be put into: at least one. */
  into: string[]
  /**
   * What the entry in `dir` is, or null for a folder that is none of this kind; `problems` are shown, not refused. 10 s,
   * and `signal` aborts then. When a folder is put on the shelf, the host asks about its copy, kind by kind in the
   * order registered, and the first that answers takes it. The entry's name is the one it was put by, not `name`; the
   * host keeps 2000 characters of `line`, with its blank lines between paragraphs and its lines that begin with `- ` as a
   * list (any other run of whitespace is one space), 300 of each problem, and 10 problems.
   */
  read(dir: string, ctx: { signal: AbortSignal }): Promise<{ name: string; line: string; problems: string[] } | null>
  /**
   * The folder inside the item that a copy goes in, such as `shelf/<id>`. Pure. Relative, with `/`, with no `..`, `.git`
   * or `.molda`. The host writes the copy there, replacing a copy of the same entry whole, and refuses over anything
   * else.
   */
  place(entry: ShelfEntry, item: ItemInfo): string
  /**
   * A picture of the entry for the Shelf room, from the entry's copy in `dir`, which it only reads. It writes what it
   * makes inside `out`, an empty folder the host made and deletes after, and answers a `Preview` of a file there, or
   * null for none. It is handed no project: the shelf is outside any. 30 s (`PREVIEW_TIMEOUT_MS`); `signal` aborts then,
   * when the toolkit is released and when the entry is no longer on screen. It is asked only for an entry on screen, in
   * the Shelf room or in the bar's overlay, one at a time over the whole app, and never while a build of this toolkit
   * runs or waits. The host keeps what it makes by the entry's id, its version and when that version was made, and by
   * the toolkit's version, so another version of either makes it again. A null, a throw, a slow answer or a file that
   * is not what the preview says shows the toolkit's logo in its place, logged and not told to the person. Without it
   * the entry shows the logo.
   */
  preview?(dir: string, out: string, signal: AbortSignal): Promise<Preview | null>
}

/** One entry of a library, as a search lists it. */
export interface LibraryEntry {
  /** Names the entry inside its library, for `describe` and `preview`: 1 to 200 characters, once in a search's answer. */
  id: string
  /** What the person reads, one line: 1 to 120 characters, which the host cuts. */
  name: string
  /** What is said of it beside its name, one line. The host keeps 300 characters of it. */
  line: string
  /** A heading to list it under, such as a standard's name: 1 to 60 characters, which the host cuts. The host keeps entries with the same one together. */
  group?: string
}

/**
 * A toolkit's own catalogue, which the person searches in the Shelf room and the agent searches with a read-only tool,
 * such as the stock items that come with the toolkit.
 *
 * A library is what the toolkit brings, never what the person made. What the person made and kept is the shelf's
 * (`ShelfKindDef`); a library holds none of it, is handed no project, and reads and writes nothing of one. Using an entry
 * writes nothing either: the host builds a sentence from `use` and puts it in the chat's box for the person to send.
 *
 * An entry may be a family made at a size that is asked for. `describe` then says its parameters in words, for a person
 * and for the agent alike; the host does not model them.
 */
export interface LibraryDef {
  /** Small letters, digits and hyphens, a letter first; once for each toolkit, and a toolkit has at most 8 libraries (`register` throws for a ninth). */
  id: string
  /** What the person reads, as the heading of its section. */
  name: string
  /**
   * Ids of this toolkit's readiness checks the library needs, as a tool's `needs` are: each is in the `optional` list
   * given to `readiness.register`. While one fails, the library is listed as not ready, with the check's `label` and
   * `fix`, and `search` is not called.
   */
  needs?: string[]
  /**
   * The entries whose name or line match `query` (the host trims it and cuts it to 200 characters; an empty one asks
   * for what the library lists first), best first. `ctx.limit` is at most 50: the host keeps the first 50 entries
   * whatever is answered, and `more` is how many matched beyond those that are answered, which the room and the agent's
   * tool word as "N more, narrow the search". There is no paging. 5 s (`SEARCH_TIMEOUT_MS`); `signal` aborts then,
   * when a newer search replaces this one, and when the toolkit is released. An answer that arrives after that is
   * dropped. A throw or one too slow shows the library as not answering, with no entries.
   */
  search(query: string, ctx: { limit: number; signal: AbortSignal }): Promise<{ entries: LibraryEntry[]; more?: number }>
  /**
   * What the entry is and how to use it. `words` says it for a person and for the agent: what it is, and for a family
   * the parameters it takes with their units and limits. At most 4 KB, which the host cuts. `use` is a sentence for the
   * agent, such as how to ask the toolkit for this entry at a size, which the host puts in the chat's box: 1 to 2000
   * characters on any lines, which the host cuts. 10 s
   * (`DESCRIBE_TIMEOUT_MS`); `signal` aborts then. A throw, or an entry that is not there, shows the person why in words.
   */
  describe(entryId: string, signal: AbortSignal): Promise<{ words: string; use: string }>
  /**
   * A picture of an entry, as `ShelfKindDef.preview` makes one, with the same rules and limits, asked for an entry on
   * screen. The host keeps it by the toolkit's id and version, the library's id and the entry's id. A family is
   * previewed at a size the toolkit picks. Without it an entry shows the toolkit's logo.
   */
  preview?(entryId: string, out: string, signal: AbortSignal): Promise<Preview | null>
}

/**
 * What a toolkit offers for a folder the person opens that has no `molda.json`. It is made of what is there: looking
 * writes nothing. The host drops an offer whole, and says why, for an item with no real folder, a bad, kept or repeated
 * id, or a kind the manifest does not list; an offer has at least one item.
 */
export interface FolderOffer {
  /** One line, such as "A folder of 6 notes". */
  says: string
  /** Each becomes an item of this toolkit, its folder the subfolder named by its id, which must be there. */
  items: Array<{ id: string; kind: string }>
  /** Subfolders it saw and does not take, each with why. */
  skipped: Array<{ folder: string; why: string }>
  /**
   * Called only after the person's yes, once `molda.json` lists the items: the toolkit copies what it keeps into its
   * storage and answers what the host writes for it. 60 s, and `signal` aborts then. If it fails, the items stay.
   */
  adopt(project: ProjectRef, ctx: { signal: AbortSignal }): Promise<Adopted>
}

/**
 * What the host writes for an offer, about the offer's own items only and checks of this toolkit only. What it cannot
 * write is left out, and the person is told which and why. Each entry and mark it writes is stamped
 * `adopted: <toolkit id>` beside `by`, and the person sees that the toolkit brought it. When two toolkits offer for one
 * folder, both offers are shown and the person takes any of them; an item id that a second offer taken names again is
 * refused, in that offer alone.
 */
export interface Adopted {
  /**
   * Entries of the brief on its items. A `check`, on a requirement, must name one of this toolkit's own checks for the
   * item's kind: another refuses the entry. A ref in a param named in the check's `refs` that is of one build was
   * named in none the host has seen, so the check is not run until it is set again.
   */
  entries: Array<{ item: string; kind: 'words' | 'requirement' | 'decision'; text: string; by: 'person' | 'agent'; check?: { check: string; params: Record<string, unknown> } }>
  /** Pins, as `UiHost.marks.add` takes them. One of the person's is a draft. */
  marks: Array<{ item: string; note: string; anchor: MarkAnchor; by: 'person' | 'agent' }>
  /** Where items stand in the project, by id. */
  frames: Record<string, Frame>
  /** What the person and the first prompt are told of the adoption, one line each. The host shows at most 20, and tells the prompt at most 600 characters. */
  lines: string[]
}

/**
 * What a toolkit is handed. Each toolkit has its own, and what it registers on it is its own: the host takes all of it
 * away when it releases the toolkit (an unload, or a start that failed), and every call on a released host throws.
 * Registering throws for what breaks a rule. What is said to be registered once is registered once.
 */
export interface MainHost {
  /**
   * This toolkit: its manifest's id and version, and `dir`, the folder this run loaded it from. The folder may be read
   * only, and may be another at the next start, so nothing that is kept names it.
   */
  readonly toolkit: { id: string; dir: string; version: string }
  /**
   * The project's items. `get`, `list`, `frame` and `place` throw (or, for `place`, reject) for a project that is not
   * open.
   */
  items: {
    /**
     * Once for each kind, which must be one the manifest lists. It throws for `sources` without `build` or the reverse,
     * for `shared` without `sources` or that is no list of globs, and for a bad `atOnce` or `createInput`.
     */
    registerKind(kind: KindDef): void
    /** The item of this id in the project, whichever toolkit's it is; null when there is none. */
    get(project: ProjectRef, id: string): ItemInfo | null
    /** All the project's items, of every toolkit. */
    list(project: ProjectRef): ItemInfo[]
    /**
     * Places one of this toolkit's own items in the project, as the agent's placing does. Rejects, in words, for
     * another toolkit's and for one placed with another (`Reads.placedWith`).
     */
    place(project: ProjectRef, itemId: string, frame: Frame): Promise<void>
    /** Where an item stands; of one placed with another, that one's. null for one not placed, or not there. */
    frame(project: ProjectRef, itemId: string): Frame | null
    /**
     * A source of one of this toolkit's own items as it is now, for a panel that shows the person what it says and lets
     * them change it (`writeSource`): its text, read as UTF-8 (a byte order mark kept in it), and the SHA-256 of its
     * bytes, which `writeSource` takes as `was`. `path` is its path inside the item, with `/`, and has to be a source by
     * the kind's `sources` as the host reads them: not a shared file, and not one it leaves out or does not keep in the
     * history (over 2 MiB, past the first 2000, unreadable, a link). It rejects, in words, for any other path, a file
     * that is not UTF-8, another toolkit's item, a kind with no `sources`, and a project that is not open. Since 1.3.
     *
     * `sha256` and what a build's record says of the file (`BuildRecord.sources`) are the same SHA-256 of its bytes, so
     * a toolkit may compare them to tell whether that build read the file as it is now.
     */
    readSource?(project: ProjectRef, itemId: string, path: string): Promise<{ text: string; sha256: string }>
    /**
     * The person's change to a source of one of this toolkit's own items, made in the toolkit's own panel: the host
     * replaces the file whole with `text`, as UTF-8, and the item is built as after any save. Since 1.3.
     *
     * The press is the person's yes: the host asks no second question. So call it only for what the person asked for, in
     * the handler of `ui.handle` that a control they pressed reached, after showing them what will change. Never on
     * load, on a timer, or to keep a file as the toolkit would have it. The host honours it only in a handler reached by
     * a `UiHost.call` made in the handler of the person's own act in the window (`UiHost.call` says when that is), while
     * that handler runs and the window still waits for its answer (30 s). From a tool's run, `activate`, another
     * toolkit's handler, a timer that outlives the handler or an engine's event, it rejects. The agent changes a file with
     * its own means, and is given no new one.
     *
     * - `path` is as `readSource` takes it, and the file has to be there: nothing is made or removed, and no other file is
     *   touched. `text` is at most 2 MiB as UTF-8, with no lone surrogate.
     * - `was` is the SHA-256 that `readSource` answered. Where the file's bytes are no longer those, as after a save of
     *   the agent's or of an editor since it was read, it rejects and writes nothing: read it again and show the person
     *   what it says now. So a save in between is never lost.
     * - Before the write the host keeps the bytes the file has in the project's history, so that they can be given back,
     *   and where they cannot be kept it rejects. The file is written whole or not at all, never through a link.
     * - It rejects while the agent's turn runs or waits for the person, while a job of the item runs, while a long build
     *   of it runs (`KindDef.long`: the person cancels it first, since a change would lose it), for a toolkit switched off
     *   in the project, an item that has gone, and a project that is not open or is closing. A build of the item that is
     *   not long is cancelled by the change, as by any save.
     * - The build that follows is the person's (`BuildRecord.cause`), and the agent's next prompt says once that the
     *   person changed the file in the toolkit's panel.
     *
     * It answers the SHA-256 of what the file has now, the `was` of a next change. A `text` whose bytes are the file's
     * already writes nothing and starts no build.
     */
    writeSource?(project: ProjectRef, itemId: string, edit: { path: string; text: string; was: string }): Promise<{ sha256: string }>
    /**
     * What one of the project's items needs, as its kind says (`KindDef.needs`), of its newest good build, or of build
     * `build` where it is given. Resolves null for a kind with no `needs`. It rejects, in words naming the item, for a
     * project that is not open, an item that is not there or is not ready (its toolkit missing, failed or off in the
     * project, its folder gone), an item with no good build, a `build` that is not a good build whose folder is kept, and
     * a kind whose answer throws, is slow (5 s) or is no list. Only answers are kept, so a rejection is asked again
     * next time. Since 1.4.
     */
    needs?(project: ProjectRef, itemId: string, build?: number): Promise<ItemNeeds | null>
    /**
     * The line of an item's card may have changed: the host asks `KindDef.cardLine` again, once, after any ask under
     * way. It throws for a project that is not open, an item that is not there, an item of another toolkit and a kind
     * with no `cardLine`. Since 1.4.
     */
    cardChanged?(project: ProjectRef, itemId: string): void
  }
  scene: {
    /**
     * The content of this item has changed: the host asks `KindDef.scene` again. It throws for what is no item of the
     * project; for a project that is no longer open it only logs, so long work may end late. A build needs none: the
     * host draws what a good one answers.
     */
    changed(project: ProjectRef, itemId: string): void
    /**
     * A picture of a view as the agent's `look` takes it, with these controls by item id. `view` is `map`, `assembly`,
     * `<item>` or `<item>/<view id>`. Each item `controls` names is drawn with the fields given and none of the others,
     * one it does not name with none, and only a 3D view takes any. They are for that picture only: the person's view
     * and its controls are left alone. It draws the main content, never an alternate (`Alternate`). It rejects, in
     * words, where the tool would refuse, and when there is no picture within 15 s.
     *
     * With a `stage` (since 1.4) it pictures the Assembly as the stage says (`Stage`): the items it names, moved,
     * hidden, emphasised and labelled as it asks. `view` is then `assembly`, and `controls` is not given; `ref` and
     * `camera` are not both given, as ever. A staged look follows none of the person's switches, Explode, selection or
     * marks and changes none of them. An item that cannot be drawn (not placed, not built, gone) is left out; it
     * rejects only where nothing in the stage can be drawn. It may be called from an export's `make`, from a job and
     * from a tool's run.
     *
     * `stage` is of the Assembly alone. `camera` and `size` (both since 1.4) are of a 3D view, which is the Assembly or
     * an item's `scene` view, with a stage or without one; a view that is not one rejects with either. `camera` is
     * where the view is looked at from, in millimetres in the project's frame, Z up; with none the picture is framed
     * as the Assembly is at first. `size` is the picture's width and height in pixels, whole numbers from 400 to 2000
     * each, 1280 by 800 where none is given, and the picture has it exactly. Each is refused, in words, where it is
     * not so.
     *
     * It needs the window to have the project on show, and rejects in words otherwise ("there is no window", "that
     * project is not on show"). An older MOLDA ignores `stage`, `camera` and `size` in `look` and pictures the view as it
     * has always, so a toolkit that passes any of them says `^1.4.0` in the `sdk` range of its manifest.
     */
    look(
      project: ProjectRef,
      spec: { view: string; ref?: Ref; controls?: Record<string, Partial<SceneControls>>; stage?: Stage; camera?: StageCamera; size?: { width: number; height: number } }
    ): Promise<Picture>
    /**
     * Takes the person to a view as the agent's `show` does (saying that the agent is showing it; one who is busy is
     * offered it instead, and the call resolves either way), with these controls set in the window, as `look` reads
     * them, where the person sees them and can clear them; items not named keep theirs. Only while a tool of this
     * toolkit's runs in the session (`ToolDef.run`): it rejects outside one, so a toolkit cannot say the agent is
     * showing something by itself. It rejects too where the tool would refuse.
     */
    show(project: ProjectRef, spec: { view: string; ref?: Ref; controls?: Record<string, Partial<SceneControls>> }): Promise<void>
  }
  /** What the person takes out of MOLDA from a build of one of this toolkit's items. */
  exports: {
    /** Once for each id. It throws for a kind that is not this toolkit's, an option of another zod type, or a definition that breaks a rule of `ExportDef`. */
    register<S extends ZodRawShape>(def: ExportDef<S>): void
  }
  /** `registerKind`: once for each kind. Its `into` names kinds the manifest lists. */
  shelf: { registerKind(def: ShelfKindDef): void }
  library: {
    /** Once for each id. It throws for a bad id, a `needs` that is not an optional check of this toolkit's, and a definition without a `search` and a `describe`. */
    register(def: LibraryDef): void
  }
  folders: {
    /**
     * Once. Asked, with the others' at once, after the person opens a folder that has no `molda.json`, and not about a
     * project the host has just made. null for a folder it does not know. 10 s, and `signal` aborts then; one that
     * throws or is too slow is passed over. It writes nothing.
     */
    recognize(fn: (dir: string, ctx: { signal: AbortSignal }) => Promise<FolderOffer | null>): void
  }
  /** The main side of the toolkit's UI. */
  ui: {
    /**
     * What the toolkit's UI asks with `host.call(op, body)`. Once per op. `body` is JSON of at most 4 MB, as the UI sent
     * it: check it as any input. `project` is the open one, null for none. The answer is JSON of at most 4 MB too. 30 s.
     * A throw fails the UI's call with the error's message.
     */
    handle(op: string, fn: (body: unknown, ctx: { project: ProjectRef | null }) => unknown | Promise<unknown>): void
    /** Heard by the toolkit's UI through `host.on(event)`, if it listens then: nothing is kept for later. It throws for a body that is not JSON or is over 4 MB. */
    send(event: string, body?: unknown): void
  }
  views: {
    /**
     * The options `look` may pass to the `capture` of this view, named by its kind and its id as the manifest's
     * `views` has it; once for each view, and a view with none takes none. The host refuses options that do not fit,
     * one the shape lacks included, before the view hears of them. The agent is not shown the shape: a skill says what
     * a view takes.
     */
    captureOptions(kind: string, viewId: string, input: ZodRawShape): void
  }
  readiness: {
    /**
     * Once. The host runs `check` when it starts, when the toolkit is started later, when the person asks and after an
     * action. It has 20 s. Once a run finds a required check failed, or ends with no answer, the host runs none of the
     * toolkit's tools and answers each call with why. Before the first answer, and while the checks run again, the
     * tools run (what a tool's `needs` is refused for goes by what was last found, also then). Builds run whatever the
     * checks say. `optional` lists the ids of the checks that may fail: a failed one stops no tool but those that name
     * it in `ToolDef.needs`, and leaves the toolkit ready. It is shown as missing, with its `fix` and action. An
     * optional id that an answer has no check for counts as missing. A check function that throws, takes too long or
     * answers no list of checks leaves the whole toolkit without an answer, optional ids or not. A toolkit that
     * registers none is ready.
     */
    register(check: () => Promise<ReadinessCheck[]>, opts?: { optional?: string[] }): void
    /**
     * Runs only when the person presses a check's action. `say` adds a line under the button. The checks run again
     * after. Once for each id. An action has no time limit.
     *
     * One action runs at a time for a toolkit: a press meanwhile is ignored. The newest 200 lines are kept, each cut at
     * 2000 characters, and they stay under the check until its next action. `signal` aborts when the person presses
     * Cancel, the toolkit is released or the app quits; the button stays busy until `run` ends, so it must heed it.
     * A throw is said as the last line.
     */
    onAction(id: string, run: (say: (line: string) => void, signal: AbortSignal) => Promise<void>): void
  }
  /**
   * The builds of the open project's items, any toolkit's. All throw for a project that is not open, or an item it does
   * not have, but `request`, which for a project that is not open only logs.
   */
  builds: {
    /** The item's last records, newest first, at most `most` (default 1). Copies. */
    latest(project: ProjectRef, itemId: string, most?: number): BuildRecord[]
    /**
     * Build the item now, as if its sources had changed: also after a person's Cancel of a long one. `note` says why in
     * your words, such as what was set. The host keeps it as one line of at most 200 characters, shows it as given
     * after who asked and never reads it. You do not say who asked: the host takes it from the call you are in
     * (`BuildRecord.cause`). From inside a tool's run it is the agent, from inside a handler of `ui.handle` the person,
     * and your toolkit when the host cannot tell the call it began in, as with an engine's event.
     */
    request(project: ProjectRef, itemId: string, opts?: { note?: string }): void
    /** How the item's builds stand, a build on its way included. */
    state(project: ProjectRef, itemId: string): BuildState
    /**
     * Whether the item's sources are still those this record was built from, by the host's own rules, and what it read
     * is still the newest good build of each. false too when it cannot tell, as for an item nothing builds.
     */
    current(project: ProjectRef, itemId: string, record: BuildRecord): Promise<boolean>
    /** The folder of a build of the item, if it is still there. The host may prune it at any later build. */
    out(project: ProjectRef, itemId: string, number: number): string | null
    /**
     * Runs `fn` with the item's turn in the queue, so that no build of it runs meanwhile, and answers what `fn` does: no
     * number, no record and nothing shown, and a build that comes meanwhile waits. It waits behind a running build and
     * what is queued before it, and counts toward the kind's `atOnce`. `fn` has 2 minutes from when it starts: then
     * `signal` aborts, the call rejects and the turn is free, though `fn` may still run. `signal` aborts too when the
     * item is removed, the toolkit is switched off or the project closes. It rejects, and `fn` never runs, for an item
     * nothing builds. A hold asked for from inside a hold or a build of the same item waits for itself. A source may
     * change during a hold: ask `current` after, where it matters.
     */
    hold<T>(project: ProjectRef, itemId: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T>
  }
  jobs: {
    /**
     * A long piece of work of one item that is no build, one at a time for an item. No change to a source starts one, no
     * build waits for it and it holds no turn. It is shown with Cancel and the last line it said; `say` adds a line,
     * of which the newest 200 are kept, each cut at 2000 characters, and the host keeps 80 characters of `label`.
     * `signal` aborts when the person presses Cancel, the app quits or fails, the toolkit is released or switched off in
     * the project, the item is removed or the project closes. 10 s after that the host gives up on a job that has not
     * ended. A job that runs has no time limit. The next prompt is told how it ended, once. Jobs are kept in memory
     * only: none is there after a restart.
     *
     * Rejects at once, in words, for a job the app will not start (the item has one, an empty label, no such item, a
     * toolkit switched off, a quit), and `fn` is not called. One it accepts is answered with `{ done }` while it runs:
     * `done` settles with how it ended, with what `fn` answered, or rejecting when `fn` throws or answers no verdict,
     * or when the app gives up on it. A `done` nobody looks at is no unhandled rejection.
     */
    run(
      project: ProjectRef,
      spec: { item: string; label: string },
      fn: (say: (line: string) => void, signal: AbortSignal) => Promise<JobEnd>
    ): Promise<{ done: Promise<JobEnd> }>
    /** The job that runs on the item, with the lines it has said; null for none. A copy. */
    state(project: ProjectRef, itemId: string): { label: string; startedAt: string; lines: string[] } | null
  }
  /**
   * What this toolkit publishes for the toolkits that depend on it. Once, and before `activate` has returned (or its
   * promise settled), so that it is there when they start; later it throws.
   */
  provide(api: object): void
  /**
   * The api a toolkit this one lists in `dependsOn` provided, the object itself; null when it provided none. It throws
   * for a toolkit not in `dependsOn`. The host publishes no types: `T` is what this toolkit says it is.
   */
  use<T = unknown>(toolkitId: string): T | null
  /**
   * `register`: a tool for the agent. It throws for a name that breaks the rule or is taken, and for an input that
   * cannot be written as JSON Schema. A session has the tools of the toolkits that were on when it started, for as
   * long as it lasts.
   */
  tools: { register<S extends ZodRawShape>(tool: ToolDef<S>): void }
  /** The project's brief, as it bears on this toolkit's items. A toolkit neither writes nor changes an entry here. */
  brief: {
    /** Once for each id, for a kind of this toolkit's. */
    registerCheck<S extends ZodRawShape>(def: RequirementCheckDef<S>): void
    /** The entries that apply to the item, its own and its links', oldest first. A copy. It throws for a project that is not open or an item it does not have. */
    list(project: ProjectRef, itemId: string): BriefEntry[]
    /**
     * The checks of the item's entries and links run again, as after a good build: something they read has changed. For
     * a project that is not open it only logs.
     */
    checkAgain(project: ProjectRef, itemId: string): void
  }
  session: {
    /** Once. */
    contribute(part: SessionPart): void
  }
  storage: {
    /**
     * `<project>/.molda/<id>/...`, made if missing: the one place in a project a toolkit writes of its own accord (a
     * build's folder and an export set's, which are under it, are handed to it). Each name is one folder; none may lead
     * out, and no link is gone through. `builds` as the first name is refused: it is the host's, for build folders (`BuildContext.out`,
     * `builds.out`), and `exports` is too, for export sets (`ExportDef.make`). No item has either id, so a folder named
     * by an item's id is never one of them. It rejects for a project that is not open. Of what the toolkit writes there,
     * the host deletes nothing, at the toolkit's removal neither.
     *
     * What the host adds under `.molda/` in a 1.y, in a toolkit's folder too, has a name with an underscore first, which
     * no toolkit id and no item id can be. So a first name that starts with an underscore is refused, and a toolkit gives
     * no folder or file of its own there such a name.
     */
    dir(project: ProjectRef, ...inside: string[]): Promise<string>
  }
  cache: {
    /**
     * `<MOLDA's cache folder>/toolkits/<id>/...`, made if missing: what this toolkit keeps on this computer that may be
     * deleted with no loss, such as downloads and lookups. It is for all projects, and the person or the system may
     * delete it at any time. Each name is one folder; none may lead out, and no link below the toolkit's folder is gone
     * through. Removing the toolkit leaves it.
     */
    dir(...inside: string[]): Promise<string>
  }
  engine: {
    /**
     * Starts a process the host owns (`Engine`). `command` is the program and its arguments, run with no shell. `cwd` is
     * the toolkit's folder when not said. `env` is added to the environment the app itself has, less what is only the
     * app's own. It throws for a command that is no list of strings, once the toolkit is released and while the app
     * quits; a program that cannot be run does not throw, and `Engine.exited` and `Engine.stderrTail` say it.
     *
     * Where the engine runs in a container (`where`, SDK 1.2) the command is run in the toolkit's image, as one `run` of
     * Docker or Podman: with the person's user, no network unless the manifest's `container` says so, its home under the
     * toolkit's cache folder, and `env` as its whole environment beside that home. It sees the toolkit's folder, the open
     * project's folder (read only), the toolkit's folder in its `.molda/` and its cache folder, each at the path it has
     * here, and what `reads` (read only) and `writes` name, whole paths of files or folders, each mounted at its own path.
     * Since 1.2. One of those that is not there, is a link or is the home folder or holds
     * it makes `start` throw before anything runs, in words that name it by its place in the list. Natively both are
     * passed over. A container's engine is mounted with the project that was open when it started, so MOLDA ends it when
     * that project closes, or when a long build of it that goes on after the close has ended. One started with no
     * project open, or for another project than the one that opens, is ended when a project opens, unless a long build
     * of its project goes on; start it again when you next need it. An engine started in an image that was made from
     * another `uv.lock` than the project's your last `python` or `sync` named runs nothing: it ends at once, and
     * `stderrTail()` says why. So does one whose image the runtime could not be asked about.
     */
    start(spec: { command: string[]; cwd?: string; env?: Record<string, string>; reads?: string[]; writes?: string[] }): Engine
    /**
     * The command and environment, for `start`, that run a Python module of the toolkit with uv, in the toolkit's own
     * environment on this computer, which is outside its folder. Pass both to `start`. `project` is the Python
     * project's folder, relative, which must be there inside the toolkit.
     *
     * The Python project itself is never installed in the environment: the module is run from the project's `src/`, or
     * from the project's folder when it has no `src/`, which is put on `PYTHONPATH`. So an engine has no console
     * scripts and no `importlib.metadata` of itself. An engine that starts another program takes `PYTHONPATH` out of
     * that program's environment.
     *
     * With `sync` left out or true, uv may download and install what the project depends on before it runs the module.
     * `sync: false` has uv change nothing there, and throws when the environment is not made, in words that tell the
     * person to make it, instead of letting uv make an empty one. One that is made but not current is run as it is. Its
     * environment also sets `UV_OFFLINE=1`, so uv does not reach the network, in this command or in one the engine
     * runs.
     *
     * In a container (SDK 1.2) the answer runs the module with the image's own Python, `/opt/venv/bin/python`, with
     * `PYTHONPATH` as above and nothing of uv: `sync` is passed over, since there is nothing to sync. `reads` and
     * `writes` are handed back in the answer, for `start`.
     */
    python(spec: { project: string; module: string; args?: string[]; sync?: boolean; reads?: string[]; writes?: string[] }): {
      command: string[]
      env: Record<string, string>
      reads?: string[]
      writes?: string[]
    }
    /**
     * The toolkit's own environment on this computer, and its folder. `made`: `sync` has ended well there, and no later
     * one is under way or ended otherwise. `current`: the `uv.lock` it was synced from is still what it was then. It is
     * kept when the toolkit is removed.
     *
     * In a container (SDK 1.2) it is the image: `made` while it is here for this computer's platform, `current` while it
     * was made from the `uv.lock` of the project the last `sync` or `python` named (its label `me.luisg.molda.lock`), and
     * `dir` is `/opt/venv`, inside it. Where neither has named a project yet, as at a first check in a new profile, an
     * image made from a `uv.lock` in the toolkit's folder, or in one up to three folders below it, is current. `problem` says why it is not, and `image` what it
     * is. Where the runtime could not be asked, `made` and `current` are false and `problem` says that.
     *
     * `asked: false` (SDK 1.4) is there when nothing is known of the image: no runtime was found, or it did not answer,
     * or what it answered cannot be read. `problem` then has the reason. `made: false` does not mean the image is
     * missing there, so don't offer to get it. Left out, `made` and `current` are about the image, as before. A MOLDA
     * before 1.4 never sets it.
     */
    environment(): Promise<{
      made: boolean
      current: boolean
      dir: string
      /** In a container (1.4): there, and false, when the runtime gave no answer about the image. */
      asked?: false
      /** In a container (1.2): why it is not made or not current, for the person. */
      problem?: string
      /** In a container (1.2): the image, by digest, about how many megabytes the manifest says a pull is, and its size in bytes once it is here. */
      image?: { ref: string; megabytes?: number; bytes?: number }
    }>
    /**
     * Makes the toolkit's environment from the `uv.lock` of its Python project, with what the project depends on and
     * not the project itself: a `uv sync --frozen`, which may download packages, so it is for a person's action
     * (`readiness.onAction`). `project` is as for `python`. `say` is told each
     * line uv prints. From the start until uv ends well the environment is not made. Rejects with what uv last said
     * when it fails; `signal` ends it, as do the toolkit's release and a quit. One at a time for a toolkit: another
     * meanwhile is rejected.
     *
     * In a container (SDK 1.2) it pulls the image instead, by its digest, saying the runtime's lines, and rejects when the
     * image that came was made from another `uv.lock` than the project's. Nothing but this pulls an image.
     */
    sync(spec: { project: string }, say: (line: string) => void, signal: AbortSignal): Promise<void>
    /**
     * Whether there is a uv the host can run, and the version it says, if it says one within 3 s. `bundled` is there,
     * and true, when the uv the host runs is the one that came with the app.
     */
    uv(): Promise<{ found: boolean; version?: string; bundled?: true }>
    /**
     * Where the toolkit's engines run on this computer (SDK 1.2): `container` where the person chose that for it in the
     * Toolkits room and its manifest's `container` has an image for this platform, else `native`. It may change while
     * the toolkit runs: the host then ends its engines and runs its readiness checks again, so a check asks it each time.
     */
    where?(): 'native' | 'container'
    /**
     * The container runtime this computer has (SDK 1.2): Docker, else Podman, kept for the run once found. `usable`: it
     * answers now (its daemon runs, or Podman is set up), within 5 s; `problem` says what it said where not.
     */
    runtime?(): Promise<{ found: false } | { found: true; kind: 'docker' | 'podman'; version?: string; usable: boolean; problem?: string }>
  }
  /** Writes a line to the app's log, under the toolkit's id. The person is not shown it in the window. */
  log(message: string): void
}

/**
 * What a toolkit's main module exports. The module is one bundled ES module (`ToolkitManifest.main`), and is trusted
 * code: it runs with the app's rights.
 */
export interface ToolkitMain {
  /**
   * Called once at each start of the toolkit, after those it depends on have started: here it registers what it offers.
   * 10 s, the module's import with it. One that throws or takes longer leaves the toolkit failed, and the host takes
   * away what it registered; the others load.
   */
  activate(host: MainHost): void | Promise<void>
  /**
   * Called when the toolkit is unloaded and at a normal quit, where all are called at once, after the sessions have
   * ended and before the host ends the engines. 5 s. The toolkit ends here what it started by itself. A failed exit
   * and a crash call none, so a process it spawned itself must also notice that the app has gone.
   */
  deactivate?(): void | Promise<void>
}
