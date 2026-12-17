# Writing a toolkit

A toolkit is written against the SDK, which is at 1.0 and follows semver. [Versions](#versions) says what that means
for your toolkit. The SDK's source is in [`sdk/`](../sdk/src), and the doc comments there are part of the contract, as
this guide is.

`@molda/sdk` isn't on npm. Each version is a file on a release of MOLDA's repository, tagged `sdk-v<version>`, and
you install it by its address:

```sh
pnpm add -D https://github.com/luisg0nc/molda/releases/download/sdk-v1.0.0/molda-sdk-1.0.0.tgz zod
```

For another version, change the number in both places: `sdk-v<version>/molda-sdk-<version>.tgz`.

The `@molda` name on npm belongs to someone else, so never install `@molda/sdk` from the npm registry. In your
`package.json` the dependency is the address itself. A version range there would send pnpm to the registry.

## What a toolkit is

A toolkit teaches MOLDA one domain. It is a folder with a manifest, `toolkit.json`, and any of these:

- a main module, which runs in the app's main process and registers what the toolkit offers, such as tools;
- a UI module, which runs in the app's window and draws the views of the toolkit's items;
- skills, which tell the agent what it needs to know about the domain;
- sub-agents, which the session can hand a narrow job to;
- engines, which are processes of the toolkit's own that its main module starts.

[`toolkits/example/`](../toolkits/example) has one of each and builds nothing real. It also has a panel, runs a
[job](#hostjobs) and [publishes an interface](#hostprovide-and-hostuse). Copy it to start your own. Then
change the `id` and `name` in `toolkit.json`, the `name` in `package.json`, and everything in it that says `example`.
Its `package.json` names the SDK by the release's address, and your copy keeps it. Inside MOLDA's repository, an
override in `pnpm-workspace.yaml` links the example itself to the repository's `sdk/`.
For a toolkit that [builds](#builds) its items, read [torno](https://github.com/luisg0nc/torno), where a part is a Python
model, or [pino](https://github.com/luisg0nc/pino), where an item is a circuit board that KiCad builds. For one that builds
on another toolkit's items, read [limite](https://github.com/luisg0nc/limite), which checks how strong a torno part is, or
[tunel](https://github.com/luisg0nc/tunel), which studies the flow of air round one. For one that gathers what every
item needs, read [guia](https://github.com/luisg0nc/guia). See
[The toolkits that come with MOLDA](#the-toolkits-that-come-with-molda).

```
toolkits/example/
  toolkit.json                    the manifest
  package.json  tsconfig.json
  build.mjs                       bundles the two modules into dist/main.js and dist/ui.js
  main/index.ts                   the main module
  main/exports.ts                 two exports of a note
  main/lines.ts                   speaks to the engine, a line of JSON each way
  ui/index.ts                     the UI module: a view, a panel, three scene tools and a layer
  icons/                          the tools' icons: build.mjs copies them into dist/icons/
  noteAssets.mjs                  makes what the 3D view draws of a note: build.mjs writes it into dist/assets/
  engine/echo.mjs                 an engine
  skill/example-notes/SKILL.md    a skill
  agents/counter.md               a sub-agent
  main.test.ts  ui/index.test.ts  activate the two modules against a fake host
  main/sdkPin.test.ts             checks that the SDK's address in package.json fits the range in toolkit.json
```

The person switches toolkits on and off for each project. A session gets the tools, skills, sub-agents and prompt
lines of those that are on when it starts, so a change reaches the agent at the next session start. Your main module
stays loaded either way.

A toolkit never imports a file of the app. It reaches MOLDA through one object, the `MainHost` its `activate` is
handed. The example imports only types from `@molda/sdk`.

## The toolkits that come with MOLDA

torno, pino, limite, tunel and guia each have a repository of their own. MOLDA's `toolkits.lock.json` pins a release of
each, and `pnpm install` in MOLDA's repository fetches them into `toolkits/`.

[guia](https://github.com/luisg0nc/guia) builds no shape. Its booklet [draws nothing](#a-kind-that-draws-nothing), has no
engine and is written in TypeScript alone. It [reads](#items-that-read-other-items) other items as a
[reader that waits](#a-reader-that-waits-to-be-asked), asks each [what it needs](#what-an-item-needs), and adds it up into
one list. Its page draws [a staged Assembly](#a-staged-assembly) for each step, changes its own file
[for the person](#changing-a-source-for-the-person), puts a line and a picture on its [card](#the-map-card) and
[exports](#exports) a web page. Its manifest says `startsOff`. Read it if your toolkit works over the whole project
rather than one shape.

torno and pino both build items from Python files and draw them in the shared scene, but they use the SDK differently.
limite builds on torno's parts: a study names one, what holds it and what pushes on it, and its build meshes the part
with gmsh and solves it with CalculiX. pino has a UI
module for a board's Schematic and Board views and the panels beside them. Both views put the build's findings and the
marks over their drawing and give `look` a picture of it, so they're worth reading if you're writing a view. The
[Board view](https://github.com/luisg0nc/pino/blob/main/ui/board/view.ts) draws the board on a canvas. The
[Schematic view](https://github.com/luisg0nc/pino/blob/main/ui/sheet/view.ts) puts the build's own SVG in the page, after
[rebuilding it](https://github.com/luisg0nc/pino/blob/main/ui/sheet/clean.ts) from the elements and attributes it allows. torno adds no view of
its own to a part, which is drawn in the shared 3D view. Its [UI module](https://github.com/luisg0nc/torno/blob/main/ui/index.ts) registers
panels, [scene tools](#scene-tools) and 3D layers instead.

On a part, torno has these panels:

- [Parameters](https://github.com/luisg0nc/torno/blob/main/ui/panels/params.ts), with a [layer](https://github.com/luisg0nc/torno/blob/main/ui/layers/drives.ts) that tints
  what a value drives.
- [Checks](https://github.com/luisg0nc/torno/blob/main/ui/panels/checks.ts), which reads a build's `facts.json` and selects a part when you press
  a row. The sizes shown on the part are listed under it.
- [Meshes](https://github.com/luisg0nc/torno/blob/main/ui/panels/scan.ts), which lists the project's meshes.

And one [scene tool](#scene-tools), [Layout](https://github.com/luisg0nc/torno/blob/main/ui/tools/layout.ts), a choice that draws the part assembled
or as it prints.

Section, Measure and Explode are MOLDA's own, on every 3D view it draws, so a toolkit doesn't bring them. torno gives
them its exact faces ([Faces, for exact sizes](#faces-for-exact-sizes)) and the check a size is kept by. Two of its layers draw what Claude shows: the
[section layer](https://github.com/luisg0nc/torno/blob/main/ui/layers/section.ts) the cut faces of a plane Claude set through the
[scene controls](#scene-controls), and the [dimensions layer](https://github.com/luisg0nc/torno/blob/main/ui/layers/dimensions.ts) sizes.

torno's second kind of item, a [mesh](https://github.com/luisg0nc/torno/blob/main/main/scans/kind.ts) (the kind `scan`), has no builds. It is drawn by
[`scene`](#scene-content) from files a [job](#hostjobs) writes into torno's storage, and it is
[made with input](#items-made-with-input), the path of a file. It has a panel of its own, and its
[layers](https://github.com/luisg0nc/torno/blob/main/ui/layers/align.ts) take the clicks that place it.

torno also [publishes an interface](#hostprovide-and-hostuse), [`TornoApi`](https://github.com/luisg0nc/torno/blob/main/main/api.ts), written for
any toolkit that depends on it. It can ask for a part's newest good build (`latest`), how the part is made
(`making`), a STEP file of a build (`step`), the geometry of a face (`face`), and the like of a ref on a later build
(`carry`). It answers in plain JSON, in millimetres, in the item's frame. A toolkit that uses it declares the types for
itself.

limite has no views of its own either. A study has a [Result panel](https://github.com/luisg0nc/limite/blob/main/ui/panel.ts) and a
[3D layer](https://github.com/luisg0nc/limite/blob/main/ui/layer.ts) with the loads, what holds the part, and a probe under the pointer. A study
[reads](#items-that-read-other-items) its part and is [placed with](#placed-with-another-item) it. Its scene
[covers](#content-that-covers-another) the part's, colours it by stress with a [legend](#legends), and shows how it
bends. limite uses `TornoApi` and declares the types again in [`torno.ts`](https://github.com/luisg0nc/limite/blob/main/main/torno.ts). Neither
polls. The layer draws [the build its scene gives it](#layers-and-hostscenethree), and the panel asks again when
[`builds.on`](#how-builds-stand) says a build of the part has ended. Turning a part starts no build, and MOLDA has no
event for it. It does call a study's [`reads`](#items-that-read-other-items) after a move, so limite looks there at how
the part stands, and [`ui.send`](#hostui) tells an open panel to ask again.

tunel also builds on torno's parts. A flow study names one or more of them, and the wind and the ground, or for air through a
part the openings of one body. Its build runs gmsh and OpenFOAM as programs of their own, and is [long](#long-builds): it
has `limitMinutes` of 240. Like limite's, its study [reads](#items-that-read-other-items) its parts and is
[placed with](#placed-with-another-item) the first, and its scene [covers](#content-that-covers-another) theirs and
colours it by pressure, with a [legend](#legends). It has no views of its own either: a
[Result panel](https://github.com/luisg0nc/tunel/blob/main/ui/panel.ts), a
[3D layer](https://github.com/luisg0nc/tunel/blob/main/ui/layer.ts) with the arrows, a probe under the pointer and a Cut
switch in the view's bar. What it reads of a part's move depends on the study's mesh: a move builds a `quick` study again,
and a slower one [waits](#items-that-read-other-items) and says it is out of date. tunel uses `TornoApi` and declares the
types again in [`torno.ts`](https://github.com/luisg0nc/tunel/blob/main/main/torno.ts).

Read whichever toolkit is closer to what you're making.

| | torno (parts) | pino (circuit boards) | limite (strength checks) | tunel (flow studies) |
|---|---|---|---|---|
| Kinds of item | `part`, which builds, and `scan`, which doesn't. | `board`. | `study`, which builds from `study.json`. | `flow`, which builds from `flow.json`. |
| UI | No views of its own. Panels, scene tools and 3D layers. | Schematic and Board views, and the Layers, Checks, Net and Routing panels. | No views of its own. The Result panel and a 3D layer. | No views of its own. The Result panel, a 3D layer, a probe under the pointer and a Cut switch. |
| Published interface | `TornoApi`, of parts, as above. | A board's nets and parts. | None. It uses torno's (`dependsOn`). | None. It uses torno's (`dependsOn`). |
| [Brief](#hostbrief) check | `dimension`, a size with a target. | `fits-within`: a board's outline is no wider and no taller than a given size. | `holds`, `stress-under` and `deflects-less`, of a study. They read `Not checked` while the study is older than its part. | `drag-under`, `downforce-at-least`, `lift-at-least` and `cd-under` of the air round parts, `pressure-drop-under` and `flow-at-least` of air through a part. They read `Not checked` while the study did not settle, or a part was built or moved since. |
| [Refs across builds](#carrying-refs) | A part's `carry` finds a face or an edge again by what the build wrote down of it. | No `carry`. | No `carry`; its two refs, `stress` and `bent`, are lasting. The faces a study names are torno's, which it carries to the part's new build with `TornoApi.carry`. | No `carry`; what a study draws is named by its items, and is lasting. The faces a study of air through a part names are torno's, which it carries to the part's new build with `TornoApi.carry`. |
| [Shelf](#shelf-entries) and [folders](#folders-a-toolkit-knows) | A shelf kind, `part`. It knows an old workspace of the standalone torno. | Neither. | Neither. | Neither. |
| [Sub-agents](#sub-agents) | None. | `drc`, which works through a board's design-rule errors. | None. | None. |
| [Engine](#hostengine) | Sends length-prefixed frames with the meshes in them. One engine for each item. | Reads and writes JSON lines. One request can answer with many events, and a cancel is answered out of order. One engine builds, and others take the other requests, so that a cancelled build ends no route. | One process for each request, writing JSON lines. It runs gmsh and CalculiX as programs. | One process for each request, writing JSON lines. It runs gmsh and OpenFOAM as programs. |
| [Builds at once](#how-many-run-at-once) | No limit. | `atOnce: 1`. | `atOnce: 1`, and its builds are [long](#long-builds). | `atOnce: 1`, and its builds are [long](#long-builds), with a limit of 4 hours. |
| What a build leaves | A `.glb` in millimetres with Z up, a ref map and `facts.json`. | Everything KiCad and the engine write, in `ctx.out`. The `.glb` is KiCad's own, in [`space: 'gltf'`](#scene-content), and the toolkit writes the ref map beside it from the node names. | A `.glb` with vertex colours, a ref map, `job.json`, `result.json`, `faces.json` for the layer and `probe.bin` for the probe. | A `.glb` coloured by pressure, a ref map, and [alternates](#scene-content) for the friction and the flow lines, with the files the panel, the probe and the Cut read. |
| Long work | A scan's import is a [job](#hostjobs), which runs the engine as a process of its own. | Routing is a [job](#hostjobs). `route_start` answers once its job has started. When a route ends well, the toolkit asks for a build with `builds.request`, so the new record says where the copper stands. | The build itself, which says its [progress](#long-builds). | The build itself, which says its [progress](#long-builds) by stage. |
| [Exports](#exports) | STEP, STL and 3MF, with the build's parts as pieces. | Fab files for a board maker. The engine's release writes them straight into the set's folder. | None. | None. |
| [Compare](#compare) | Compares the facts of two builds. | Asks its engine to compare the two build folders. | Compares the factor, what governs, the largest stress and deflection, the material, the face on the bed and the part's build. | Compares the speed, the forces in all and on each part, the way ahead, the ground, the reference, the mesh and how well each solve settled. A study of air through a part is compared by its pressure drop, its flow and each opening. |
| Outside the build folder | Imported scans, and what torno keeps of a part, in [`host.storage`](#hoststorage). | Routes, trials and what each release of fab files said in [`host.storage`](#hoststorage); the parts it looked up and the router it fetched in [`host.cache`](#hostcache). | Where each study's faces were last found, in [`host.storage`](#hoststorage). | Where each study's faces were last found, in [`host.storage`](#hoststorage), and the solver's case while it runs, in [`host.cache`](#hostcache). |
| [Optional checks](#optional-checks) | An environment made from an older lock. No tool needs it. | The same, and the router, which `route_start` and `route_net` name in `needs`. `route`, which says where a route stands and cancels it, needs nothing. | An environment made from an older lock. No tool needs it. | An environment made from an older lock. No tool needs it. |
| Other | A [`hold`](#holding-an-items-turn), to measure a part no engine holds. | Nothing. | A study with gravity says `the part was turned since #4: build again` once its part is turned, which starts no build. The panel's Build again and the tool `limite_rebuild` call `builds.request`. | A study whose mesh is `normal` or `fine` is a [reader that waits](#items-that-read-other-items): it says it is out of date and the panel's Build again, or the tool `tunel_rebuild`, starts the build. |

limite's [engine](https://github.com/luisg0nc/limite/blob/main/engine/README.md) writes only into the build folder it's given.

pino's [engine](https://github.com/luisg0nc/pino/blob/main/engine/README.md) never writes in a board's folder. Each request names the folders it
may use: the build's own, the project's pino storage and the toolkit's cache.

A torno model can also import from the project's `common/` folder, as models from the standalone torno do. Those files
are not in any item's folder, so torno names them in the kind's [`shared`](#shared-files): the Python and STEP files of
`common/`. MOLDA then builds every part when one changes, hashes them with each build, and keeps them in the history.
torno reads an old build again only while `builds.current` is true, which takes them into account. If the files your
build reads can live in the item's folder, keep them there.

## Versions

From 1.0 the SDK follows semver. A MOLDA with SDK 1.y loads every toolkit whose [`sdk` range](#the-manifest) that 1.y
satisfies. Removing something or changing what it means takes a 2.0. The three.js version MOLDA hands your UI,
`THREE_VERSION`, is part of the major version. So is zod 4: your toolkit makes its shapes with its own copy of zod,
and MOLDA reads them with another. Use zod 4.1.13 or later. With an older one, MOLDA can't read what your
`.describe()` calls say.

A later 1.y may do these things, so write your toolkit to cope with them:

- It may add members to what your toolkit is handed, optional members to what your toolkit gives back, and fields to
  records. See [Using something newer](#using-something-newer).
- It may add a value to a union that MOLDA hands you. These are `BuildState.status`, `EntryKind`, `EntryScope`, the
  `test` of an `EntryCheck`, `Verdict.state`, a mark's `kind` and `status`, `Selection.from`, the `type` of an entry's
  `reference`, the `state` of its `question`, the `why` of a kind's `forget`, the marking tool in `ctx.tool`, the
  `type` of a `LayerPointer`, the `by` of a build's `cause`, the `in` of a mark's anchor, the `severity` of a problem
  you're handed back and the `measure` of a measured size. Pass over a value you don't know, and don't write code that
  takes any of these lists to be complete.
- It may loosen a limit, but never tighten one. A time limit may get longer, MOLDA may accept a larger size or count,
  and it may keep more of a text.
- It may reword anything written for a person to read, such as a refusal, a problem or a warning. Don't match on those
  words.

A manifest key that a MOLDA doesn't know is never a problem, at the top of `toolkit.json`, in `icon` and `icon.small`,
or in an entry of `items`, `views` or `panels`. MOLDA ignores it with a warning and loads the toolkit, so you can use a
key that a later 1.y adds and still load on an older one.

### What each 1.y added

- **1.1**: a long kind may set its own time limit, `limitMinutes` ([Long builds](#long-builds)); a reader may answer
  `onChange: 'wait'`, and `BuildState.behind` names what it is behind ([A reader that waits to be
  asked](#a-reader-that-waits-to-be-asked)). MOLDA with SDK 1.1 also asks the person before a quit or a close loses a
  long build, which needs nothing of a toolkit. A later MOLDA asks only at a quit: a close leaves the long build going
  ([Long builds](#long-builds)), with no change to the SDK.
- **1.2**: a toolkit's engines may run in a container image the manifest names, `container`, where the person chooses
  that in the Toolkits room ([In a container](#in-a-container)). `host.engine` gains `where()` and `runtime()`,
  `python` and `start` take `reads` and `writes`, and `environment()` may answer `problem` and `image`. A readiness
  check may carry `how`, the steps the person follows ([`host.readiness`](#hostreadiness)), and the SDK exports
  `containerChecks`.
- **1.3**: `host.items` gains `readSource` and `writeSource`, so that a panel can change a source of its own item for
  the person, by their press ([Changing a source for the person](#changing-a-source-for-the-person)). A `host.call`
  made in the person's press says so to the main module's handler, which is the only place `writeSource` is honoured.
  `cause.by` `person` also covers the build after such a change.
- **1.4**: in a toolkit's UI, `host.scene.stage` draws the Assembly as the toolkit stages it, and `host.scene.look`
  takes a `stage`, a `camera` and a `size` ([A staged Assembly](#a-staged-assembly)). A toolkit that passes any of
  them to `look` says `^1.4.0`. A kind may say what its items need, with `needs`, and `host.items.needs` answers it
  ([What an item needs](#what-an-item-needs)). A kind may say it `drawsNothing`, so that its items have no 3D view and no
  place in the Assembly, and a stage leaves them out ([A kind that draws nothing](#a-kind-that-draws-nothing)). A kind may give
  its item's card on the Map a line, `cardLine`, which MOLDA asks for and `host.items.cardChanged` asks again, and a
  build may answer a picture for it, `card` ([The Map card](#the-map-card)). `BuildRecord` gains `card`, and
  `BuildState` gains `failed`, the newest build when it failed. `--font-name` joins [the tokens](#the-look). In a
  container, `environment()` answers `asked: false` when Docker or Podman gave no answer about the image, and
  `containerChecks` then says so and offers no pull ([In a container](#in-a-container)). A manifest may say
  `startsOff`, so that a new project starts with the toolkit switched off ([The manifest](#the-manifest)).
- **1.5**: a kind may say what face a ref is, with `surface` ([Faces, for exact sizes](#faces-for-exact-sizes)), and a
  requirement check may take a size the person measured, with `fromSize` ([A measured size, kept as a
  requirement](#a-measured-size-kept-as-a-requirement)). An older MOLDA ignores both, so a toolkit can add them and
  keep its range.

### Using something newer

If your toolkit can't work without something that came in a later version, say so in its range, such as `^1.2.0`, and
older versions won't load it. To work on several 1.y versions and use what each one has, test that the newer thing is
there: `typeof host.x?.y === 'function'` for a method, or whether a field is present. Nearly everything a 1.y adds can
be detected by its presence. The exception is a field you pass in, which an older MOLDA ignores: `stage`, `camera` and
`size` in `look` ([A staged Assembly](#a-staged-assembly)). Say `^1.4.0` for any of them. MOLDA doesn't tell a toolkit which SDK version it has.

## The manifest

```json
{
  "id": "example",
  "name": "Example",
  "version": "0.1.0",
  "sdk": "^1.0.0",
  "description": "Shows what a toolkit can do",
  "items": [{ "kind": "note", "name": "Note" }],
  "dependsOn": [],
  "main": "dist/main.js",
  "ui": "dist/ui.js",
  "views": [{ "id": "text", "kind": "note", "name": "Text" }],
  "panels": [{ "id": "lines", "kind": "note", "name": "Lines" }],
  "skill": "skill",
  "agents": "agents"
}
```

| Field | Required | What it is |
|---|---|---|
| `id` | yes | 2 to 31 small letters, digits or hyphens, a letter first. These are reserved: `molda`, `builds`, `history`, `brief`, `brief-state`, `chat`, `exports`, `marks`, `pictures` and `session`. The first is the app's name, and the others name what MOLDA keeps in a project's `.molda/`, where a toolkit's folder is named by its id. No 1.y reserves another: what MOLDA adds there later has a name that starts with an underscore, which no id can. The id begins the names of the toolkit's tools, skills and sub-agents. |
| `name` | yes | 1 to 40 characters on one line, as the person reads it. |
| `version` | yes | The toolkit's version, in semver, such as `1.0.0`. |
| `sdk` | yes | The semver range of SDK versions the toolkit works with, such as `^1.0.0`. MOLDA does not load a toolkit whose range leaves out its own SDK version. |
| `description` | yes | 1 to 140 characters on one line. The agent reads it in its system prompt, where it may be cut short if many toolkits are loaded. |
| `items` | yes, may be `[]` | The kinds of item the toolkit owns, each `{ "kind", "name" }`. A `kind` is small letters, digits or hyphens, a letter first, and appears once. A `name` is 1 to 40 characters on one line. |
| `dependsOn` | yes, may be `[]` | The ids of the toolkits it needs, each once and never its own. They are loaded first. If one does not load, this toolkit is blocked. It may call [`host.use`](#hostprovide-and-hostuse) for these and no others. |
| `startsOff` | no | Since 1.4: `true` if a new project is to start with the toolkit switched off, so that the person switches it on where they want it. It matters for a toolkit that comes with MOLDA, which otherwise starts on when it is ready; one the person added starts off anyway. A MOLDA before 1.4 leaves the key out with a warning. |
| `main` | no | The main module: the relative path of a file inside the toolkit, written with `/`. |
| `ui` | no | The UI module, which runs in the app's window: a path like `main`. It exports `activate(host)`, which has 10 seconds, with the import, to register the views. Its types are in `@molda/sdk/ui`. |
| `views` | no | The views the UI module draws of an item, each `{ "id", "kind", "name" }`. An `id` is written as a `kind` is, and is not `scene`, which is MOLDA's own view. The `kind` is one that `items` lists, and each `id` appears once for a kind. A `name` is 1 to 40 characters on one line. |
| `panels` | no | The [panels](#panels) the UI module draws beside an item's view, each `{ "id", "kind", "name" }`, by the same rules as `views`. |
| `skill` | no | A folder inside the toolkit with one folder for each skill. |
| `agents` | no | A folder inside the toolkit with one `<name>.md` for each sub-agent. |
| `icon` | no | The toolkit's [logo](#the-logo), as SVG files inside the toolkit. A mistake here never stops the toolkit. |
| `container` | no | Since 1.2: the image the toolkit's engines may run in, for the person who chooses that. See [In a container](#in-a-container). |

No path may contain `..` or lead out of the toolkit. MOLDA ignores a key that isn't in this table
[with a warning](#versions).

### The logo

```json
"icon": {
  "light": "icons/logo.svg",
  "small": { "light": "icons/logo-16.svg" }
}
```

MOLDA draws your logo in your colours. It's on the toolkit's tag in the Toolkits room, beside its switch in a project,
on the kind chip of its items on the Map, on their links in the bar, and in the question MOLDA asks before adding a
toolkit. All your kinds share it. The toolkit's name is written beside the logo, or, where it isn't (the chips and the
links), it's the logo's accessible name and tooltip.

- `light` is required. MOLDA draws it in both of its themes, so make sure it can be seen on a light background and on
  a dark one.
- `small` is optional and has its own `light`. It's drawn at 16 to 20 px, so draw it on whole pixels. Without it
  MOLDA scales the large drawing down.
- Give each file a square `viewBox`, and `xmlns="http://www.w3.org/2000/svg"`, without which it won't show. MOLDA fits
  it inside a square and never stretches it.

MOLDA shows each file with `<img>` and never puts its markup in the page. Scripts in it don't run, it loads nothing
else, and the app's CSS doesn't reach it, so write your colours into the file (`currentColor` won't pick up the app's
text colour). A logo says whose a thing is, so MOLDA never tints or dims it to show a state.

Each file has to be a regular file in the toolkit's folder, with a path that ends in `.svg`. It has to be under 64 KB
and start as an SVG: only an XML declaration, comments or a doctype may come before the `<svg>` root. A link that
leads out of the folder is refused. [Adding a folder](#adding-a-toolkit) doesn't copy links, and an archive can't hold
one, so use plain files.

If a file fails these checks, MOLDA still adds and loads the toolkit, and the Toolkits room says what's wrong. A bad
`small.light` leaves out the small drawings, and a bad `light` leaves out the whole logo. Without a logo MOLDA draws
the toolkit's initial.

A toolkit that failed or is blocked still shows its logo. From a toolkit that isn't loaded, the window can read the
files `icon` names and nothing else. A toolkit whose manifest has other problems shows its initial.

## The main module

The main module is an ES module that exports `activate(host)` and, if it has something to clean up, `deactivate()`.
`activate` has 10 seconds to finish and `deactivate` has 5. If `activate` throws or runs out of time, MOLDA lists the
toolkit as failed, takes back what it registered and loads the others.

MOLDA calls `deactivate` when it unloads a toolkit, as "Remove" and
[a newer version added over it](#a-newer-version) do, and at a normal quit. At a quit it aborts
running builds, [jobs](#hostjobs) and [readiness actions](#readiness-actions), ends the sessions, calls the `deactivate` of every loaded
toolkit at once, and then stops the engines it started with [`host.engine`](#hostengine). End a process you spawned
yourself in `deactivate`. It also has to notice on its own that MOLDA has gone, for example because its stdin closed:
a MOLDA that crashes or is killed calls nothing.

It must be one bundled file, with its dependencies inside. When MOLDA reloads a toolkit it reads only that file again.
A `.js` file also needs `"type": "module"` in the toolkit's `package.json`. See [Building](#building).

```ts
import type { MainHost } from '@molda/sdk'

export function activate(host: MainHost): void {
  // register things on the host
}

export async function deactivate(): Promise<void> {
  // stop what you started
}
```

Each toolkit gets its own host. Once MOLDA has released the toolkit, every call on that host throws.

### `host.toolkit`

`host.toolkit` has the toolkit's `id`, its folder (`dir`) and its `version`. The example uses the folder to find its
engine:

```ts
join(host.toolkit.dir, 'engine', 'echo.mjs')
```

### `host.items`

A project holds items. Each is a folder of the project, named by its id, and `molda.json` at the project's root lists
it with its toolkit, its kind and, once it is placed, its frame (where it sits). A new item has none. An id is 1 to 40 small letters, digits and hyphens, a
letter first, and not one of the [reserved ids](#reserved-ids). A ref names an item (`todo`) or something in one
(`todo/title`). The part after the `/` is yours to define. It has no white space, and a whole ref is at most 200
characters.

`registerKind` says what MOLDA can ask about the items of one kind. The manifest has to list the kind. This is the
example's:

```ts
host.items.registerKind({
  kind: 'note',
  name: 'Note',
  create: (item) => ({ 'note.md': `# ${item.id}\n` }),
  describe: describeNote,
  sources: ['note.md'],
  build: (item, ctx) => buildNote(host, item, ctx),
  lasting: (rest) => NOTE_REFS.includes(rest),
  features: async (ref, item) => noteFeatures(ref, item)
})
```

`create`, `describe` and `scene` are all optional. Each gets the `item` (`id`, `toolkit`, `kind` and its folder, `dir`)
and may be async. A note is built, so the example has no `scene`. A kind whose items are built has `sources` and
`build`, described under [Builds](#builds), and may have [`atOnce`](#how-many-run-at-once),
[`lasting`](#what-build-answers) and [`diff`](#compare). Any kind may have [`forget`](#when-an-item-goes),
[`features`](#features-of-a-ref), [`needs`](#what-an-item-needs) and [`cardLine`](#the-map-card), and may
[draw nothing](#a-kind-that-draws-nothing).

- `create(item, { project, input })` returns the first files of a new item, as paths inside its folder, written with
  `/`, each with its text or bytes. For `input`, see [Items made with input](#items-made-with-input). The folder (`item.dir`) is empty when MOLDA calls it, and MOLDA does the writing. A kind with
  no `create` makes no new item. If it throws, returns no files, names a path that leads outside the folder or takes
  more than 30 seconds, no item is made. The item is not listed yet while `create` runs, so calling `scene.changed` for
  it from there throws. Make a new item empty: sources with comments that say what goes there, which build to nothing,
  rather than a starter model. Put worked examples in your skill.
- `describe(ref, item, { project })` returns `{ label, line }` for a ref of one of its items. Return `null` for a ref
  you don't know: `show` and `look` then refuse it. When MOLDA wants words for such a ref, it uses the item's id, with
  the names of the kind and the toolkit. It does the same for a kind with no `describe`, and doesn't ask a toolkit that
  is switched off or whose item has lost its folder. You have 10 seconds. A prompt that names a selected ref waits 1
  second for the label, then gives the ref alone.
- `scene(item, { project })` returns what the 3D views draw of the item, or `null` for nothing yet. You have 30
  seconds. See [Scene content](#scene-content). A kind with `scene` or `build` gets a "3D" view on its item's page,
  unless it [draws nothing](#a-kind-that-draws-nothing).

The agent makes an item with `mcp__molda__item_new`. What happens then depends on the chat's mode:

- In "Ask before edits", and in any mode MOLDA doesn't know, a card asks you first. If you press "Deny", nothing is
  made, and Claude is told so.
- In "Accept edits", and in the modes of your own Claude Code settings that edit without asking (`bypassPermissions`
  and `auto`), you've already allowed edits. The item is made with no card, and the chat shows the tool's card.
- In "Plan first", nothing is made. MOLDA refuses the call and tells Claude why.

The window's "New item" asks nothing of a kind that starts from nothing. For a kind with a [`createPick`](#items-made-with-input) it asks for the file, then for the person's yes, as `host.items.create` does.

The agent also has MOLDA's own tools for your items, so you don't need your own: `project` lists them, `describe` asks
your `describe` (for one ref, or up to 50 in one call, which are asked one after another and answered a line each),
`item_place` places or moves one, `select` selects refs, `show` takes the person to a view, `look` takes a picture of
one, and `marks`, `mark_add` and `mark_resolve` work with [marks](#marks-in-a-view). For builds and jobs it has
`builds`, `build_wait`, [`compare`](#compare) and [`jobs`](#hostjobs). Each prompt says which view the person looks at
and what is selected.

`host.items.get(project, id)` returns the item with that id, whichever toolkit owns it, or `null`.
`host.items.list(project)` returns all the project's items, other toolkits' included. Each is the same `ItemInfo` your
kind is handed, and both throw if the project isn't open. Use them to check a ref the agent gives a tool: whether the
item exists, whether it is yours (`item.toolkit`) and where its folder is. `torno_measure` does this. Don't read
`molda.json` yourself.

#### Reserved ids

MOLDA keeps these names, and no item or link may have one: `map`, `assembly`, `scene`, `builds`, `export`, `exports`,
`brief`, `shelf`, `project` and `history`. No 1.y reserves another: a view or a room that MOLDA adds later has a name
that starts with an underscore, which no id can. "New item", `item_new` and `link_add` refuse each with
`"<id>" is a name MOLDA keeps, so no item or link can have it.` If `molda.json` already has an item or link with one
of these ids, MOLDA leaves it out, says why, and doesn't write over the file.

#### Items made with input

A kind may need something to make an item, such as a file to start from. Give it `createInput`, a zod shape, and
describe each field with `.describe()`. The agent passes the values as the `input` of `item_new`, and the `project`
tool lists each field's name and description for it. Your UI passes them to
[`host.items.create`](#items-in-the-ui). `create` gets the input as the shape reads it, with defaults filled in, or
`{}` if the kind has no `createInput`. MOLDA refuses input that doesn't fit, including a field the shape doesn't have,
and passes on zod's explanation. Checking the input and making the files each have 30 seconds.

MOLDA's own New item form draws no field of your shape. It makes the item with `{}`, so a kind whose shape needs
nothing is offered there. For a kind that starts from one file, give it `createPick`, `{ key, title, extensions }`: the
form asks for that file in the system's dialog, asks the person's yes, and puts the file's whole path in the input's
field `key` before `createInput` reads it. The rules are those of `pick` in [Items in the UI](#items-in-the-ui), which
your own UI may still pass and which wins there. A kind with a `createPick` needs a `createInput` with a string field of
that name, or your toolkit fails to load. The form offers it when `key` is the only field the shape requires. Any
other kind whose shape requires a field is listed in the form as one to ask Claude for, and cannot be pressed.

`create`'s context has `picked?: true`. It is true when the file in the pick's field was chosen by the person in the
host's file dialog for this create (the host's New item form, or `UiHost.items.create` with a pick), and they have said
yes to the item. It is absent for the agent's `item_new`, whatever path its input names. A kind may rely on it where
the person's yes says more than the agent's call does, for instance to take a large file without asking again. Nothing
but the host sets it.

`host.items.place(project, itemId, frame)` places one of your own items in the project, as the agent's `item_place`
does. It rejects with `<id> is not an item of <toolkit>` for another toolkit's item. `host.items.frame(project,
itemId)` returns where an item stands, or `null` if it isn't placed or there's no such item.

#### Reference items

Some things exist and aren't made here: a rig, a room, a machine somebody bought. Keep one as an item marked as a
reference, so other items can be checked against it. `ItemInfo.reference` is `true` for one and absent for the rest. It
is the project's record in `molda.json`, set by the person or the agent, never by your toolkit.

- A kind's `startsAsReference: true` says where a new item of that kind starts, and nothing more. The `reference`
  argument of the agent's `item_new` and of [`host.items.create`](#items-in-the-ui) overrides it either way.
- A reference builds, is checked and is placed like any item. One that isn't placed is listed as not placed.
- In the Assembly it has a switch like any item, and the switch starts off. A bare picture leaves references out.
  MOLDA's Map card for it carries a "Reference" tag.

#### Items that read other items

Some items are made from what another item's build made, such as a note that counts the words of a second one. Such a
kind says so with `reads(item, { project, signal })`, which works from the item's sources and returns:

```ts
{ items: ['other'] }
```

`items` holds the ids of up to 16 other items of the project, each of a kind that builds. `placedWith`, which is
optional, is described [below](#placed-with-another-item), and so is `onChange` ([A reader that waits to be
asked](#a-reader-that-waits-to-be-asked)). MOLDA calls `reads` when the project opens, after each
change to the item's sources and before its build is queued, and when the project's items change, which includes any
item being placed or moved. It has 4 seconds, and
`signal` aborts when they are up. MOLDA uses the answer until it asks again.

The Map shows each answer as a dotted line from your item to each item it reads, named "s1 reads bracket" (or "s1 stands
on bracket" for the one it is [placed with](#placed-with-another-item)). These lines aren't links: they have no entries
and no tag.

With that answer, MOLDA:

- builds the item again after each new good build of an item it reads;
- doesn't start its build while one of those items has a build on its way, and lists them in `BuildState.waitsFor`;
- cancels a build of the item that is running when one of them gets a new good build. A failed build of theirs cancels
  nothing;
- hands `build` the newest good build of each as `ctx.reads`, by item id, each with its `number` and its folder, `out`,
  as they were when the build started. The map is read only;
- notes those numbers in the record (`BuildRecord.reads`). `build`'s answer can't set them;
- counts a record as current only while they are still the newest good builds;
- keeps each of those folders until the build that was handed it has returned, even if it is no longer one of the
  newest 5;
- while a build of the item is waiting or running, also keeps the folders that its newest record, its newest good record
  and its last build were handed, however often the items it reads are built meanwhile. A kind can then work from what
  an earlier build was handed, for example to carry refs from that build to the new one.

When an item can't be built, MOLDA doesn't call `build`. What it does next depends on where the fault is.

If the item's own sources are wrong, which the agent can fix, MOLDA records a failed build with the reason. It has a
number and a record, and holds the turn like any failed build. This happens when `reads` throws or takes more than 4
seconds, when it names an item that isn't in the project or one whose kind doesn't build, and when the items lead back
to the one that reads them, as in `Not built: it reads itself, through s1, s2, s1`.

That record has this one problem, and `build` never runs. If you want your build to say every problem of a file it can't
read, have `reads` answer `{ items: [] }` for that file instead of throwing.

If the cause is outside the item, there is no record, no number and no hold. That is the case when an item it reads has
no good build yet and none on its way, or when that item's toolkit isn't loaded or is switched off in the project.
`BuildState.blocked` says why, for example `Not built: bracket has no good build yet`. It goes away when the cause
does, and MOLDA builds the item then.

#### A reader that waits to be asked

A build that runs for hours should not start, and be cancelled, each time someone saves an item it reads. Such a kind
answers `onChange: 'wait'`:

```ts
{ items: ['other'], onChange: 'wait' }
```

A new good build of an item it reads then neither builds the item again nor cancels its build that runs, which ends on
what it was handed. MOLDA builds it only for a change of its own sources, `host.builds.request`, the person's Rebuild
and its first build; opening the project builds it only if its own sources need it. While it waits,
`BuildState.behind` names the items it reads whose newest good build is newer than the one its newest good build read,
and those it reads now that that build did not read and that have a good build. The item's card on the Map and the
head of its page say "Out of date: bracket built since." with a Rebuild.

MOLDA keeps the folders of the builds an item read only while a build of the item is on its way or runs. Between two
builds of a reader that waits, which may be days apart, the builds it read go on and their folders past the newest 5
are deleted. So such a kind keeps in its own build's folder whatever it needs of a build it read: what it compares the
next frames with, or what it carries refs from.
`onChange: 'build'`, or none, is what the list above says. Any other value is a fault of the item's own, as a bad answer
is. It came in SDK 1.1, so a toolkit that answers it says `"sdk": "^1.1.0"`.

A move of an item is no build, so it doesn't make a reader behind. A kind that depends on where items stand compares
the frames itself.

#### Placed with another item

`reads` may also name one of its `items` as `placedWith`:

```ts
{ items: ['other'], placedWith: 'other' }
```

The item then stands where that one stands and moves with it. While `reads` says so, the item has no frame of its own.
The reply to `item_new` waits for the new item's first `reads`, so it names the item this one stands on instead of
telling the agent to place it. The agent's `item_place` and your `host.items.place` refuse it and say why, and `host.items.frame` returns the other
item's frame. A content of such an item can [cover](#content-that-covers-another) the other's.

If the other item is itself placed with a third, both stand where the third does, and a refusal names that third item as
the one to move. While the item at the end isn't placed, nothing standing on it is. If `placedWith` names an item that
has left the project, or the items lead round in a circle, each one stands at its own frame and can be placed. MOLDA
writes no frame to `molda.json` for an item that stands on another. One the file already has stays there, unused.

In the Assembly's tree of items, in the left column, every placed item has a switch, with a button beside it that draws that item alone. The
parts your ref map names are listed under their item. An item that stands on another is listed under that one, and its
switch starts off. MOLDA remembers the switches until the app quits. A show
of a ref in the Assembly turns its item's switch on. Pictures of the Assembly follow the switches (`look` names the
items the person switched off), except the ones MOLDA takes for its own use. The item's own views always draw it.

#### Features of a ref

The project's [brief](#hostbrief) can check a link between two items, for example that a ref of one lines up with a ref
of the other. MOLDA does that check from what each kind says its refs have. A kind says it with
`features(ref, item, { project, build, signal })`, which is optional. The example's note has a box for `<item>`, the
outline of its top for `<item>/face` and an axis for `<item>/hole`. They are the same for every note, so the example
reads nothing for them. This snippet, which reads them from the build, is not from the example:

```ts
async features(ref, item, { build, signal }) {
  if (ref !== item.id) return null
  const size = JSON.parse(await readFile(join(build.out, 'size.json'), { encoding: 'utf8', signal }))
  return [{ type: 'box', min: [0, 0, 0], max: size }]
}
```

It returns at most 16 features. Their numbers are in the item's frame, in millimetres with Z up, whatever
[space](#scene-content) its `.glb` is in.

| `type` | Fields | What it is |
|---|---|---|
| `point` | `at` | A point. |
| `axis` | `at`, `direction` | A line through `at`. `direction` doesn't have to be of length 1. |
| `outline` | `points`, `normal` | A closed flat polygon of 3 to 2000 points, in order, without the first one again at the end. It is the outer loop only: the SDK can't describe a hole inside it yet. |
| `box` | `min`, `max` | A box square to its own item's axes. MOLDA works out a check against a box in that item's frame, and moves the other ref's features into it. |

- Return `null` for a ref you don't know, and `[]` for one you know that has no features.
- `build` is the item's newest good build, which MOLDA picks: its `number` and its folder, `out`. Read from that folder
  only. For an item with no good build MOLDA doesn't call `features`, and the check reads as not checked.
- You have 10 seconds. `signal` aborts when they are up, and also when the project closes.
- Every number has to be finite and within 1e9 mm of zero. A `direction` or `normal` can't have a length of zero. A
  box's `min` can't be above its `max`. An outline has to be flat to within 0.01 mm of the plane its `normal` gives,
  and has to enclose an area. If one feature breaks a rule, MOLDA uses none of them.
- A check reads as not checked, with the reason, when `features` throws, takes too long, returns `null` or returns a
  feature that breaks these rules. It never reads as failing for any of these.

Which features a check uses depends on its test. A is the check's ref `a`, and B its ref `b`. If a ref has several
features of one type, `lines-up` and `fits-inside` take the first of B's, and `lines-up` the first of A's too.

| `test` | What it measures | What it needs |
|---|---|---|
| `lines-up` | How far apart A and B are across B. It takes the first of these pairs that the refs have: two outlines (the centres of their areas, within B's plane), two axes (the distance between the lines), B's outline or axis with A's point, axis `at` or outline centre, and two points. Two outlines or two axes more than 1 degree apart fail. | At most `mm` apart. |
| `fits-inside` | The smallest distance from a point of A to the edge of B, below zero if a point is outside. A's points are its outline points, the corners of its boxes, its points and each axis's `at`. B is its outline, with A's points moved onto the outline's plane, so their height doesn't count. B's box counts only if B has no outline. | At least `mm` to spare. |
| `clearance` | The smallest distance between the outlines, boxes and points of A and of B. A box counts as solid. Axes are left out. | At least `mm` apart. |

For example, say `ctl/board` has both an outline and a box, and a link asks for a part to fit inside it with 1 mm to
spare. The part's points are moved onto the plane of the board's outline, so a part that stands on the board can pass.
The verdict says what was measured, such as `Passing, 1.40 mm to spare within the outline of ctl/board`. If B has only
an outline, or only a box, the verdict is just `Passing, 1.40 mm to spare`.

Both items have to be placed in the Assembly, since MOLDA compares them where their frames put them. Until then the
check reads as not checked.

#### A link check, worked through

This one uses two of the example's notes, `a` and `b`, and `host/e2e/milestone6.spec.ts` runs it. For `a/face` the
example returns the outline of the note's top, a rectangle with corners at `(0, 0, 2)` and `(40, 30, 2)` in the note's
own frame:

```ts
[{ type: 'outline', points: [[0, 0, 2], [40, 0, 2], [40, 30, 2], [0, 30, 2]], normal: [0, 0, 1] }]
```

The toolkit has nothing else to write for this. The agent places both notes at `[0, 0, 0]`, then links them and puts a
requirement on the link:

```text
mcp__molda__link_add  { "a": "a", "b": "b", "says": "sits on" }
mcp__molda__entry_add { "kind": "requirement", "scope": "a-b", "text": "The faces meet",
                        "check": { "test": "lines-up", "a": "a/face", "b": "b/face" } }
```

With no `mm`, `lines-up` allows 0.3. MOLDA takes the newest good build of each note, asks your `features` for each ref
and moves what comes back by the item's frame. Both refs are outlines, so it compares their planes and then the centres
of their areas, within the plane of B's outline. Here both centres are at `(20, 15)`, and the link's tag on the Map
reads `Passing, 0.00 mm`.

Next the agent places `b` at `[2, 0, 0]`. A change of place runs the checks again with no build. B's centre is now at
`(22, 15)`, so the tag and its two cables show `Failing, 2.00 mm off (0.30 allowed)`. The verdict has `value: 2` and
`builds`, which says which build of `a` and of `b` it came from. The failing check doesn't hold the agent's turn, and
the agent's next prompt says `Failing: E1 on a-b (2.00 mm off (0.30 allowed))`.

Lifting `b` by 5 mm in place of moving it sideways would leave the check passing, since `lines-up` measures across B
and the height is along B's normal. To keep two faces a minimum distance apart, use `clearance`, which measures the
distance between them.

Switch the example off in the project and the check reads `Not checked: Example is switched off in this project`, with
the cables dashed.

#### Faces, for exact sizes

Since 1.5. MOLDA measures from the mesh it draws, and writes such a size with "≈". A kind that knows its faces
exactly can say what each one is with `surface(ref, item, { project, build, signal })`, which is optional. A size is
exact, with no "≈", when the faces at all of its ends came from a kind's answer, whichever toolkits their items are.

The example's note answers for its front face, `<item>/F2` and its alias `<item>/front`, and for `<item>/face` on top:

```ts
async surface(ref, item) {
  if (ref === `${item.id}/F2` || ref === `${item.id}/front`) return { type: 'plane', at: [0, -15, 1], normal: [0, -1, 0] }
  if (ref === `${item.id}/face`) return { type: 'plane', at: [0, 0, 2], normal: [0, 0, 1] }
  return null
}
```

| `type` | Fields | What it is |
|---|---|---|
| `plane` | `at`, `normal` | A flat face: a point on it, and the direction out of the material. |
| `cylinder` | `at`, `direction`, `radius` | A round face: a point on its axis, the axis's direction and its radius. |

- The numbers are in the item's frame, in millimetres with Z up. A `normal` or `direction` doesn't have to be of
  length 1, but it can't be of length zero. Every number is finite and within 1e9 mm of zero, and `radius` is above 0.
- Return `null` for a face that is neither, and for a ref you don't know.
- `build` is the item's newest good build: read from its folder, `out`, only. MOLDA doesn't call `surface` for an item
  with no good build.
- You have 5 seconds. `signal` aborts when they are up, and also when your toolkit is released or the project closes.
- If `surface` throws, takes too long or returns something else, the size stays as MOLDA worked it out from the mesh,
  with "≈". The person is told nothing. MOLDA keeps an answer for the build, so it asks for a face once.

A ref that means something only in one build, such as a face by its number, is carried to the next one as the
selection's refs are, so write [`carry`](#carrying-refs) if a size on such a face should outlast a build.

#### When an item goes

If you keep something for an item, such as a process with its model loaded, a kind's `forget(item, why)` tells you when
to let it go. `why` is `removed` when the item has left `molda.json`, `off` when your toolkit has been switched off in
the project, and `closed` when the project closes. MOLDA calls it once each time, after any build of the item has
ended, whether or not you built anything for the item. For a [long build](#long-builds) that goes on after the close,
that is when it ends, and only if the project hasn't been opened again by then. Until it returns, no build or [hold](#holding-an-items-turn)
starts in that folder. If it throws, MOLDA logs it. If it takes more than 5 seconds, MOLDA logs that and stops
waiting.

Unloading or removing your toolkit calls `deactivate`, not `forget`. A quit calls `forget` with `closed` but doesn't
wait for it, so end your processes in `deactivate` too. torno ends the item's engine in `forget`.

#### Changing a source for the person

Since 1.3, a panel of yours can let the person change one of an item's sources by hand, without asking the agent. Say a
flow study is a `study.json` with an airspeed and a level of detail. The panel shows the two values with a field for
each and an "Apply" button. The press sends the new values to your main module, and MOLDA writes the file for the
person. The item then builds as it would after any save.

A toolkit never writes in an item's folder itself. MOLDA does it, through two optional members of `host.items`:

- `readSource(project, itemId, path)` answers `{ text, sha256 }`: the file as UTF-8 text, with a byte order mark kept,
  and the SHA-256 of its bytes. It is the same hash that [a build's record](#numbers-records-and-history) has for the
  file in `sources`, so you can compare them to tell whether a build read the file as it is now.
- `writeSource(project, itemId, { path, text, was })` replaces the file with `text` and answers `{ sha256 }`, the hash
  of the new bytes. `was` is the hash you read.

```ts
// main: what the panel's "Apply" asks for.
host.ui.handle('apply', async (body, { project }) => {
  const { item, airspeed, detail, was } = body as { item: string; airspeed: number; detail: number; was: string }
  if (!project) throw new Error('no project is open')
  const now = await host.items.readSource!(project, item, 'study.json')
  const study = { ...JSON.parse(now.text), airspeed, detail }
  return host.items.writeSource!(project, item, { path: 'study.json', text: `${JSON.stringify(study, null, 2)}\n`, was })
})

// UI: the press, and nothing else, asks for it.
apply.onclick = () => {
  host.call<{ sha256: string }>('apply', { item: ctx.item.id, airspeed: speed.valueAsNumber, detail: detail.valueAsNumber, was })
    .then((written) => (was = written.sha256), (e) => (said.textContent = e.message))
}
```

The example does the same with a note's title, in its Lines panel.

**The press is the person's yes.** MOLDA asks no second question, so the duty is yours:

- Show the person what will change before they press: the values as the file has them now, and what the press writes.
- Call `writeSource` only for what they asked for, in the handler that their press reached. Never call it when a panel
  loads, on a timer, or to put a file back the way your toolkit would like it.
- Make the `host.call` in the press's own handler, before anything is awaited, as with
  [the chat's box](#the-chats-box). MOLDA marks such a call as the person's press in your toolkit's UI, and honours
  `writeSource` only inside the handler of `ui.handle` it reaches, while that handler runs. Awaiting inside the handler
  is fine, for as long as the window waits for the answer (30 seconds). MOLDA asks again just before it writes, so a
  write that had to wait longer, behind a Go back of the item for one, is refused and writes nothing. A tool's `run`, `activate`, another toolkit's
  handler, a timer that outlives the handler and an engine's event are all refused. The agent changes files with its
  own tools and gets no new way to write.

This guards against a mistake, not against a toolkit that means harm. Every toolkit's UI runs in the same window, and
MOLDA takes the window's word that a press made the call. A toolkit is [trusted code](#trust) all the same.

**What MOLDA holds it to.**

- The file is a source of one of your own items, by its kind's `sources`, and it is there already. MOLDA makes no file
  and removes none, and touches no other. A [shared file](#shared-files) is never written this way, nor is a file MOLDA
  leaves out of the sources: over 2 MiB, past the first 2000, unreadable, or a link (a folder on the way that is a link
  counts too).
- `text` is at most 2 MiB as UTF-8, with no lone surrogate. It replaces the file whole.
- MOLDA writes only over the bytes you read. If the file changed since, because the agent or an editor saved it, the
  call is refused and nothing is written. Read it again and show the person what it says now. A save in between is
  never lost.
- Before it writes, MOLDA keeps the bytes the file has in the project's history, as it keeps a build's sources. If it
  can't keep them it refuses, since it could not give them back. The write is all or nothing, as with
  [Going back](#going-back), and a crash can leave the same hidden files, which the next such write of the item removes.
- Text whose bytes are the file's already writes nothing and starts no build. The answer is the same hash.

**When it refuses.** `writeSource` rejects with words a panel can show as they are:

- outside the person's press in your own UI, as above;
- while the agent's turn runs, or waits for the person in the chat;
- while a job of the item runs;
- while a [long build](#long-builds) of the item runs, since the change would cancel it and lose its work: the person
  cancels it first, or waits. A build that isn't long is cancelled by the change, as by any save;
- when your toolkit is switched off in the project, the item has gone, or the project isn't open or is closing;
- for a path, a text or a `was` against the rules above, another toolkit's item, and a kind with no `sources`.

`readSource` refuses the same paths, other toolkits' items and kinds with no `sources`, and a file that isn't UTF-8. It
is not tied to a press.

**What follows.** The build that follows has `cause.by` `person` ([Why a build was made](#why-a-build-was-made)), even
if the watcher hears the file after the write. If another save lands before that build reads the sources, it is that
save's build instead. The agent's next prompt says once that the person changed `<item>/<file>` in your toolkit's panel,
so that it reads the file again before it changes it: `The person changed box/study.json in Example's panel. Read it
again before you change it.` It names no build, since one that began before the write may end after it.

Both members are optional. On a MOLDA before 1.3 they aren't there: test for them
([Using something newer](#using-something-newer)) and don't offer the control.

#### What an item needs

Since 1.4, a kind may say what one of its items needs: things to buy, things to order made, things to make. MOLDA asks
the kind and gives the answer, checked, to whoever asks, such as another toolkit's kind that gathers the needs of the
items it reads. MOLDA draws no list of its own and keeps no total.

The kind answers `needs(item, { project, build, signal })` with a list of lines. `build` is one good build of the item
(`number` and its folder, `out`), and the lines come from that folder alone, so the same build always says the same.
This is the example's tally, whose lines are the ones it added up in its own build:

```ts
needs: async (_item, { build, signal }) =>
  (await linesOf(build.out, signal)).map((line): Need => ({
    key: line.id,
    group: line.group,
    count: line.count,
    name: line.name
  }))
```

A line, `Need`, has these fields:

| Field | What it is |
|---|---|
| `key` | What the line is, for your own use. 1 to 100 printable ASCII characters with no space, and each key once in an answer. |
| `same` | Optional. A word for the thing itself, written as `key` is. See below. |
| `ref` | Optional. A ref below the item that the line is about, such as `todo/title`. It has to be one your kind's [`lasting`](#what-build-answers) keeps, since a ref that does not last would name something else in the next build. |
| `group` | `buy`, `order` or `make`. |
| `count` | How many: a number above 0 and at most 1e9. |
| `unit` | Optional. What `count` counts, one line of 1 to 20 characters. Leave it out for pieces. |
| `name` | What it is, one line of 1 to 120 characters. |
| `words` | Optional. More about it, at most 2000 characters. |
| `supplier` | Optional. `{ name, id?, url? }`: where it comes from. `name` and `id` are one line of 1 to 120 characters each, and `url` an http or https address of at most 2000 characters. |

**`same`.** A key is yours, so two toolkits' keys mean nothing to each other. `same` is a word for the thing itself that
means the same in any item of any toolkit, formed `<namespace>:<id>`, such as `example:bolt`. Whoever gathers the needs of
several items may add up the lines that share one. MOLDA reads no meaning into it: it doesn't compare, merge or list
them. Choose a namespace that is yours, and an id that you would use in every item. Leave `same` out for a line that is
only this item's, and the gatherer keeps it apart by its key and the item.

**What MOLDA leaves out.** It never takes a line at its word. A line is left out whole, and counted, for an entry that is
no object, a bad `key`, a `key` that came before in the answer, a `group` of another value, a `count` that breaks the
rule, or a `name` that is empty once it is made one line. A line keeps the rest of itself where one of its optional
fields is the fault: a bad `same` or `ref` is dropped from it, a `unit`, `name`, `words` and a supplier's `name` and
`id` are cut (a supplier with no name is dropped whole), and a `url` that isn't http or https, or is too long, is dropped. MOLDA keeps at
most 500 lines, in the order you gave them. The ones past that count as left out without being read.

`host.items.needs(project, itemId, build?)` asks for them. It answers `{ build, needs, leftOut? }`: the number of the
good build asked, the lines MOLDA kept, and how many it left out, absent when none. Without `build` it is the item's
newest good build. It answers `null` for a kind with no `needs`, and rejects, in words that name the item, for:

- a project that isn't open, an item that isn't there, and an item that isn't ready (its toolkit missing, failed or
  switched off in the project, or its folder gone);
- an item with no good build, and a `build` that isn't a good build whose folder is kept;
- a kind that throws, takes more than 5 seconds (`signal` aborts then, when your toolkit is released and when the
  project closes), or answers what is no list.

MOLDA keeps an answer by project, item, build number and your toolkit's version, so it asks your kind once for each. Two
asks at the same time share one call. A rejection is kept for no time: the next ask makes the call again. It keeps the
newest 500 answers, and lets go of a toolkit's at its release and of a project's when it closes.

`host.items.needs` is optional, so a MOLDA before 1.4 has none. Test for it
([Using something newer](#using-something-newer)) and say so in the build's verdict, as the example's tally does:

```ts
const needs = host.items.needs
if (!needs) return { ok: false, verdict: 'A tally needs a MOLDA whose SDK is 1.4 or later.' }
```

A gatherer that reads another item's needs reads them from the build that item had when it was handed
(`ctx.reads[id].number`), and says `reads` for it, so that it is built again when the item changes
([Items that read other items](#items-that-read-other-items)).

#### A kind that draws nothing

Some items have nothing to look at: a list, a tally, a sheet of numbers. Say so, and MOLDA stops looking for a drawing:

```ts
host.items.registerKind({ kind: 'tally', name: 'Tally', drawsNothing: true, /* … */ })
```

`drawsNothing` is `true` or absent. The manifest has to give the kind a view of its own in `views`, since the item's page
has no 3D view to open: the example's `sum` view is a plain list. `registerKind` throws for any other value, for a kind
with a `scene`, and for a kind with no view.

An item of such a kind:

- has no 3D view and no place in the Assembly. Its page draws no bar of view tools, so there is no pin and no sheet of
  keys, and your views have the whole width. It is never listed as "Not placed yet", it has no frame, and nothing can
  stand on it or stand with it: a `placedWith` that names one, or that such a kind answers, counts as none;
- is left out of a [staged Assembly](#a-staged-assembly) that names it, which says its kind draws nothing;
- is refused by `item_place` and `host.items.place`: "<id> draws nothing, so it has no place in the Assembly.";
- has no picture taken of it, and the Map's card draws its [card picture](#the-map-card) when its build answers one;
- is built, checked, read and exported as any item is, and its page has the views and panels you give it.

A build of such a kind that answers a `scene`, or alternates, fails, and its verdict says why. A good build with no
scene is normal for it, and the window doesn't call it empty.

#### The Map card

An item's card on the Map shows its name, its kind, a picture and how it stands. Since 1.4 a kind may add a line to it
and may choose the picture.

**The line.** `cardLine(item, { project, signal })` answers one line, or `null`, for what the person should see of the
item at a glance: a count, a state. MOLDA draws it as a chip on the card. It cuts whitespace down to one space, trims it
and keeps 60 characters, the last being `…` where it cut. `null` and an empty line are no line.

```ts
cardLine: async (item, { project }) => {
  const good = newestGood(host, project, item.id)
  return good ? things((await linesOf(good.out)).length) : null
}
```

**MOLDA asks; a toolkit never pushes a line.** It asks of an item:

- when the project opens, for each item of a kind with `cardLine`, once its toolkit is ready and switched on;
- when your toolkit is loaded, or switched on in the open project;
- after each build of the item ends, whatever its status, a cancelled one too;
- after `host.items.cardChanged(project, itemId)`.

So a kind never says its line again at an open or after a build. It calls `cardChanged` when what the line shows
changes outside a build, such as a person's tick that your toolkit keeps under its [storage](#hoststorage). It throws
for a project that isn't open, an item that isn't there, an item of another toolkit and a kind with no `cardLine`. Like
`needs`, it is missing on a MOLDA before 1.4.

Asks of one item never overlap. A reason that comes while one is under way makes one more ask after it, and no more than
one waits. You have 2 seconds, and `signal` aborts then, when your toolkit is released and when the project closes. A
throw, a slow answer or one that is no string or `null` is no line: MOLDA logs it once for the kind and tells the person
nothing. It keeps the line in memory, tells the window only when it changes, and lets it go when your toolkit is
released or switched off, when the project closes, and when the item leaves `molda.json`.

**The picture.** By default a card shows the picture MOLDA takes of the item's 3D view, or your toolkit's logo where
there is none. A build may answer its own, `card`: the whole path of a `.png` or `.svg` file inside `out`.

```ts
return { ok: true, verdict, card: join(out, 'card.svg') }
```

The file is at most 1 MiB, its extension is in lower case, and its first bytes are the type the extension says. Anything
else fails the build, with why in its verdict: a path outside `out`, an empty path, a file that isn't plain, a link, a file that is too
big, or bytes of another type. MOLDA keeps the path inside the build's folder in the record (`BuildRecord.card`), and the
card draws the picture of the newest good build in place of the one it took. A picture that can't be loaded gives way to
what the card would show with none. An `<img>` can't use the app's colours or fonts, so draw a card that holds its own
and needs no other file or address.

### Scene content

The Assembly draws every placed item of the project in one 3D scene, each at its frame, and lists the others as "Not
placed yet", each with a Place button. An item's "3D" view draws that item alone, placed or not. An item with nothing
to draw, because its `scene` returns `null` or its newest good build answered no scene, is no fault: the views say
"Nothing built yet". What they draw of an item is two files. Your `scene` function names them or, for a kind that
[builds](#builds), your `build` answers them:

```ts
return { glb, refs, version, space }
```

A content may also have a [`legend`](#legends) and [`covers`](#content-that-covers-another).

- `glb` is the absolute path of a binary glTF (`.glb`). Keep the file self-contained, with its buffers and textures
  inside it.
- `space` says what the numbers in that file mean. With `'mm-z-up'`, which is what you get if you leave it out, one
  unit is a millimetre and Z is up. With `'gltf'`, the file follows the glTF standard: one unit is a metre and Y is up.
  MOLDA scales and turns such a file at its root, turning its +Y to the item's +Z and its +Z to the item's -Y. Check
  what your exporter writes. Either way the item's own frame is millimetres with Z up, and so is everything said in
  it: the points of picks and marks, your [layers](#layers-and-hostscenethree) and the pictures `look` takes. The ref
  map is written the same way for both.
- `refs` is the absolute path of its ref map.
- `version` is a string that changes whenever the content does, such as a hash of the two files. The window reads the
  files again only for a new one.

Both files have to be under your folder in the project, `<project>/.molda/<id>/` (see [`host.storage`](#hoststorage)),
and each may be 256 MB at most. A link that leads out of that folder is refused.

The ref map says which parts of the file are which refs. It holds only the part after the `/`, since the content does
not know the id of the item it is drawn for. This is the whole of the example's `note.refs.json`:

```json
{
  "format": 1,
  "nodes": { "body": "body", "title": "title" },
  "ranges": []
}
```

- `nodes` maps the name of a glTF node to the rest of a ref. In an item `todo`, a click on the node `title` selects
  `todo/title`. A node the map does not name goes by the nearest node above it that is named.
- `ranges` gives part of a node's mesh its own ref, for content where one mesh holds many things. Each is
  `{ "node", "from", "to", "ref" }`: the triangles from `from` up to but not including `to`, counted from 0 through the
  mesh's primitives in order. With `{ "node": "body", "from": 10, "to": 12, "ref": "top" }`, a click on either of
  those two triangles selects `todo/top`. A range wins over the node's own ref, and where ranges lie over each other the
  first in the list wins. A map may have at most 100000 ranges.

- `aliases` is optional. It gives other names to what the map already names: `"aliases": { "top": ["F12"] }` makes
  `todo/top` another name for what `todo/F12` is. Each alias leads to 1 to 64 rests, and each of those is one the map
  names by a node or a range. An alias is never a name the map gives itself and never leads to another alias. A map
  may have at most 2000. A show, a selection, a highlight, a mark's anchor and a pin of an alias take all that its
  list names. A click on a triangle that aliases of one rest lead to selects, of those that lead to that rest alone,
  the one whose name sorts first (by code unit), in place of the map's own ref, so a face you tagged is picked by its
  tag. An alias of several rests is never what a click selects. The Parts panel lists none. The scene's controls (hidden
  refs and node offsets) take no alias: a ref there is one the map names a node by. The host knows a ref by the kind's
  `describe`, so a toolkit describes its aliases too, or `show` and the other tools refuse them as unknown.

A click where the map names nothing selects the item itself. Every node the map names has to be in the file.

When a ref is selected and `nodes` gives it to a node, MOLDA highlights that whole node and everything under it. This
includes triangles and child nodes that have refs of their own, so you can give each face of a part a ref and selecting
the part still highlights all of it. MOLDA also highlights any other triangles where a click would select the ref,
such as those of its ranges.

If the files are missing, are not what they should be or break one of these rules, the item shows "Nothing to draw"
with the reason, and the other items draw as usual. `look` at the Assembly names the items it left out.

#### Legends

If the colours of a content stand for a value, give it a `legend`. MOLDA draws it beside the scene while the content is
drawn, and into each picture `look` takes of it. The colours themselves are yours, as vertex colours in the `.glb`.
MOLDA draws your ramp as you give it and doesn't check that the two agree.

```ts
const legend = {
  label: 'Height',
  unit: 'mm',
  min: 0,
  max: 42,
  ramp: [{ at: 0, colour: '#1b1f5e' }, { at: 0.5, colour: '#2f8f8a' }, { at: 1, colour: '#f4e76e' }],
  marks: [{ value: 30, label: 'Limit' }],
  note: 'Estimate: from a coarse sample'
}
return { glb, refs, version, legend }
```

| Field | Rule |
|---|---|
| `label` | 1 to 40 characters on one line. |
| `unit` | 1 to 12 characters on one line. |
| `min`, `max` | The values at the two ends of the ramp. Both are finite, and `min` is below `max`. |
| `ramp` | 2 to 16 stops. `at` rises from 0 to 1, with the first stop at 0 and the last at 1. Each `colour` is `#rrggbb`, and the colour between two stops is a straight mix in sRGB. |
| `marks` | Optional. At most 4 lines across the bar, each with a `value` from `min` to `max` and a `label` of 1 to 24 characters on one line, such as a limit. |
| `note` | Optional. One line under the bar, at most 80 characters. |

A content has at most one legend. One that breaks a rule fails the build, with a verdict that begins
`The scene's legend`. A legend that a kind's `scene` answers is held to the same rules. If it breaks one, the item shows
"Nothing to draw" with the reason.

Each legend sits in the lower left of the view, under the item's id, with `min` and `max` written to 3 significant
figures. A scene shows at most 3. They go to the items listed last in the project first, and a line says how many more
there are. While every part of a content is hidden, its legend is hidden too. In a small picture, MOLDA shrinks the
legends until they fit.

Choose a ramp that a person can read without telling red from green: order its stops by lightness, from dark to light or
the other way. MOLDA draws whatever you give it, so this is up to you.

#### Content that covers another

An item [placed with another](#placed-with-another-item) can draw its content in place of that item's. Add
`covers: true`:

```ts
return { glb, refs, version, covers: true }
```

Wherever both items would be drawn, MOLDA draws yours and leaves out the other's. It draws the other's again while
yours isn't drawn, or is hidden whole, which means [`SceneControls.hidden`](#scene-controls) names all its nodes. A
click where the other item would be picks one of your item's refs. Your item's layers are drawn as usual.

Without `covers`, MOLDA draws your content over the other item's with a depth offset. On an item that isn't placed with
another, `covers` does nothing. `true` is the only value it takes: leave the field out otherwise.

#### Alternates

A build can answer other contents of the item for the person to look at in its place, such as its parts laid out as
they'd be printed. Put them in `alternates` beside `scene`. The example's note has one, `Title apart`, with the title
laid beside the sheet. A button in its panel shows it. This snippet is not from the example:

```ts
return {
  ok: true,
  verdict: 'Made the part.',
  scene: { glb, refs, version },
  alternates: [{ name: 'printables', label: 'As printed', content: { glb: laidOut, version: laidOutVersion } }]
}
```

| Field | Rule |
|---|---|
| `name` | Your own name for it, written like a [panel's id](#the-manifest): small letters, digits or hyphens, a letter first, and not `scene`. A build uses each name once. |
| `label` | What the person reads: 1 to 40 characters on one line. |
| `content` | A [scene content](#scene-content) without `refs` and `covers`: a `glb` inside `out`, a `version`, and a `space` and a [`legend`](#legends) if you need them. |

A build has at most 8. It fails, with the reason in its verdict, if there's a ninth, if two have one name, if a name, a
label or a [legend](#legends) breaks its rule, if a content has `refs` or `covers`, if a file is outside `out`, or if
there are alternates and no `scene`.
An empty list is the same as none. The build's [record](#numbers-records-and-history) keeps them, and their files stay
as long as the build's [folder](#the-folder-of-a-build) does. Only a build has alternates: a kind's `scene` function
answers one content.

Only the item's own 3D view draws an alternate, when [your UI asks for it](#alternates-in-the-ui). The agent's `look`
can also picture one: it takes the alternate's name as `alternate`, for an item's 3D view. Without it, `look` draws the
main content. If the person has that item's view on screen with an alternate in it, `look` also says which, as in
`The person is looking at As printed (alternate "printables").` It says nothing of it while they're on the Map, the
Assembly or another item.
The Assembly, Compare and every other picture MOLDA takes draw the main content, and so does your
[`host.scene.look`](#hostscene).

In MOLDA 1.0 an alternate is only for looking at. A 1.y may give its content refs, as an optional field.

- It has no ref map, so it has no refs. Nothing in it is picked, selected, marked, measured or
  [carried](#carrying-refs). A click on it does nothing, even with the Pin tool, and a drag turns the camera.
- While it's drawn, MOLDA draws no marks, doesn't highlight the selection, and draws no content of an item
  [placed with](#placed-with-another-item) this one.
- Its [legend](#legends) is drawn.
- Of the [scene controls](#scene-controls), `clip` cuts it, and `offsets` and `hidden` do nothing.
- The list of parts, in the panel beside the view, has no rows. It says which alternate is drawn and has a button back
  to the main content.

### `host.scene`

`host.scene.changed(project, itemId)` tells MOLDA that an item's content has changed. MOLDA calls `scene` again. It
throws for an id that is not an item of the project. If that project is no longer open, it only logs a line, so work
that takes long may end late. You don't need it after a [build](#builds): MOLDA draws what a good build answers.

MOLDA also calls `scene` at other times, such as when the list of items changes, so keep it cheap when nothing has
changed. For example, write your files again only when their bytes differ.

#### Scene controls

A scene can cut an item's content with a plane, draw parts of it moved, or hide them. The three are its
`SceneControls`:

| Field | What it does |
|---|---|
| `clip` | A `Plane`, `{ at, normal }`, in the item's frame, or `null` for no cut. What lies on the side `normal` points to is cut away. |
| `offsets` | By ref: the node your ref map gives that ref, and all under it, is drawn moved by this much, in millimetres in the item's frame. Picking answers the ref as if nothing had moved. |
| `hidden` | Refs of nodes that aren't drawn or picked. |

The person has tools of their own for the first two, MOLDA's Section and Explode, and only one of you cuts or moves at a
time. Turning Section on empties the `clip` of each item in that view, and a `clip` set while it is on turns it off.
Section is the person's own cut, so it is in no item's controls. On an item's page, Explode draws the parts apart
through `offsets`. Turning it on there empties the item's `clip`, and a `clip` or `offsets` that you set turn it off.

A ref that the ref map doesn't name a node by is ignored. Controls change no build, ref or measurement. They act on
the item's scene content only. MOLDA doesn't cut or move your [layers](#layers-and-hostscenethree): a layer that
should follow reads its [context's controls](#layers-and-hostscenethree) and does it itself, so a layer that draws a
cut face isn't cut away by its own plane.
Marks are never cut or moved. `NO_CONTROLS`, from `@molda/sdk`, is the frozen value with nothing cut, moved or hidden.

MOLDA refuses controls that break these rules, and says why. Every ref is one of the item's. `offsets` and `hidden`
name at most 500 refs each. Numbers are finite and no further than 1e9 mm from zero, a clip's `normal` isn't zero, and
there are no other fields.

From your main module:

- `await host.scene.look(project, { view, ref?, controls? })` returns a `Picture` (`data`, `mimeType`, `width` and
  `height`) of a view, as the `look` tool takes it. `controls` is by item id, and each entry may name only some of the
  three fields. An item is drawn with the fields you give and none of the others, and an item you don't name has no
  controls, whatever the window has. They apply to that picture only, and the person's view and its controls stay as
  they are. Only a 3D view takes controls. A layer in the picture gets these controls in its
  [context](#layers-and-hostscenethree). Since 1.4 the spec also takes `stage`, which pictures the Assembly as a toolkit
  stages it, and `camera` and `size`, which any 3D view takes, the Assembly or an item's `scene` view: see
  [A staged Assembly](#a-staged-assembly).
- `await host.scene.show(project, { view, ref?, controls? })` takes the person to a view as the agent's `show` does,
  and sets the controls in the window. Each item you name gets the same controls that `look` would draw it with, and the
  others keep theirs. It works only while one of your [tools](#hosttools) is running in the session, and rejects at any
  other time. A requirement check isn't a tool call. If the person is busy, the show is offered to them, with its
  controls, and the call resolves either way.

In the window, each 3D view says what is done to an item it draws ("Cut", "Moved apart", "Hidden") and has a Clear
button that removes that item's controls. "Back to my view" restores the controls the person had before your show.

For the window's side, see [Scene controls in the UI](#scene-controls-in-the-ui).

### Builds

A kind whose items are made from source files names those files and says how to build them. MOLDA does the rest: it
watches the files, decides when to build, numbers and records each build, keeps its sources, draws what it made, and
tells the agent how it went. The example's build only copies files: the note's text, which its
[check](#hostbrief) reads, and the two files the 3D view draws. This snippet is not from the example, and `make`
stands for your own code:

```ts
host.items.registerKind({
  kind: 'card',
  name: 'Card',
  sources: ['*.txt'],
  async build(item, { signal, out }) {
    const { glb, refs, version } = await make(item.dir, out, signal)
    return { ok: true, verdict: 'Made the card.', scene: { glb, refs, version } }
  }
})
```

A kind has `sources` and `build` together or neither, and `registerKind` throws for one alone or for an empty list.

#### Sources

`sources` is a list of globs, matched against a file's whole path inside the item, written with `/`. `**/` is any
number of folders, `**` is anything, `*` and `?` stay within one name, and `{a,b}` is either. `*.py` matches only at
the top of the item's folder, and `**/*.py` matches at any depth.

MOLDA passes over every file and folder whose name starts with a dot, `.molda/` among them, and `__pycache__`,
`node_modules` and `.venv`. It reads a link that stays inside the item's folder and doesn't walk into a linked folder.
A matching file is left out of the build's record, and listed in `skipped` with the reason, if it is over 256 MiB,
comes after the first 2000, can't be read, or is a link out of the folder. One over 2 MiB is hashed like the rest, so a
change to it is seen, but the history doesn't keep it, and `skipped` says so (`larger than 2 MiB, not kept`). Globs
match case as written: for an ending in either case, put braces side by side, as in `**/*.{s,S}{t,T}{p,P}`.

Name every file the build reads. A change to a file that isn't a source starts no build, and the history doesn't keep
it. A file that lies outside the item's folder and is read by several items is a [shared file](#shared-files).

`build` gets `sources`, the SHA-256 of each source file by its path inside the item, `shared`, the same for the
[shared files](#shared-files), and `skipped`, the files MOLDA left out or didn't store, each with the reason. All three
are what the build's record will say. These are the files MOLDA hashed
for this build, so a build that reads only them is exactly what the history holds. One over 2 MiB is in `sources` even
though the history doesn't store it. If your build needs a particular file, check that it is in `sources` before you
read it, instead of applying rules of your own to the folder. torno does this with `<item>.py`, and takes the reason for
its message from `skipped`. Of the files past the first 2000, `skipped` names only the first.

An entry of `skipped` is `{ path, why, shared? }`. A source is listed by its path inside the item. A shared file's entry
has `shared: true` and lists it by its path from the project's folder. The same string can be both, for example when
the item and the project each have a `common/` folder, so when you look up a source, pass over the entries that say
`shared`. An entry without it counts as a source's, also in a record written before entries said which.

#### Shared files

A kind can also say `shared`: globs of files that all its items are built from, though they are not in any item's
folder. A project's `common/` folder, imported by several parts, is the usual case.

```ts
sources: ['*.py'],
shared: ['common/**/*.py'],
```

The globs are written as `sources` are, but matched against a file's whole path inside the project's folder. They never
match inside an item's folder, whose files are that item's, and never under `.molda/` or `exports/`. The names that
`sources` passes over hold here too. A shared file is a regular file: a symbolic link that a glob matches is no shared
file, wherever it leads, and is listed in `skipped` with `shared: true`, by its path from the project's folder, not
read.

A matching file is a source of every item of the kind:

- A change to one builds all of them, 300 ms after the last change, each in its turn if the kind says
  [`atOnce`](#how-many-run-at-once).
- `build` gets `shared`, the SHA-256 of each shared file by its path from the project's folder, beside `sources`. The
  record's `shared` says the same. The two maps are apart, so a path never means two things, and a record from before a
  kind shared anything has none.
- The history stores each one under the same limits as a source. They are counted with the item's own sources in the
  first 2000 files, and in the same way a file over 2 MiB is hashed and not stored, and one over 256 MiB is not read.
- `builds.current` is false when a shared file differs from what the record was built from.
- When a record's sources and shared files both changed, `changed` lists the sources and `changedShared` the shared
  files. At most 50 of each, and `changedMore` counts the rest of both.
- A shared file that a write or an edit of the agent's own named is the agent's cause, as a source is.
- `registerKind` throws for a kind with `shared` and no `sources`, and for a `shared` that is an empty list.

[`build_sources`](#going-back) lists the shared files of a build apart from its sources, and reads one with `shared: true`.

#### When MOLDA builds

- A build starts 300 ms after the last change to a source.
- An item has one build at a time. A change during a build aborts its `signal`. When that build has ended, one more
  starts, however many changes there were. Different items build side by side, so your `build` runs for several at
  once unless the kind says [otherwise](#how-many-run-at-once).
- When a project opens, MOLDA builds each item whose last record doesn't match its sources, each whose newest good
  build has lost its [folder](#the-folder-of-a-build), and each whose newest good scene has files that are gone or that
  it refuses.
- The person can press "Rebuild" in the Map, and your main module can call `host.builds.request(project, itemId)`.

Builds run whether or not your [readiness checks](#hostreadiness) pass. If a build can't work yet, answer a failed
one that says why.

`signal` also aborts when the item is deleted, when the toolkit is switched off or unloaded, when the project is
closed (but for a [long build](#long-builds), which goes on) and when the app quits. Stop your work when it does. MOLDA still waits for your `build` to return before it
starts the item's next one. A cancelled build leaves no record and takes no number, whatever it answers or throws.

A build has 10 minutes, unless its kind is [long](#long-builds) and sets `limitMinutes`. After that its `signal`
aborts, and it is recorded as failed with "The build did not finish in 10 minutes." (or the kind's minutes).

#### How many run at once

`atOnce` is the most builds of your kind's items that run at the same time, a whole number of at least 1. Without it
there is no limit. Set it if your kind has a single engine or a tool too heavy to run twice. The other builds wait, and
start in the order they became ready, which is 300 ms after the last change to each. A change to a waiting item sends
it to the back of the line. The count covers every project, and three kinds of place add to it: a cancelled build keeps
its place until your `build` returns, so does a [hold](#holding-an-items-turn) while it runs, and so does a long build
that goes on after its project was closed. A build that waits behind such a one says so in the window, naming its item
and project.

torno sets none. It keeps an engine for each item it has built. pino sets 1, since one engine builds its boards.

#### Long builds

A kind whose builds may run for minutes sets `long: true`. As for any build, MOLDA holds the agent's turn for 15
seconds. After that it lets the turn end instead of asking the agent to wait. The next prompt and the `builds` tool name
the build as still running, with its progress, and say that `build_wait` may be called again to keep waiting. Each call
waits 120 seconds at most, so the agent calls it in a loop. Once the build has ended, the prompt says how. A build that
failed after the turn ended holds the next turn, like any failed build the agent hasn't answered yet.

The window offers Cancel beside a long build. A build the person cancels leaves no record and takes no number, as when
a source changes, and the next prompt tells the agent. MOLDA doesn't build the item again until one of its sources
changes, an item it [reads](#items-that-read-other-items) gets a new good build, or `host.builds.request` asks for it.
Opening the project again builds it too, if it still needs a build.

Closing the project, or opening another, doesn't stop a long build that runs (for an open, unless its engines run in a
container: see below). It goes on to its end while the person
works elsewhere, and its record is written as any other's. The Projects room shows it on the project's card, with its
progress and a Cancel, and once it has ended, how it came out, until the project is opened again. MOLDA tells the
person in a notice when it ends. Nothing else of that project starts meanwhile: no build that waited, no reader's build
and no check. Those catch up when the project is opened, as at any open. The sources are read again when your `build`
returns, as always, so a file changed meanwhile cancels the build and leaves no record. Opening the project while the
build runs finds that build, with its progress, and never starts it a second time.

Such a build may use what its `build` was handed (`out`, `progress`, `signal`, `reads`), `host.engine` and
`host.cache`. From within its own run, and from what it calls (another toolkit's provided API too), what only reads is
answered as if the project were still open: `items.get`, `items.list` and `items.frame` as they last stood while it was
open, and
`builds.latest`, `builds.state`, `builds.current` and `builds.out` from its records as they are now, with
`storage.dir` of your own folder in it. What starts or writes something is refused, in words that say the project was
closed while its long build goes on: `builds.request` (logged, not thrown), `builds.hold`, `jobs.run`, `items.place`,
`items.needs`, `items.readSource`, `brief` and `scene`. What the build leaves running (a timer, a promise, an engine's event) keeps its
run's mark while a build of that project goes on; what began outside the run, such as an engine's event of an engine
started before it, reads nothing of the project. A build whose failure is such a refusal (what it threw, or the error
that caused it, says the refusal's words, or its failed answer says them in its verdict or a problem) is cancelled, with
no record, as the close would have cancelled any other: the card says why. A refusal you catch, followed by a failure of
your own, is recorded as failed, as any other. An engine the build starts is mounted with its own project, whichever is
open, and stays until the build ends, though the project was closed or another was opened. Every other container that
mounts that project, a shared engine of your toolkit too, ends at its close and at another project's open, as before.

Where such a build's toolkit, or a toolkit it uses through `host.use`, runs its engines in a container, opening another
project while it goes on would hand that project's work to engines mounted with the first, so MOLDA asks first, in the
quit's words with "Open" and "Keep building": "solve is still building (solving, 50%). Open and lose it?". A yes ends
those builds with no record, and the open goes on; "Keep building" opens nothing, and so does a window that cannot ask
or answer (unlike a quit, which then goes on). Closing to the Projects room asks nothing, and the build goes on. Engines that run on this computer are not asked about.

While a long build runs, of the open project or of one that was closed, quitting MOLDA asks the person first, in the
window, naming each such item with its progress line: "solve is still building (solving, 50%). Quit and lose it?",
with "Quit" and "Keep building". A yes goes on as it would have, and the build is lost, with no record. A failed exit
and a crash ask nothing, and nor does a window that cannot ask (its page is gone or does not respond). On Linux a
signal (as at a logout) quits without asking.

A long build has 10 minutes too, unless the kind sets `limitMinutes`: a whole number of minutes from 10 to 720, such as
`limitMinutes: 240` for a solve that may take hours. `registerKind` throws for another value, and for `limitMinutes`
on a kind that is not long. Nothing else changes: the turn's hold, `build_wait`, Cancel, progress and a quit behave as
for any long build. It came in SDK 1.1, so a toolkit that sets it says `"sdk": "^1.1.0"`.

Every build, long or not, can say what it is doing with `ctx.progress(line, fraction)`. `fraction`, from 0 to 1, is
optional. The call is cheap, so make it as often as you like. MOLDA keeps the newest line, cut to 200 characters, until
the build ends, and ignores calls made after that. The `builds` tool and `build_wait` show it. The status line and the
prompt show it for a long build, and the prompt cuts it to 80 characters. The window gets a new line at most 4 times a
second.

#### What `build` answers

A `BuildAnswer` has these fields:

| Field | What it is |
|---|---|
| `ok` | `false` if nothing was made. `true` with errors in `problems` means it was made, with errors. |
| `verdict` | One line for the person and the agent: what the build made, or why it did not. MOLDA keeps 500 characters. |
| `problems` | Optional. See [Problems](#problems). MOLDA keeps 100, and 2000 characters of each message. |
| `scene` | Optional. The [scene content](#scene-content) of this build. Both files are inside `out`. |
| `alternates` | Optional. At most 8 [alternates](#alternates), each a content with its files inside `out`. |
| `card` | Optional. The path of a PNG or SVG inside `out`, at most 1 MiB, for the item's [card on the Map](#the-map-card). |
| `output` | Optional. What the build printed. MOLDA keeps the last 8 KB, in memory, until the item's next build. |
| `data` | Optional. What you want to know about this build later, as JSON of at most 64 KB. MOLDA keeps it in the record and doesn't read it. |

A `build` that throws has failed, with the error's message as its verdict. An answer that isn't a `BuildAnswer` has
failed too, with "<toolkit> gave no answer MOLDA could read." So has one with more than 64 KB of `data`, with `data`
that isn't JSON, or with a scene file outside `out`.

After a good build, MOLDA draws its `scene`. A good build with no `scene`, or `null`, means there is nothing to draw,
and MOLDA removes what it drew before. After a failed build the last good scene stays drawn and is marked stale, in
the window and in the line under a picture that `look` takes of a 3D view, such as
`Stale: box (#3 failed, #2 drawn)`.

A ref below an item, such as a face by its number, may not mean the same thing in the next build. Your kind says
which ones do with `lasting(rest)`, where `rest` is what follows `<item>/`. It must be synchronous and have no side
effects. When a new good build is drawn, MOLDA drops from the selection each ref of the item for which `lasting`
doesn't return `true`. With no `lasting`, it drops every ref below the item. The item's own ref stays. torno returns
`true` for a part (`box/lid`) and `false` for a face or an edge (`box/lid/F12`). A mark keeps its point, and its ref
only records what was said at the time. A kind with [`carry`](#carrying-refs) can keep these refs by saying what each
one has become.

#### Problems

A problem is `{ message, severity?, code?, ref?, at? }`:

- `severity` is `error`, `warning` or `info`. Leave it out, or give anything else, and it's an error. An `info` is a
  note. It fails nothing, and the agent is told it after the errors and warnings, headed `note:`.
- `code` is your own name for this kind of problem.
- `ref` says where the problem is.
- `at` is `{ view, data }`, a place in one of your views that isn't a ref. `view` is `<item>/<view id>`, never the 3D
  view. `data` is JSON of at most 4 KB, like a mark's anchor. If it's larger or isn't JSON, the build fails.
  [Jobs](#hostjobs) report problems in the same form, under the same rules.

A record's `counts` says how many problems of each severity your build answered. MOLDA counts them all before it cuts
the list to the first 100, so put the errors first. A build with `ok: true` and at least one error
reads `#12 made, 3 errors, 1 warning` in the status line, in the project's list of items and in the prompt, and MOLDA
doesn't hold the turn for it.

The agent can run `show({ view, problem: 2 })` to go to a problem of the item's latest build, by the number the prompt
and the `builds` tool give it. If the problem has an `at`, and `view` is the item or that same view, MOLDA opens the
view and passes it `data` through [`ctx.onShow`](#views). Otherwise it shows `ref` in `view`.

#### The folder of a build

Each build gets a folder of its own, `<project>/.molda/<toolkit id>/builds/<item id>/<number>/`. MOLDA makes it, empty,
before it calls `build`, and passes it as `out`. Write the build's files there. If the build is cancelled, MOLDA
deletes the folder.

MOLDA also decides when the others go, so don't delete them yourself. After each record it keeps the folders of the
item's newest 5 records and of its newest good one, and deletes the rest. A record's `kept` says whether its folder is
still there when you read it, and `host.builds.out(project, itemId, number)` returns its path, or `null`. Nothing is
drawn from a folder that has gone. To keep something about a build for longer than its folder, answer it as `data`.

#### Numbers, records and history

Builds are numbered from 1 for each item, and the numbers carry on across runs. `build` is given its number before it
runs. A cancelled build takes none, so the next build gets the same number, and an empty folder.

MOLDA records each build that wasn't cancelled in `<project>/.molda/builds/<item id>.jsonl`. It keeps the newest 500,
and the newest good one as well if it is older than those. A record (`BuildRecord`) has the number, `status` (`ok` or
`failed`), the times, the verdict, the problems, the scene, `data`, `kept`, the SHA-256 of each source and of each
shared file, and `skipped`.
It also says [why the build was made](#why-a-build-was-made). It doesn't have the output.

Before `build` runs, MOLDA hashes the sources and stores each file of 2 MiB or less once, by its hash, in
`<project>/.molda/history/files/`. Nothing is removed from there yet, and nothing in the app reads it yet. Your
`build` reads the files itself, afterwards, so MOLDA hashes them again when `build` returns or throws. If any of them
differs, the build counts as cancelled, even though it has answered: its `signal` aborts, it leaves no record, and the
item is built again.

If you hold on to what a build made, such as a model in an engine, remember the number it was built under, and use it
only for the record with that number. Watching `signal` isn't enough, because MOLDA can also record an answer as failed
without aborting it, for example when the scene files are outside `out`.

#### Why a build was made

MOLDA writes three things in a record about what led to the build. A build's answer can't set them.

`cause.by` says who or what asked for it:

| `by` | The build was asked for by |
|---|---|
| `agent` | The agent: one of its tool calls, or a source that a Write or Edit of its own named. |
| `person` | The person in the window: "Rebuild", a call from your UI, "Go back", or a source they changed in your panel ([`writeSource`](#changing-a-source-for-the-person)). |
| `toolkit` | A `builds.request` that MOLDA could tie to neither a tool call nor a UI call. |
| `outside` | Any other change to a source, including one made while the agent was working. |
| `reads` | A change in what the item [reads](#items-that-read-other-items). |
| `open` | The project being opened, or an item that is new to MOLDA, with no build that matched what was there. |

A later 1.y may add values, so pass over one you don't know. A record made by an older MOLDA has no `cause`.

If a turn of the chat was running when MOLDA saw the change, `cause.turn.prompt` is the id of that turn's prompt in the
chat's log, whatever `by` says. The record has the id only. The words are in the log, if the log is still there.

`cause.note` is what you passed to `host.builds.request(project, itemId, { note })`, such as `corner_r set to 4`.
MOLDA keeps it as one line of at most 200 characters and shows it as written, after who asked. It doesn't parse it.

The person reads this at the foot of the item's page and in the Map's list of builds, where each build has who asked
for it (your toolkit's name for a `toolkit` cause), what changed, when, and your `verdict`. MOLDA never reads your
`data` to say more, so if the person should see a value, such as a parameter you set, put it in the `note` or the
`verdict`.

You never say who asked. MOLDA knows which call you are in. A `request` made inside a tool's `run` is the agent's, and
one made inside a `ui.handle` handler is the person's. Both still hold after an `await` or a timer that the call waits
for. A `request` is your toolkit's when MOLDA can't tell which call it began in, as with an engine's event.

When several changes go into one build, `cause` is that of the newest change the build read. A build that records a
fault in what the item reads is `reads`. A cancelled build leaves no record, so it leaves no cause either.

`changed` lists the sources that differ from those in the item's previous record, whether that build was `ok` or
`failed`. Each is a path inside the item, with `/`, and a source that was added or removed counts. It holds at most 50
paths, and `changedMore` counts the others. It is empty if no source differs, which happens when you ask for a build
with nothing changed. An item's first record has no `changed`, and neither does the record of a build that ran out of
time before the sources were read. `changedShared` does the same for the [shared files](#shared-files), by their paths
from the project's folder. It is left out when none differs, and `changedMore` counts what is past the first 50 of both
lists.

#### Asking about builds

Each of these takes the project and an item's id.

| Call | Returns |
|---|---|
| `host.builds.latest(project, itemId, most)` | The item's last records, newest first, one if you leave out `most`. |
| `host.builds.state(project, itemId)` | How the item's builds stand, as a `BuildState`. |
| `await host.builds.current(project, itemId, record)` | Whether the item's sources and shared files are still those `record` was built from. |
| `host.builds.out(project, itemId, number)` | The folder of that build, or `null` if it has gone. |
| `host.builds.request(project, itemId, { note })` | Nothing. It builds the item as if a source had changed. The [note](#why-a-build-was-made) is optional. |

In a `BuildState`, `status` is `pending` while a change settles or a build waits its turn, `building` while one runs,
`ok` or `failed` after the last record, and `idle` for an item with no record. `number` is the build the status is
about. `stale` means something is drawn from an older build. `counts` comes with `ok` and `failed`. While a build runs,
`progress` may hold the newest line it gave with [`ctx.progress`](#long-builds) (`line`, `fraction` if it gave one, and
`since`). A pending build may list in `waitsFor` the items it [waits for](#items-that-read-other-items), and `blocked`
says why an item isn't being built when the cause is outside it. `behind` names what an item that [waits to be
asked](#a-reader-that-waits-to-be-asked) reads and has been built since its newest good build. `failed` is there while
the item's newest record is a failed build, with its `number` and `verdict`, even while the next build is pending or
building, so what is drawn is older than that failure.

Use `current` rather than hashing the folder yourself. It applies MOLDA's own rules for [sources](#sources). It also
returns `false` when it can't tell, for example for an item nothing builds or a folder it can't read.

All of them throw if the project isn't open or has no such item, except `request`, which only logs a line for a
project that isn't open.

#### Holding an item's turn

Sometimes you need to work in an item's folder, or with an engine, while no build of that item runs. torno does this to
measure a part after a reopen, when no engine holds its geometry and it has to build the model again without recording
a build.

```ts
const result = await host.builds.hold(project, item.id, async (signal) => {
  // No build of this item runs until this returns.
  return rebuildForMyself(item, signal)
})
```

A hold takes the item's turn in the queue and gets no number, record, folder or status line. It waits for a running
build and for anything queued ahead of it, and a build that becomes ready during the hold waits. For a kind with
`atOnce`, it takes one of those places. `hold` returns what your function returns.

The function has 2 minutes from when it starts, and the wait before that isn't counted. After that its `signal`
aborts, the call rejects with `<item>'s hold took more than 2 minutes.`, and the turn is free even if your function is
still running, so stop when the signal says to. The signal also aborts if the item is removed, your toolkit is
switched off or the project is closed. In those cases the turn stays taken until your function returns or its 2 minutes
are up. `hold` rejects for an item that nothing builds.

Don't ask for a second hold of the same item from inside one, or for a hold from inside that item's `build`. It would
wait for the turn you already have. A source can change during a hold, so if your result depends on the sources, call
`current` afterwards.

#### What the agent hears

The next prompt says how each build that ended since the last one went (`Build box #2 ok: Made 1 part in 0.1 s.`),
five at most, and names what is still building. Under the latest one to end, it lists up to five of its problems,
errors first. The agent has `mcp__molda__builds`, which lists the records, and
`mcp__molda__build_wait`, which waits for running builds for up to 120 seconds, 60 if it doesn't say.

A turn doesn't end while a build that started during it is running. MOLDA waits up to 15 seconds, then holds the turn
and tells the agent to call `build_wait`. It also holds a turn in which an item's last build failed and none of the
item's sources have changed since, and asks the agent to fix it or say why it stays failed. It holds once for each
failed build: when the agent stops again with the same one, the turn ends. A turn is held twice at
most.

#### Compare

The person can pick two builds of an item in the Map and press "Compare", or press "Compare" on a build in the history
at the foot of the item's page, which takes that build and the good one before it. MOLDA shows the item's view twice,
side by side, with its [panels](#panels), and under them what your kind says changed. The agent reads the same lines with
`mcp__molda__compare` and `{ item, from?, to? }`. By default `to` is the newest good build whose folder is there, and
`from` the good one before it. Either may name any other recorded build whose folder is there, so `from` can be the
newer one, and either can be a failed build. For a build whose folder has gone, MOLDA answers
`#7 is no longer kept: the newest 5 and the newest good one are`.

The 3D view needs nothing from you: each side draws that build's own scene. For your own views, see
[Views in Compare](#views-in-compare).

To say what changed, give the kind a `diff`:

```ts
async diff(item, from, to, { project, signal }) {
  // from and to are each { record, out }
  const lines = describeChanges(await facts(from.out), await facts(to.out))
  return { lines, data: { changed: ['lid'] } }
}
```

- `lines` is a list of strings, one fact each. MOLDA keeps 200, each made into one line of at most 500 characters.
- `data` is optional JSON of at most 1 MB, which your views get in Compare. Put anything larger in a file in `to.out`
  and name it in `data`.
- You have 30 seconds. `signal` aborts only when they are up. Closing the page, or the project, doesn't abort it.
- The window and the agent can ask about the same pair at the same time, so two `diff` calls may run at once. If you
  write a file into `to.out`, write it under a name of its own and rename it into place.
- A `diff` doesn't hold the item's turn, so builds go on meanwhile. If one of the two folders is pruned before you
  answer, MOLDA refuses the comparison.

With no `diff`, MOLDA shows both builds and says `<toolkit> has no words for what changed`. If `diff` throws, takes too
long or answers something MOLDA can't read, it shows both builds with a line saying so. torno compares the facts each
build left in its folder, and lists the parts that were added or removed and those whose face count, edge count or
volume changed.

#### Carrying refs

A ref your `lasting` doesn't keep may name something else after the next build. A kind with `carry` says what such a
ref has become:

```ts
async carry(refs, item, { project, from, to, signal }) {
  // For each ref of the build `from`, its like in `to`, or null for none.
}
```

MOLDA knows which build each ref it holds was named in. It holds refs in the selection, in marks, in link checks and in
the params of your requirement checks that you name in `refs`:

```ts
host.brief.registerCheck({ id: 'near', refs: ['a', 'b'], input: { a: z.string(), b: z.string().optional() }, ... })
```

Each key in `refs` has to be in `input`, or the check isn't registered. Its value is one ref of the item or a list of
refs, with nothing nested.

- MOLDA calls `carry` once for each `from`, with `to` the item's newest good build. `from` isn't always the build just
  before, so a ref held while your toolkit was off or had failed is carried once it's back.
- It asks after each new good build, before older build folders are deleted, and when the person picks something in
  the window while it still draws an older build. It also asks when your toolkit is loaded
  again, when it is switched on again in the project, and when the project opens. If the folder of `from` is gone, the
  ref has no like and there's no call.
- You have 10 seconds. `signal` aborts when they're up, and then no ref from that call has a like. A ref missing from
  your answer has none either. If `carry` throws, or answers anything but an object whose values are refs of the item
  or `null`, no ref from that call has a like.
- A ref you carry takes the old one's place. In an entry of the brief, the check changes and nothing else does: not
  its author, its words or its time.
- With no like, a ref leaves the selection. A mark keeps its point and its old ref. An entry keeps its check as it was
  and reads `Not checked: <ref> of #<from> has no like in #<to>` until the person or the agent changes the check. In a
  list, one member with no like means the whole list stays as it was.
- While a ref is being carried, MOLDA takes it out of the selection and doesn't run a check that names it.
- For a kind with no `carry`, nothing is carried. The selection drops these refs, marks keep theirs, and checks run on
  the refs as they are.

#### Going back

The person can go back to an earlier good build of an item. MOLDA writes that build's sources into the item's folder
and builds again. Nothing is rewound: the result is a new build with a new number, the ones in between stay, and its
record says `backTo`, the number of the build they went back to. MOLDA sets `backTo`. A build's answer can't. If that
first build is cancelled, or the sources have changed again by the time it reads them, no record says `backTo`.

Only the item's sources change. A [shared file](#shared-files) is never written, since that would change other items
under the person's hand. The plan lists the shared files that differ from the build's, says they stay as they are, and
the build that follows then has no `backTo`, because it was not made from what the build they went back to had. A later
1.y may offer to restore them. MOLDA writes the files the build had and removes the sources it didn't have, all of
them or none. It never destroys bytes it can't give back, so every file it writes over or removes has to be in the
history as it is now. Otherwise it refuses and says which file. A file over 2 MiB is never in the history. It also
refuses while the agent's turn or a job of the item runs, while a build of the item is on its way, for a failed build,
and when a file changed after the person was shown the plan. `molda.json`, the brief, the links and the marks stay as
they are. Only the person can go back. The agent can read what a build was made of with the `build_sources` tool. If a
crash stops a write partway, hidden `.<name>.molda-back-*` files can stay in the item's folder. The next Go back of
that item deletes them, as does the next [change of a source in your panel](#changing-a-source-for-the-person), which
is written the same way and waits for a Go back of the item to end, as a Go back waits for it.

If your toolkit keeps something about an item besides its sources, the kind's
`wentBack(item, { project, to, signal })` can restore it from `to.data`, where `to` is the record they went back to.
MOLDA calls it after the files are written and before the new build, and gives it 10 seconds, after which `signal`
aborts. If it throws or runs out of time, MOLDA logs that, undoes nothing and builds anyway. Nothing builds in the
item's folder until it returns, so don't wait there for `host.builds.hold` on that item: its turn can't start.

### `host.jobs`

A job is long work on one item that isn't a build, such as a search that may run for many minutes. No source change
starts it, no build waits for it, and it doesn't hold the turn.

The example's `slow_count` tool starts one and answers right away, so the agent's call doesn't wait for the job. This
is a shorter version:

```ts
// Rejects here for a job MOLDA won't start, so the tool refuses in its words.
const { done } = await host.jobs.run(project, { item, label: 'Counting' }, async (say, signal) => {
  for (let n = 1; n <= to; n++) {
    await pause(1000, signal)
    if (signal.aborted) return { verdict: `Cancelled at ${n - 1} of ${to}.` }
    say(`Counted ${n} of ${to}.`)
  }
  return { verdict: `Counted to ${to}.` }
})
```

`run(project, { item, label }, fn)` answers in two steps. It rejects, without calling `fn`, for a job MOLDA won't
start: the item already has a job (`<item> is already running <label>.`), the label is empty, the project isn't open or
has no such item, your toolkit is switched off there, or MOLDA is quitting. Once it accepts the job it resolves to
`{ done }`, while the job runs. `done` resolves to what `fn` returns, a `JobEnd`: `{ verdict, problems? }`. It rejects
if `fn` throws or returns no verdict, even at once, and when MOLDA gives up on the job. You needn't look at `done`:
MOLDA tells how the job ended either way, and a `done` you ignore raises no unhandled rejection.

A tool that has to answer with the result can wait for `done`. The job then gives the person a status line and a
"Cancel". Give the work both signals, with `AbortSignal.any([signal, ctx.signal])`, so that a cancel
of the call stops it too.

The status line shows `<label> for <item>` with the last line you `say` and a "Cancel" button. MOLDA keeps the newest
200 lines, each cut at 2000 characters, and 80 characters of the label. `signal` aborts when the person presses
"Cancel", when MOLDA quits or fails, when your toolkit is released or switched off in the project, when the item is
removed and when the project closes. Heed it. After 10 seconds MOLDA gives up on the job: it records it as ended,
logs it and rejects `done`, though it can't stop your code. If `fn` returns a `JobEnd` after the signal, that verdict
is the one told. If it throws instead, the verdict is `Cancelled.`

The next prompt says `<label> for <item> ended: <verdict>`, with up to five problems, errors first, then warnings, then
notes, and says it once. A prompt names five ended jobs at most and counts the rest. The agent's `mcp__molda__jobs`,
with an optional `item`, lists the running jobs and the last one that ended for each item, and `builds` mentions an
item's running job. The verdict becomes one line of at most 500 characters, and a prompt shows less of it.

A job's [problems](#problems) are kept as a build's are: 100 of them, with 2000 characters of each message, and their
`code`, `ref` and `at`. As with a build, `at.data` over 4 KB, or data that isn't JSON, fails the job: `done` rejects,
the verdict says why and no problem is kept. A problem with no `message` is left out, and so is a `code`, `ref` or `at`
that has the wrong shape. The prompt and `jobs` number them. `show({ view, problem: 2, job: true })` goes to a problem
of the item's last ended job, as it does to a build's, and passes `at.data` to your view through
[`ctx.onShow`](#views).

`host.jobs.state(project, itemId)` returns `{ label, startedAt, lines }` for the running job, or `null`. Jobs are kept
in memory, so none of this survives a restart. A change to the sources doesn't stop a job. If its result is only good
for one build, remember that build's number and compare it with the newest when you finish.

### Exports

An export is something the person takes out of MOLDA from one good build of an item, such as a file for another
program. MOLDA draws the export page, makes the folder, keeps the record and deletes old sets. You write the files.

```ts
host.exports.register({
  id: 'words',
  kind: 'note',
  name: 'Its words',
  line: 'One text file of the note',
  options: { capitals: z.boolean().default(false).describe('In capitals') },
  pieces: async (item, { build }) => [{ id: 'title', name: 'Title' }, { id: 'body', name: 'Body' }],
  async make(item, { capitals }, { build, out, pieces, signal, say }) {
    // write one file for each id in `pieces` into `out`
    return { verdict: 'Made 2 files.', files: ['title.txt', 'body.txt'] }
  }
})
```

- `id` is small letters, digits and hyphens, a letter first, and each is registered once. `kind` is one of your
  toolkit's kinds. `name` is 1 to 40 characters, and `line` says in one line what the export makes.
- Each option is a `z.number()`, `z.boolean()` or `z.enum([...])` with `.default(...)` and `.describe(label)`. The page
  draws a field for each. MOLDA refuses to register an export with any other zod type.
- `pieces(item, { project, build, signal })` is optional. It lists the separate things in this build that the export
  can make a file for, each `{ id, name }`, within 10 seconds. The page shows a tick beside each, all ticked at first.
  A saved export of all of them takes in a piece that appears later. A saved export of a chosen list keeps to that
  list, and the page says when the build has a piece the list leaves out or lacks one it names.
- `make` gets the options with their defaults filled in. In its third argument, `pieces` holds the ids to make files
  for, or `[]` if the export has no `pieces` function. `out` is an empty folder MOLDA made. It returns
  `{ verdict, files, problems? }`. `files` names at least one file, each by its path inside `out`, with `/` between
  folders. Each has to be a plain file that no link leads to.
- File names must not contain the build number or a time. With the same options and pieces they stay the same from one
  build to the next, because MOLDA writes a saved export's files under those names every time. If a saved export is
  asked for the same pieces as last time and the names differ, MOLDA writes nothing and says which names came and went.
- Two names that differ only in capital letters, or in how an accented letter is stored, are one name to MOLDA, since
  some computers take them for one file. If two of the chosen pieces have such ids, `make` isn't called and MOLDA says
  which two. This holds for an export that puts every piece into one file too. If `files` names two such files, there's
  no set. Two saved exports that name them name the same file.
- `make` runs as a [job](#hostjobs) of the item, with "Cancel", and `signal` aborts as a job's does. If it throws, if
  it's cancelled, or if `files` names something that isn't a file in `out`, there's no set: MOLDA deletes the folder,
  and the job ends with the reason.
- `advice(item, { project, build, signal })` is optional. It returns `{ line, suggest? }` or `null`, within 10
  seconds. The page shows `line` beside the export, for example to say which one suits how this item is made. With
  `suggest`, `{ options, pieces: 'all' }`, the page also offers to save the export with those settings in one click.
  Nothing is saved until the person clicks.
- `suggest` also decides an item's usual export, which its row on the Export page makes with "Make usual". Of the
  exports of the item's kind, in the order you register them, the first whose `advice` answers a `suggest` is the usual
  one. The row says its name and your `line` before the press, and the press makes one set with those options and all
  pieces. Where you can't tell which export fits, suggest nothing. If an `advice` throws or is slow before any
  suggests, the item has no usual export for that build. MOLDA asks only for rows on screen, a few items at once, and
  keeps each answer by item and build number until it quits, so `advice` should depend on the build alone.

#### A worked export

torno's [STL export](https://github.com/luisg0nc/torno/blob/main/main/exports.ts) shows how the pieces fit. Its id is `stl`, its kind is `part`
and it has two options, `tolerance` and `angle`, each a `z.number()` with limits, a default and a label.

- `pieces` reads the build's `facts.json` and lists each part that can go into a mesh. It leaves out bought parts and
  parts with no solid.
- `make` writes one file for each ticked part, named `<item>-<part>.stl`. For each, it asks the engine for the file,
  writes the bytes into `out` and has the engine read the file back. It throws, naming the file, if the check fails, so
  no set is left with a bad file in it. Before each file it calls `say`, which is what the status line shows. A part
  that is printed with a way down goes into the file as it lies on the bed.
- The verdict says how many files there are and which parts were turned.
- `advice` reads how the parts are made. It has a line for a build with no `making.json`. Its 3MF export suggests
  its settings where every part that is made is printed, and its STEP export where every one is machined. Where the
  parts are made in different ways, none suggests and each says so.

With two parts, `tub` and `lid`, and the item `box`, the set holds `box-tub.stl` and `box-lid.stl`. The names carry no
build number, so a saved export writes over the same two files each time.

A format's id has to start with a letter, so torno's 3MF export is `plate-3mf`.

#### Sets

A set is the files one `make` wrote. Its folder is under `<project>/.molda/<toolkit id>/exports/`, which is MOLDA's to
write, so [`host.storage.dir`](#hoststorage) refuses `exports` as a first name. MOLDA tells git to ignore these
folders. The record of them, `.molda/exports.json`, is kept in git.

MOLDA keys a set by its item, export, build, options and pieces. Asking for the same again gives the set that's there,
and `make` doesn't run. After each new set, MOLDA prunes: for each item and export it keeps the sets of the newest 3
build numbers that have one, every set the person keeps, and every set whose job is running. It deletes the others,
folder and record. It deletes nothing else in your storage.

#### Saved exports

The person can save an export with its options and pieces, then run it again with one press of "Export" (the item's
saved exports) or "Export all" (every item's). Each runs as a job of its item, from the newest good build. Its files go
to `<project>/exports/<item>/`, under the names `make` gave them. Whether that folder is kept in git is the person's
choice. "Keep up to date", off until the person turns it on, runs the same after each good build. If builds land
faster than it can export them, only the newest is exported. A failed build runs nothing. It never holds a turn.

MOLDA writes each file under a temporary name and renames it, so a program that reloads on a change never reads half a
file. It follows no link there, and it writes over a file only if it wrote that file and the bytes are still the same.
For any other file it writes nothing from that run and names the file. The page then offers "Replace it" and "Remove
it" for each, and with several, "Replace all" for one saved export, which first asks with every file listed. When two
saved exports name the same file, the one that wrote it first keeps it.

If a piece leaves the build, its file stays where it is, and the page says which build it's from, with "Remove it". If
the piece comes back, its file is written over.

The agent has `mcp__molda__exports`, which lists saved exports and sets, and `mcp__molda__export`, which makes a set,
runs saved exports or switches "Keep up to date". The person is asked before `export` runs, as the chat's mode has it.
It can't replace or remove a file MOLDA didn't write.

### Shelf entries

The shelf is a folder outside any project, where the person keeps things to use again. An entry is a folder of files.
Your toolkit says what kinds of entry it has:

```ts
host.shelf.registerKind({
  kind: 'snippet',
  name: 'Snippet',
  into: ['note'],
  read: async (dir, { signal }) => describeSnippet(dir, signal),
  place: (entry, item) => `shelf/${entry.id}`
})
```

- `kind` is small letters, digits and hyphens, a letter first, once for each toolkit. `into` lists your item kinds an
  entry can be put into.
- `read(dir, { signal })` returns `{ name, line, problems }` for a folder that is an entry of this kind, or `null` for
  one that isn't. MOLDA shows the `line` and the `problems`, and doesn't refuse the entry for a problem. The entry's
  name is the one given to `shelf_put`, so MOLDA doesn't show yours. You have 10 seconds. MOLDA keeps 2000 characters
  of `line`: blank lines between paragraphs and lines that begin with `- ` are kept, as paragraphs and a list, and any
  other run of whitespace is one space. It keeps 300 of each problem, and 10 problems.
- `place(entry, item)` returns the folder inside the item where a copy goes. It's a relative path written with `/`,
  with no `..`, `.git` or `.molda`, and the function must be pure. MOLDA also calls it when it lists the shelf, to see
  which items hold a copy.

A kind may also make a picture of an entry for the Shelf room:

```ts
preview: async (dir, out, signal) => ({ glb: await makeGlb(dir, out, signal) })
```

`preview(dir, out, signal)` reads the entry's copy in `dir` and writes only inside `out`, an empty folder MOLDA makes and
deletes afterwards. It answers a `Preview` or `null`. A `Preview` is one of two shapes, never both:

- `{ glb, space? }` is the whole path of a self-contained `.glb` in `out`. MOLDA draws its own picture of it, so you set
  no camera or light. `space` is as in a [scene content](#scene-content).
- `{ image }` is the whole path of a PNG or SVG in `out`, at most 1 MiB. MOLDA tells which by its first bytes and shows
  it only as an `<img>`, never inline, as it shows a logo.

MOLDA keeps the picture in its own cache, by the entry's id, its version and when that version was made, and by your
toolkit's version, so another version of either makes it again. It asks only for entries on screen, in the Shelf room
or in the shelf that opens over a project, one at a time over the whole app,
and never while a build of your toolkit runs or waits. No project is handed to it, since the shelf is outside any. You
have 30 seconds, and `signal` aborts then, when your toolkit is released and when the entry leaves the screen. A `null`, a throw, a slow answer or a file that isn't what it
says shows your logo instead. MOLDA logs that and tells the person nothing. It asks for that picture again only after
your toolkit is released, one of its checks finds something else, or its environment is synced.

The agent puts a folder on the shelf with `shelf_put({ item, folder, id, name })` and puts a copy into an item with
`shelf_use({ entry, item })`. Both follow the chat's mode, as [`item_new`](#hostitems) does. In "Ask before edits" the
person is asked, in "Accept edits" and the other modes that edit without asking the tool just runs, and in "Plan first"
MOLDA refuses it and tells Claude why. A `shelf_put` over an entry that is already there, from a copy of it or with
`replaces`, and a `shelf_use` with `replace: true` are the exception: they lose something MOLDA can't give back, so the
person is asked in every mode but "Plan first". Only a put of a new entry, and a use without `replace: true`, follow the
mode. The card of either tool says what a yes does, and Claude doesn't ask a question of its own first, so your skills
shouldn't tell it to.

The `shelf` tool lists at most 50 entries, those with a copy in the project first. After those come the newest, or with
a `query` the best matches, and the list says how many more there are. It gives 120 characters of each `line` and ends
one it cut with `…`, all on one line. Asked for one entry by its id, it gives the whole line that MOLDA keeps, with its
paragraphs and lists. In the window, the Shelf
button in the bar offers the same copies to the person, and the Shelf room is where they remove an entry or choose
another folder for the shelf. A list in either shows one line of a `line`; the whole of it, laid out in paragraphs and lists, is shown once the entry
is chosen.

`shelf_put` takes a folder inside the item. With `from: 'project'`, the path in `folder` starts at the project's folder,
so the agent can put a folder that isn't in any item. The kinds of the item it names still read the copy. The path can't
go through `.molda`, `.git` or a link.

- On `shelf_put`, MOLDA copies the folder and then asks your kinds, in the order you registered them, to `read` the
  copy. The first that answers takes it. Putting an id again adds a version, as long as the toolkit and kind are the
  same, and only from a copy of the entry (a folder whose `.shelf.json` names it, at the version the shelf has) or
  with `replaces: <version>`, the version the shelf has. From any other folder MOLDA refuses and says so. The folder an update was put from is marked as a copy of the new version; other copies stay
  behind until `shelf_use`, and the Shelf room's "Used in" says which.
- A copy holds plain files and folders, up to 64 MiB and 5000 of them. `.git`, `node_modules`, links that stay
  inside the folder and the files macOS's Finder leaves (`.DS_Store`, names that start with `._`) are left out. A link that leads out of it stops the whole copy. The shelf holds 500 entries.
- `shelf_use` writes the entry's files into your `place`, with a `.shelf.json` beside them that holds `entry`,
  `version`, `copiedAt` and a `hash` of the files. If a copy of the same entry is there, MOLDA replaces the whole
  folder, but refuses, in words, when its files differ from the version it names, unless the call has `replace: true`,
  which loses those changes. To keep them, put them on the shelf first. A copy with no `hash` is compared only when it names the
  shelf's version. Any other folder or file at that path stops the copy. `shelf_put` leaves out a `.shelf.json` at the
  top of the folder it copies. A file there whose name differs from `.shelf.json` only in capitals is the person's, and
  where MOLDA would write its note over it on some computers, the put or the use is refused and nothing is written.

A `ShelfEntry` has an `id` (small letters, digits and `_`, a letter first, 2 to 48 characters, unique on the shelf),
its `toolkit` and `kind`, a `name`, a `version` that starts at 1 and goes up each time the entry is put again, and
`dir`, where its files are. Don't write there.

A toolkit may care about that shape. A copy of a torno part goes in `shelf/<id>`, and a model imports it as a Python
module, so the id has to work as one: `from shelf.m3_insert.part import Params as M3InsertParams, body`.

### `host.library`

A library is your toolkit's own catalogue, such as the stock items that come with it. The person
searches it in the Shelf room, and in the shelf that opens over a project, where a chosen entry has "Use in" for
each of your toolkit's items. Each library is a place of its own there. The
agent searches it with the read-only `library` tool, which a toolkit's sub-agent may be given too.

A library is what your toolkit brings, never what the person made. What the person made and kept belongs to the
[shelf](#shelf-entries). A library is handed no project and reads and writes nothing of one.

```ts
host.library.register({
  id: 'screws',
  name: 'Screws',
  needs: ['catalogue'],
  search: async (query, { limit, signal }) => ({ entries: [{ id: 'iso-4762', name: 'ISO 4762', line: 'Socket head cap screw', group: 'ISO' }], more: 12 }),
  describe: async (entryId, signal) => ({ words: 'A socket head cap screw. Takes size and length.', use: 'Make an ISO 4762 screw at the size asked.' }),
  preview: async (entryId, out, signal) => ({ image: await drawScrew(entryId, out) })
})
```

- `id` is small letters, digits and hyphens, a letter first, once for each toolkit, and a toolkit has at most 8
  libraries. `name` is what its place is called. With nothing typed it lists nothing until the person opens it.
- `needs` lists optional [readiness checks](#optional-checks), as a tool's does. While one fails, the library is listed
  as not ready, with the check's words, and `search` isn't called.
- `search(query, { limit, signal })` answers `{ entries, more? }`, best first. MOLDA trims `query` and cuts it to 200
  characters. An empty one asks for what your library lists first. An entry is `{ id, name, line, group? }`.
  MOLDA keeps the first 50 entries, 300 characters of each `line`, and cuts a `name` to 120 characters and a `group` to
  60. `more` is how many matched beyond those you
  answered. There is no paging: the room and the tool say "N more, narrow the search". You have 5 seconds. A newer search
  from the window aborts the signal of the one before, and an answer that arrives late is dropped. The agent's searches
  don't abort each other. MOLDA leaves out an entry whose `id` has a control character or a line separator in it.
- `describe(entryId, signal)` answers `{ words, use }`. `words` says what the entry is, for a person and for the agent.
  For a family made at a size, it gives the parameters as text with their units. MOLDA doesn't model them. MOLDA keeps
  4 KB. `use` is a sentence for the agent, 1 to 2000 characters on any lines, which MOLDA cuts. You have 10 seconds.
- `preview(entryId, out, signal)` is as a [shelf kind's](#shelf-entries), kept by your toolkit's id and version, the
  library's id and the entry's id. For a family, make it at a size you pick.

"Use" writes nothing. "Use in <item>" puts a sentence into the chat's box for the person to send, through
the same code as [`host.chat.insert`](#the-chats-box). The sentence names the item, the entry, its library and your
toolkit, then your `use`. It is offered once the entry has been described, for each item of your toolkit in the open project. `register` throws for a bad id, a `needs` that isn't an optional check of yours,
a ninth library, and a definition without `search` and `describe`.

### Folders a toolkit knows

When the person opens a folder with no `molda.json`, MOLDA asks every toolkit whether it recognizes it. Call
`host.folders.recognize` once:

```ts
host.folders.recognize(async (dir, { signal }) => {
  const notes = await findNotes(dir, signal)
  if (!notes.length) return null
  return { says: `A folder of ${notes.length} notes`, items: notes, skipped: [], adopt }
})
```

Return `null` for a folder you don't know, or a `FolderOffer`:

| Field | What it is |
|---|---|
| `says` | One line about what the folder is. |
| `items` | `{ id, kind }` for each item. Its folder is the subfolder named by `id`, which has to exist. |
| `skipped` | `{ folder, why }` for each subfolder you saw and aren't taking. |
| `adopt(project, { signal })` | Called after the person says yes, once `molda.json` lists the items. Copy what you want to keep into your [storage](#hoststorage), and return what MOLDA should write. You have 60 seconds. |

All recognizers are asked at once, after the project has opened, and have 10 seconds. One that throws or takes longer
is passed over, with a line in the log. MOLDA doesn't ask about a project it has just made for the person.

An offer needs at least one item. MOLDA drops the whole offer, and tells the person why, if an item's folder isn't
there (a link doesn't count) or isn't spelled exactly as the id, capitals too, if an id isn't an item id or is [reserved](#reserved-ids) or repeated, or if a kind
isn't in your manifest. The person sees the offers in the order of the toolkits' ids, each with a toggle, and picks
"Make them items" or "Open it empty". Opening it empty writes nothing. Taking an offer adds its items and your toolkit
to `molda.json`, and then MOLDA calls `adopt`. If `adopt` fails, the items stay.

`adopt` returns an `Adopted`:

- `entries`: entries for the [brief](#hostbrief), each `{ item, kind, text, by, check? }`, where `kind` is `words`,
  `requirement` or `decision` and `by` is `person` or `agent`. A `check`, `{ check, params }`, goes on a requirement
  and has to name one of your own toolkit's checks for that item's kind, or MOLDA refuses the entry. A ref in a param
  your check names in `refs` may point at something that belongs to one build (your kind's `lasting` doesn't keep it).
  MOLDA hasn't seen the build it came from, so it never runs the check on that ref. The requirement reads as not
  checked, and says which ref to name again, until someone sets its check again. The same check counts. The person's
  entries stay theirs to change, so Claude can't set the check on one of them.
- `marks`: pins, each `{ item, note, anchor, by }`, with an anchor as [marks](#marks-in-a-view) have. A pin of the
  person's is a draft, so it goes to the agent with the next prompt.
- `frames`: where items stand in the project, by item id.
- `lines`: what the person and the first prompt are told about the adoption, one string each.

`adopt` can only write about the items of its own offer. MOLDA leaves out anything it can't write, and adds a line that
says which and why. It shows up to 20 of your lines, and the first prompt gets at most 600 characters of them. MOLDA
marks each entry and mark it writes this way with your toolkit's id, and its card says "brought from" and your
toolkit's name. If two toolkits make an offer for one folder, the person sees both and can take either or both. When
the second one taken names an item id the first already took, MOLDA refuses it in that offer only.

### `host.provide` and `host.use`

A toolkit can offer functions to the toolkits that depend on it. The example offers one:

```ts
export function activate(host: MainHost): void {
  host.provide({ wordCount: (text: string) => text.split(/\s+/).filter(Boolean).length })
}
```

A toolkit that lists `example` in `dependsOn` gets it like this:

```ts
const example = host.use<{ wordCount(text: string): number }>('example')
```

- Call `provide` once, with an object, before `activate` returns. A later or second call throws. If `activate` is
  async, call it before the function's promise settles.
- `use` returns that same object, not a copy, or `null` if the toolkit provided nothing. It throws
  `<id> is not in dependsOn` for a toolkit you didn't list.
- A dependency is loaded before you, so its object is there when your `activate` runs. If it fails to load, you are
  blocked. If it is unloaded, you are stopped too.
- This is for main modules only. UI modules can't call each other.

MOLDA doesn't publish a toolkit's types, so declare what you use. The fixture
[`words`](../host/test/fixtures/toolkits/words/main.mjs) is a small toolkit that uses the example's `wordCount`.

### `host.ui`

This is how the main module talks with the toolkit's [UI module](#the-ui-module).

```ts
host.ui.handle('read', (body, { project }) => readNote(body, project))
```

- `handle(op, fn)` answers what the UI asks with `host.call(op, body)`. Register each op once. `fn` gets the body and
  `{ project }`, which is `null` when no project is open. It has 30 seconds, and if it throws, the UI's call fails with
  the error's message. Check the body, as you would any input.
- `send(event, body)` sends the UI an event, which it hears with `host.on(event, fn)`. The example sends none, so this
  is not from it: `host.ui.send('progress', { done: 3, of: 10 })`.

Bodies and answers are JSON of 4 MB at most. `send` throws for anything else.

### `host.views`

`captureOptions(kind, viewId, shape)` names the options `look` may pass to a view's [`capture`](#pictures-capture), as a
zod shape. Call it once for each view that takes options. The example's `text` view takes one:

```ts
host.views.captureOptions('note', 'text', { lines: z.number().int().min(1).max(40).optional() })
```

MOLDA checks what the agent sent against the shape and refuses what does not fit, an option the shape does not name
included, before the window hears of it. A view that registers none takes no options. The agent doesn't see the shape,
so say in your skill what a view takes.

### `host.readiness`

A readiness check says whether what the toolkit needs is on this computer. Register it once. It returns a list of
`{ id, label, ok, found?, fix?, action?, waitsFor?, setup?, how? }`. The person reads `label` whether the check passed or
not, `found` says what was there, such as a version, `fix` says what to do about a failure, and `action` puts a button
beside the check (see [Readiness actions](#readiness-actions)). `setup` and `waitsFor` are for
[first-run steps](#first-run-steps) and [checks that wait](#checks-that-wait). `how` (since 1.2) is what the person can
do themselves, `{ label, intro, steps: [{ words, commands }] }`: the room folds it under the failed check, with each
step's commands to copy. MOLDA runs none of them.

```ts
host.readiness.register(async () => {
  const checks: ReadinessCheck[] = [{ id: 'node', label: 'Node is here', ok: true, found: process.version }]
  if (process.env.MOLDA_EXAMPLE_MISSING === '1') {
    checks.push({ id: 'thing', label: 'The thing was not found', ok: false, fix: 'Unset MOLDA_EXAMPLE_MISSING, then check again.' })
  }
  return checks
})
```

MOLDA runs the checks when it starts and when a toolkit is added, and again when you press "Check again" in the
Toolkits room. Each run gets 20 seconds. When a run finds a failed check that isn't [optional](#optional-checks), or
ends with no answer, none of the toolkit's tools run. The agent gets an answer made from the first such check:

> Example is not ready: The thing was not found. Unset MOLDA_EXAMPLE_MISSING, then check again.

If that check [waits](#checks-that-wait) for another, the answer gives the label and fix of the check at the end of the
chain. The tools do run before the first answer, and while a check runs again. MOLDA's `project` tool, which tells the
agent about each toolkit, says `checking` then.

So write `label` for a failed check as a statement of what is wrong. A toolkit with no check is always ready. To see
the failure with the example, start MOLDA with `MOLDA_EXAMPLE_MISSING=1`.

In an open project, a button at the head of the chat opens the list of toolkits. It shows how many are switched on and
the worst of their lights. In the list, each toolkit's switch has a light beside it. It's a green dot when the toolkit
is ready and every check passes. It's an amber ring when a check has failed, even an optional one, so it covers a toolkit that isn't set
up yet. A toolkit that didn't load, or whose checks didn't answer, gets a red dot with a `!`. While checks run, the
ring is dashed. The person can press any light that isn't green to see your toolkit in the Toolkits room, with the chat
still open beside it.

#### First-run steps

A toolkit that nobody has set up on this computer yet isn't broken. When a check fails only because a first-run step
hasn't been done, and its action does that step, answer it with `setup: true`. This snippet and the next are not from
the example:

```ts
const index: ReadinessCheck = {
  id: 'index', label: 'The index is not built', ok: false, fix: 'It takes a few minutes.',
  setup: true, action: { id: 'build', label: 'Build the index' }
}
```

- MOLDA looks at what stands in a toolkit's way. That is each required check that failed, or, if it
  [waits](#checks-that-wait), the check at the end of its chain, which may be an optional one. When all of those have
  `setup: true`, the toolkit is "Not set up yet". If one of them doesn't, the Toolkits room shows an ordinary failure.
- In a toolkit that is not set up yet, the room lists those steps first, marked `○` instead of `✗`, with the `fix` in
  view and the button highlighted.
- The agent is told what the person sees. The `project` tool says
  `not set up yet: ask the person to press "Build the index" in MOLDA's Toolkits room`. A refused tool says the
  toolkit is not set up yet, gives the label and the `fix`, says there is nothing to repair and names the button. A
  tool refused for a check in its `needs` says the same when that check, or the end of its chain, is a setup step.
- The person can still switch the toolkit on in a project.
- `setup` needs an `action`. Without one, MOLDA treats the check as an ordinary failure and logs that, once for each
  toolkit. On a check that passed, `setup` means nothing.
- `setup` is all MOLDA goes by: it reads nothing into a check's id. Leave it off when something is there and broken,
  even if your button can repair it. When you have no button to offer, because the program your action runs is missing,
  say, answer an ordinary failure with a `fix`.

#### Checks that wait

Some checks can't be judged until another one passes. `waitsFor` is the id of that other check, in the same answer:

```ts
const version: ReadinessCheck = { id: 'version', label: "The index's version is not known yet", ok: false, waitsFor: 'index' }
```

- It counts only while the check itself has `ok: false`. A check that passed is shown as passed, whatever it names.
- The check waits while its target has `ok: false`. The target may be waiting too, so chains work.
- The room shows a waiting check muted, with no cross, `fix` or button. Under its label it says "Waits for" and the
  target's label. "Needs 2 things" doesn't count it.
- If no check in the answer has that id, or checks wait for each other in a circle, MOLDA ignores `waitsFor` there and
  logs it, once for each toolkit. An [optional id](#optional-checks) your answer leaves out is a valid target, because
  MOLDA adds a failed check for it.
- Waiting changes what the person sees and nothing about what runs. A required check that waits still stops your tools,
  and an optional one still refuses the tools that name it in `needs`. The refusal follows the chain to the check that
  isn't waiting and gives that check's label and `fix`, so the agent hears what to do first.

#### Optional checks

If only some of your tools need something, make its check optional. Name its id in the second argument of `register`,
and give each tool that needs it a [`needs`](#hosttools). This snippet is not from the example, and `found`, `install`
and `search` stand for your own code:

```ts
const check = async (): Promise<ReadinessCheck[]> => {
  const ok = await found()
  return [{ id: 'index', label: ok ? 'The index is here' : 'The index was not built', ok, fix: 'Build it.', action: { id: 'build', label: 'Build the index' } }]
}
host.readiness.register(check, { optional: ['index'] })
host.tools.register({ name: 'search', description: 'Searches the index', input: {}, needs: ['index'], run: search })
```

- A failed optional check stops no tool but those that name it in `needs`. The toolkit stays ready. The Toolkits room
  shows the check as missing, with its `fix` and its action. Return `ok: false` when the thing is missing, and say so in
  the `label`.
- MOLDA refuses a tool while a check it needs fails, and doesn't run it. The agent reads the first one that fails:
  `<tool> can't run: <label>. <fix>`, from that check or, if it [waits](#checks-that-wait), from the end of its chain.
  A [first-run step](#first-run-steps) is worded as one. MOLDA goes by what the checks last found, also while they run
  again. A check that starts failing during a call leaves that call alone. Before the first answer nothing is known to
  fail, so let your engine fail in its own words too.
- An optional id that an answer has no check for counts as missing. The room shows
  `The check gave no answer for "<id>"`.
- `optional` is about single checks, in an answer MOLDA got. If your function throws or takes too long, there is no
  answer, and none of your tools run.

#### Readiness actions

An action is something MOLDA can do about a failed check when the person asks, such as installing what is missing. A
check offers it with `action: { id, label }`, and `onAction` says what the button runs. Register each id once. torno
uses one to make its Python environment. This is a shorter version, and `install` stands for your own code:

```ts
host.readiness.onAction('make', async (say, signal) => {
  say('Fetching what is needed')
  await install({ onLine: say, signal })
})
```

- While it runs, the button reads "Working…" and the lines you `say` appear under it. MOLDA keeps the newest 200, each
  cut at 2000 characters, until the toolkit's next action.
- A toolkit runs one action at a time. A second press is ignored.
- `signal` aborts when the person presses "Cancel", when the toolkit is released and when the app quits. The button
  stays busy until your function returns, so heed the signal. An action has no time limit.
- If your function throws, the last line says so. When it ends, however it ends, MOLDA runs the checks again.

### `host.tools`

Registers a tool the agent can call, in MOLDA's one MCP server.

```ts
host.tools.register({
  name: 'echo',
  description: 'Says your text back. It shows that a tool of the example toolkit gets its input.',
  input: { text: z.string().max(2000) },
  run: ({ text }) => ({ text: `You said: ${text}` })
})
```

- The agent sees `mcp__molda__<id>_<name>`, here `mcp__molda__example_echo`.
- `name` is a small letter, then small letters, digits or `_`. `<id>_<name>` may be 52 characters at most.
- `description` is what the agent reads to choose the tool.
- `input` is a zod 4 shape that can be written as JSON Schema. MOLDA refuses a call with an argument that does not fit
  or one the shape does not name, so `run` only gets input that fits. Use your own copy of zod and bundle it.
- `run` also gets `{ project, signal }`: the project's `id`, `dir` and `name`, and an `AbortSignal` for this call. It
  aborts when the agent cancels the call or drops its connection, when its session ends, when your toolkit is released
  or switched off in the project, and when the project closes. Hand it to what takes long, such as an engine's request.
  MOLDA doesn't stop waiting when it aborts: if your tool ignores it, its answer goes out as usual, though after a
  cancel nobody may read it. It doesn't abort once you have answered, so it can't stop work you leave running. A
  session keeps its tools until it ends, so a call it makes after your toolkit is switched off still runs, with a signal
  that the switch doesn't abort. Long work belongs in a [job](#hostjobs), which has a signal of its own.
- `needs` is a list of ids of your [optional checks](#optional-checks). While one of them fails, MOLDA refuses the call.
  An id that isn't in the `optional` list of `readiness.register` fails the load, with
  `<tool> needs the check "<id>", which is not among the optional checks of <toolkit>`. A required check can't be
  named, because it stops every tool anyway. A tool registered after `activate` has returned is checked at once, and
  `register` throws.
- It answers `{ text, refused?, images? }`. Set `refused` when the tool would not do what was asked, and say why in
  `text`. MOLDA cuts text past 8000 characters. An image is `{ data, mimeType }`, with PNG or JPEG bytes. If `run`
  throws, the agent gets the error's message as a refusal.
- `alwaysLoad: true` puts the tool in the agent's context from the start. Without it the agent may have to search for
  it.

### `host.session`

Adds to the agent's session. Call `contribute` once, with:

- `promptContext(project, prompt)`: lines to add to each prompt, or `''`. MOLDA puts the toolkit's name above them and
  cuts them to 2000 characters. They share 6000 with MOLDA's own lines (the view, the selection and the marks).
  You have 4 seconds.

The example's is one line:

```ts
host.session.contribute({ promptContext: () => 'The example toolkit is loaded.' })
```

If it throws or is too slow, MOLDA skips it and logs it.

### `host.brief`

A project's brief is a list of entries: the person's words, requirements, decisions, questions and references. Each one
is about the whole project, one item, or one link between two items. A toolkit can add checks for requirements and read
the entries that apply to an item. It can't write or change an entry here. Links belong to the project, and the SDK has
no call for them.

A requirement of an item can carry a check that your toolkit registered. The example registers one for notes,
`says-words`, which passes when the note's text holds the words in its params. It reads the copy of `note.md` that its
build put in the build's folder. This snippet is not from the example, and `widthOf` stands for your own code:

```ts
host.brief.registerCheck({
  id: 'fits-within',
  kind: 'card',
  name: 'Fits within',
  description: 'Passes when the card is no wider than `width`, in millimetres.',
  input: { width: z.number().positive() },
  async run(item, { width }, { build, signal }) {
    const found = await widthOf(build.out, signal)
    const passes = found <= width
    return { state: passes ? 'passing' : 'failing', words: `${passes ? 'Passing' : 'Failing'}, ${found} mm wide`, value: found }
  }
})
```

- `id` is small letters, digits and hyphens, a letter first. Register each one once. A second check with the same id,
  or one for a kind that isn't yours, throws.
- `kind` is one of your toolkit's own kinds. MOLDA offers the check for its items only.
- The person reads `name`. The agent reads `description` to choose the check and fill in its params.
- `input` is the zod shape of those params, and `run` gets params that fit it. An entry keeps its params, so if you
  change the shape and old ones no longer fit, that entry reads as not checked.
- `run` returns `{ state, words, value? }`. `state` is `passing`, `failing` or `unchecked`. Use `unchecked` when you
  can't say yet, and say why in `words`, which is one line. `value` is a number your check measures, in millimetres
  when it's a length.
- `run` also gets `{ project, build, signal }`. `build` is the item's newest good build, as for
  [`features`](#features-of-a-ref), and its folder is the only place to read from. For an item with no good build MOLDA
  doesn't call `run`, and the entry reads as not checked.
- You have 20 seconds. `signal` aborts when they are up, and also when your toolkit is released, when it is switched
  off in the project while `run` runs, or when the project closes.
- If `run` throws, takes too long or returns something else, the entry reads as not checked, with the reason. MOLDA
  puts `words` on one line and cuts it at 500 characters.
- A failing requirement never holds the agent's turn.

MOLDA runs checks when:

- the project opens;
- a good build ends for an item that a check reads;
- a link is made or changed, an item is placed or moved, or a toolkit is switched on or off in the project;
- a kind's `reads` places an item [with another](#placed-with-another-item) than before, or with none;
- toolkits are loaded or unloaded;
- an entry gets a check, or its check changes;
- the agent calls `brief_check`.

So if your check reads where an item stands, with `host.items.frame`, it runs again when that changes. Return
`unchecked` when what you worked out earlier no longer holds there, as limite does for a study with gravity whose part
was turned.

If something else that your check reads has changed, call `host.brief.checkAgain(project, itemId)`. The checks of the
item's entries and of its links then run again.

The agent's next prompt lists the failing checks after the word `Failing:`. If your `words` begin with `Failing,` or
`Failing:`, MOLDA leaves that off there, so it isn't said twice.

#### A measured size, kept as a requirement

Since 1.5. The person can measure a size in MOLDA's view and keep it as a requirement. Where the size's ends are all on
one item, a check of that item's kind can take it, if its definition has `fromSize(size, { target, tolerance })`. It
answers the params that hold the size, or `null` where the check has nothing to do with it. The example's notes have a
check, `depth`, that takes a wall measured from a note's front face:

```ts
fromSize: ({ measure, a }, { target, tolerance = 0.1 }) =>
  measure === 'wall' && (a.ref.endsWith('/F2') || a.ref.endsWith('/front')) ? { mm: target, tolerance } : null
```

`size` is a `MeasuredSize`:

| Field | What it is |
|---|---|
| `measure` | `distance`, `angle`, `diameter`, `radius` or `wall`. |
| `a`, `b` | The ends, each `{ ref, axis? }`. `axis` is true where the end is the axis of a round face, not the face. `b` is there for a distance and an angle only. |
| `at` | For a wall only: the point the person pressed, in the item's frame. |
| `value` | Millimetres, or degrees for an angle. An angle between two flat faces is between their outward normals, 0 to 180. One with an axis is 0 to 90. |
| `exact` | `true` when the value came wholly from what kinds said of the faces (`surface`), `false` when MOLDA worked it out from the mesh. |

- `target` is the value the person wants, in the size's own unit, and `tolerance` how far off it may be.
- MOLDA also calls `fromSize` before the person presses, to say whether anything checks the size. It passes the size's
  own value as `target` and no `tolerance`, so fill in your own.
- It is synchronous and changes nothing.
- Checks are asked in the order you registered them, and the first that answers takes the size. A throw, or params that
  don't fit `input`, counts as `null`.
- A size that no check takes is still kept, as a requirement that nothing checks. MOLDA says so before the press.
- A ref of the size that goes into a param named in `refs` is carried to later builds as [any other](#carrying-refs).

`host.brief.list(project, itemId)` returns the entries that apply to the item, which are its own and those of its links,
oldest first. You get a copy. Each is a `BriefEntry`:

| Field | What it is |
|---|---|
| `id` | `E` and a number. MOLDA gives it, and never gives the same one twice in a project. |
| `kind` | `words`, `requirement`, `decision`, `question` or `reference`. |
| `scope` | `{ on: 'project' }`, `{ on: 'item', item }` or `{ on: 'link', link }`. |
| `text` | The entry's words. |
| `by` | `person` or `agent`. |
| `madeAt`, `changedAt` | When it was written, and when it was last changed. An entry that never changed has no `changedAt`. |
| `check` | On a requirement that is checked. On a link it is `{ test, a, b, mm }`, where `test` is `lines-up`, `fits-inside` or `clearance`, `a` is a ref of one of its items, `b` is a ref of the other, and `mm` is the tolerance, the margin or the clearance. On an item it is `{ test: 'toolkit', toolkit, check, params }`. |
| `verdict` | MOLDA's answer to a `check`: `state`, `words`, `checkedAt` and, if there are any, `value` and `builds`, the good build of each item it came from. An `unchecked` verdict keeps the last one that wasn't, as `last`. |
| `question` | On a question: its `options`, whether it takes more than one (`multi`), its `state` (`open`, `answered` or `dropped`) and the `answer`, if it has one. |
| `reference` | On a reference that is a file: `file`, its path under the project's `.molda/brief/files/`, its `name`, its `type` (`image`, `pdf` or `step`) and its size in `bytes`. |

### `host.storage`

`<project>/.molda/<id>/` is the one place in a project where a toolkit writes. `dir` returns that folder, or a folder
under it, and makes it if it is missing. `project` is the one MOLDA handed you, and it has to be open still: `dir`
refuses any other. Each further argument is one folder name. `dir` refuses a first name that is `builds` or `exports`,
which are MOLDA's, for [build folders](#the-folder-of-a-build) and [export sets](#exports), and any first name that
starts with an underscore. No item has such an id, so a folder named after an item is always yours. What a later 1.y
adds under `.molda/`, in your folder too, has a name that starts with an underscore, so don't give one to a folder or
file of yours deeper down either, even though `dir` lets it through. The example writes only into its builds' folders,
so this line is not from it:

```ts
const into = await host.storage.dir(project, item.id) // <project>/.molda/<toolkit id>/<item id>
```

A toolkit is trusted code, and nothing stops it from writing elsewhere, so keeping to this rule is up to the toolkit.

### `host.cache`

What belongs to this computer and not to a project, such as a download or the answer to a lookup, goes in your cache
folder. `host.cache.dir()` returns `<MOLDA's cache folder>/toolkits/<id>/` and makes it if it is missing. On Linux
that is `~/.cache/molda/toolkits/<id>/`, or under `$XDG_CACHE_HOME`, and on a Mac
`~/Library/Caches/MOLDA/toolkits/<id>/`. As with `host.storage.dir`, each argument is one
folder name inside it, and `dir` goes through no link below your folder:

```ts
const downloads = await host.cache.dir('downloads') // <cache>/toolkits/<id>/downloads
```

All projects share the folder. Keep there only what you can lose: the person or the system may delete it at any time,
so ask `dir` for it again before you use it and be ready to find it empty. Removing a toolkit leaves its cache, as it
leaves its environment. While MOLDA's tests run, the folder is inside the run's temporary profile.

pino keeps two things there: what it looked up about parts, in `parts/`, so that a build still works with the network
down, and the router, in `krt/`, which the person installs again if the folder is deleted.

### `host.engine`

An engine is a process of the toolkit's own, for work that does not belong in the app's main process. `start` takes a
`command` (a list, the program first), and optionally `cwd` (the toolkit's folder if left out) and `env` (added to
MOLDA's environment). It returns an `Engine`, and the protocol over its pipes is yours:

- `stdin` and `stdout` are the process's own. MOLDA never reads `stdout`, so what your engine writes there waits until
  you read it.
- `exited` settles when the process has gone, with its exit code or the signal that ended it. Both are `null` for a
  command that couldn't be run. It can settle before you've read the last of `stdout`.
- `stderrTail()` returns the last 200 lines it wrote to stderr, each cut to its last 2000 characters. MOLDA always
  reads stderr, so the engine is never held up by it, but doesn't log it. If the command can't be run at all, the tail
  says so.
- `dispose()` ends the process.

```ts
engine ??= lineEngine(
  host.engine.start({
    command: [process.execPath, join(host.toolkit.dir, 'engine', 'echo.mjs')],
    env: { ELECTRON_RUN_AS_NODE: '1' }
  })
)
const { word } = await engine.request<{ word: string }>('ping')
```

Here `process.execPath` is MOLDA's own Electron, and `ELECTRON_RUN_AS_NODE` makes it run as Node. `lineEngine` is the
example's own code, not part of the SDK.

The example's protocol is a line of JSON each way. The engine reads one object per line on stdin, `{ id, op }`, and
answers each with one line on stdout that has the same `id`, or with `{ id, error }`. This is the whole of
[`engine/echo.mjs`](../toolkits/example/engine/echo.mjs), without its comments:

```js
import { createInterface } from 'node:readline'

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, op } = JSON.parse(line)
  const answer = op === 'ping' ? { id, word: 'pong' } : { id, error: `this engine has no op ${op}` }
  process.stdout.write(`${JSON.stringify(answer)}\n`)
})
```

The other side is [`main/lines.ts`](../toolkits/example/main/lines.ts). It matches each answer to its request by `id`,
fails a request with the answer's `error`, or after 30 seconds with no answer, and when the engine has gone it fails
what's waiting with the last line of stderr. torno's engine sends meshes as binary, so torno reads
[frames](https://github.com/luisg0nc/torno/blob/main/main/frames.ts) instead. pino's engine speaks lines of JSON too, but one request can answer
with many, so pino has a [client](https://github.com/luisg0nc/pino/blob/main/main/client.ts) of its own.

An engine that has exited stays that way. Restarting one is up to you. `start` throws once your toolkit is released or
MOLDA is quitting, so catch that where you restart. The example calls `dispose()` in `deactivate`.

For an engine written in Python, `host.engine.python` returns the `command` and `env` that run a module with
[uv](https://docs.astral.sh/uv/), in an environment MOLDA keeps for that toolkit outside its folder. `project` is the
Python project's folder inside the toolkit, and the folder has to be there. The example has no Python, so this snippet
is not from it:

```ts
const engine = host.engine.start(host.engine.python({ project: 'engine', module: 'my_engine' }))
```

Pass both to `start`, because the command doesn't work without its `env`. On its own, the command first syncs the
environment, which may download and install packages, and then runs your module. If making the environment should be
the person's choice, make it from a [readiness action](#readiness-actions) with `host.engine.sync`, and ask for the
engine's command with `sync: false`:

```ts
host.readiness.onAction('make', (say, signal) => host.engine.sync({ project: 'engine' }, say, signal))
```

`sync` runs `uv sync --frozen` on your project's `uv.lock` and passes each line uv prints to `say`. It installs what
your project depends on, but not the project. It rejects with uv's last lines if uv fails. `signal` stops it, and so do
a release of your toolkit and a quit. Only one runs at a time.

#### What your engine can rely on

MOLDA never installs your Python project into its environment. An installed project leaves its folder's path in the
environment, and that folder can move: an AppImage mounts at a new path every time it starts, and the person's
environment has to keep working without being made again. This applies everywhere MOLDA runs, from source too.

So your engine runs as a module (`python -m`) from your project's `src/` folder, or from the project folder if it has
no `src/`. The `env` that `python` returns puts that folder on `PYTHONPATH`. That has some consequences:

- There are no console scripts. Anything in `[project.scripts]` doesn't exist in the environment.
- `importlib.metadata` knows nothing about your own project. If the engine needs its version, keep it in the code.
- Don't store your toolkit's path in the environment or in anything else you keep between runs. Work it out each time,
  from `__file__` in Python or `host.toolkit.dir` in TypeScript.
- `PYTHONPATH` is for your engine only. When it starts another program, take `PYTHONPATH` out of that program's
  environment, or another Python may import your packages.
- A child that runs your own modules keeps `PYTHONPATH` if it inherits the engine's environment. `python -I` ignores
  `PYTHONPATH`, so such a child has to add your source folder to `sys.path` itself, as pino's
  [runner](https://github.com/luisg0nc/pino/blob/main/engine/src/pino_kernel/run_board.py) does.

Your own tests can still install the project, as a plain `uv sync` does. That also means they won't notice an engine
that only works when installed.

#### Which uv runs

A packaged MOLDA comes with its own copy of uv. It runs the `uv` on `PATH` if that one reports, within 3 seconds, a
version at least as new as its own. Otherwise it runs its own, so the person doesn't have to install anything. Run from
source, MOLDA has no copy and uses the `uv` on `PATH`. Use the command `python` returns, not `uv` by name.

`await host.engine.uv()` returns `{ found, version }` for the uv that MOLDA would run, plus `bundled: true` when that
is MOLDA's own copy. It checks again on every call, so you don't have to run uv yourself. If your readiness check shows
the version, say when it's MOLDA's copy.

#### The environment

`await host.engine.environment()` returns `{ made, current, dir }`. `made` means a `sync` finished successfully in that
folder. An environment made any other way doesn't count, and one that a later `sync` left unfinished doesn't either.
`current` means `uv.lock` hasn't changed since that `sync`. With `sync: false`, uv changes nothing in the environment,
and the `env` you get back also sets `UV_OFFLINE=1`, so uv doesn't go to the network. Pass that `env` on to `start`
along with the command. If the environment isn't made, `python` throws and tells the person to press "Make it now" in
the Toolkits room, so give your action that label. While it isn't made and `host.engine.uv()` finds uv, your check for
it is a [first-run step](#first-run-steps). If it is made but out of date, the engine still starts, and your readiness
check is the place to offer to make it again.

MOLDA ends your engines when it releases the toolkit and when it quits, the way `dispose()` does. It closes their
input, signals them after 2 seconds, and kills them 2 seconds after that. Whatever an engine started goes with it.

#### In a container

Since 1.2 a toolkit may offer its engines in a container image. The person can then use Docker or Podman in place of
installing the programs your engine needs. The manifest names the image:

```json
"container": {
  "image": "ghcr.io/you/kit-engine",
  "digests": { "linux/amd64": "sha256:…", "linux/arm64": "sha256:…" },
  "network": false,
  "shm": "1g",
  "megabytes": 1200
}
```

| Field | Required | What it is |
|---|---|---|
| `image` | yes | The image's address in a registry, with no tag or digest: a host with a dot, or `localhost`, an optional port, then path parts in small letters. 255 characters at most. |
| `digests` | yes | The image's digest for each platform it is built for, `linux/amd64` and `linux/arm64`, each `sha256:` and 64 hex. MOLDA pulls and runs `image@digest` and never a tag. A computer whose platform has no digest has no choice. |
| `network` | no | `true` if the engine has to reach the network. Without it, the engine has none. |
| `shm` | no | The shared memory the engine needs, such as `512m` or `1g`, at most `4g`. |
| `megabytes` | no | About how much the image is to download, a whole number from 1 to 20000. The Toolkits room says it before the person gets the image. MOLDA never asks the registry. |

MOLDA leaves out a key inside `container` that it doesn't know, with a warning.

The person chooses where your engines run, for each toolkit and on each computer, in the Toolkits room: "On this
computer" or "In a container". MOLDA keeps the choice in its `config.json`, never in a project. The choice is only there
when the manifest has a digest for this computer's platform, and "In a container" can only be chosen when Docker or
Podman is found. A change ends your engines, as a release does, and runs your readiness checks again. It starts
nothing. If a build of your toolkit is running or waiting, the room asks first, and a yes cancels it with no record. MOLDA never switches from one
to the other by itself.

`host.engine.where()` says which it is now, `'native'` or `'container'`. Ask it each time, in your readiness check too,
because the person can change it while your toolkit runs. A MOLDA before 1.2 doesn't have it, and that means native.
`host.engine.runtime()` says whether Docker or Podman was found, which one and its version, and whether it answers.

In a container:

- `python` returns `/opt/venv/bin/python -m <module>` with `PYTHONPATH` set as natively, and nothing of uv. `sync: false`
  changes nothing there.
- `start` runs its command in the image, whatever the command is: one container for each engine process. The pipes are
  the same, so your protocol doesn't change. Where the image here was made from another `uv.lock` than that of the
  project your last `python` or `sync` named, nothing runs: the engine ends at once, with the words of the failed check in
  its `stderrTail()`, so a build that answers them says why. Where the runtime refuses the run, `stderrTail()` ends with
  its error: MOLDA leaves out the hint to run `--help` that the runtime adds after it. Where the runtime can't be asked
  about the image before a start, nothing runs either, and `stderrTail()` says that.
- `environment()` is about the image. `made` means it is here for this computer's platform, and `current` means its
  label says it was made from your project's `uv.lock`. Your project is the one your last `python` or `sync` named.
  Before either has, as at a first check in a new profile, an image made from a `uv.lock` in your toolkit's folder, or in
  one up to three folders below it, is current. `problem` says why not, in words for the person, and `image` gives its address, the manifest's `megabytes`
  and, once it is here, its size in `bytes`. Where Docker or Podman could not be asked, `made` and `current` are false
  and `problem` says so.
- Since 1.4 it also answers `asked: false` when nothing is known of the image: no Docker or Podman was found, it did not
  answer in time or refused, or what it answered can't be read. `made: false` doesn't mean the image is missing then, so
  a check of your own says it could not ask, gives `problem`, and offers no action that gets the image. Otherwise the
  field is left out, as it always is on an older MOLDA, so test `environment.asked === false`.
- `sync` pulls the image by its digest, passing the runtime's lines to `say`, and rejects if the image that came was
  made from another `uv.lock`. Nothing else pulls an image, not a start and not a build.
- `dispose()` closes the input and sends SIGTERM as natively, and the runtime passes it on to the engine. In place of
  the SIGKILL, it kills the container by its name. A release and a quit kill your containers by name too, and when
  MOLDA starts it removes any container that an earlier run left behind.

What MOLDA needs of the image:

- The engine's Python environment at `/opt/venv`, made from the engine's `uv.lock` with `--frozen
  --no-install-project`, and the outside programs on `PATH`, or wherever the engine already looks for them.
- None of the engine's own code. MOLDA mounts the toolkit's folder and runs your module from there, as it does natively,
  so a fix to the engine's code needs no new image. A change to what it depends on does.
- The label `me.luisg.molda.lock`, the SHA-256 of the `uv.lock` it was made from. MOLDA compares it with your toolkit's,
  and a difference is a failed check with words. The engine never runs on another environment without the person knowing.
- No entrypoint, and no fixed user. MOLDA runs it as the person (`--user` with Docker, `--userns=keep-id` with rootless
  Podman), so what the engine writes is theirs, and gives it a `HOME` of its own in your toolkit's cache folder.

A release of your toolkit builds the image, writes its digests and `megabytes` into `toolkit.json`, and then packs.

MOLDA mounts each of these at the same path it has outside, so no path your protocol passes changes:

| Path | Mode |
|---|---|
| The toolkit's folder | read-only |
| The open project's folder | read-only |
| `<project>/.molda/<toolkit id>/`: your storage, your builds' `out`, your export sets | read-write |
| Your [cache folder](#hostcache), where the container's `HOME` is | read-write |
| The folder of a preview's `out` | read-write |
| The [shelf's](#shelf-entries) folder | read-only |

In an AppImage your toolkit's folder is in the AppImage's mount, which a daemon that runs as root cannot enter, so MOLDA
mounts a copy of it from its cache at the same path, and nothing you pass the engine changes. The copy is made once for
each version and `toolkit.json`, leaves out links, and a new one replaces the old.

Name anything else at the call. `python` and `start` take `reads` and `writes`, each a list of whole paths that exist,
mounted read-only and read-write. MOLDA refuses a path with a colon or with a link anywhere on the way, the home folder
and a folder that holds it.
Natively the two lists do nothing. For the engine, a path outside the mounts isn't there. An engine started while a
project is open is mounted with that project, and one started from within a build's run with that build's project
(where that project is neither open nor has a long build going on, the start throws). MOLDA ends it when the project
closes. One started with no project open, or for another project, ends when a project opens, so start it again when you
next need it. The exception is a container a long build started from within its own run, which goes on after its
project is closed: it is kept, through a close and another project's open, until that build ends. The engine has no
display and no GPU, and no network unless the manifest says `network`.

MOLDA registers no readiness check for your toolkit. In a container your check stops asking about uv and asks about
the image. The SDK's `containerChecks` gives the two checks a toolkit needs there:

```ts
import { containerChecks } from '@molda/sdk'

host.readiness.register(async () => [...(await containerChecks(host, { imageAction: 'get-image' })), ...(await myChecks())])
host.readiness.onAction('get-image', (say, signal) => host.engine.sync({ project: 'engine' }, say, signal))
```

Natively it answers no check. In a container it answers `container`, which passes while Docker or Podman is here and
answers, and otherwise fails with a `how` that has the commands to install or start one. Given `imageAction`, it
answers `image` too. That one is a [first-run step](#first-run-steps) while the image isn't here, and its button says
"Get the image, about 1,200 MB" where the manifest gives `megabytes`. It fails when the image was made from another
`uv.lock`. Where `environment()` answers `asked: false` (1.4), `image` fails too, but says that MOLDA could not ask,
gives the reason, waits for `container` while that one fails, and has no button. The person presses "Check again". The
SDK is built into your toolkit, so it says this once you pack with SDK 1.4. Checks that ask your engine what it finds
don't change: the engine answers them from inside the image.

A build's line in its record says where its engines ran, `native` or `container:` and 12 hex of the image's digest.
Its row in the window says "in a container" when it ran in another one than the newest good build did.

A container keeps what the engine sees tidy. It is not a sandbox ([Trust](#trust)).

### `host.log`

Writes a line to MOLDA's log, on its stderr, with the toolkit's id before it. The example logs nothing.

```ts
host.log('the engine is starting')
```

## The UI module

The UI module is an ES module that runs in the app's window and exports `activate(host)` and, if it has something to
clean up, `deactivate()`. It draws your views and panels, and may add [layers](#layers-and-hostscenethree) to the 3D
scene and [tools](#scene-tools) for the person to use there. Its types are in `@molda/sdk/ui`.
Import them with `import type`. The two values there are `THEME_TOKENS` and `KIT_CLASSES`, the lists of [what you may
use of MOLDA's look](#the-look).

Bundle it into one file for the browser, as the [example's build](#building) does. MOLDA loads it from your toolkit's
folder over a protocol of its own, `molda-toolkit://`, and reads only the main file anew when it reloads a toolkit.
Under the window's content security policy your module can't reach the network or load a stylesheet file of yours.
Inline styles and `<style>` elements work. MOLDA shares no framework with you, so bundle your own, React included, or
use plain DOM as the example does. Begin your class names with your toolkit's id, and style them with
[MOLDA's tokens](#the-look).

The import and `activate` together have 10 seconds. If the module throws, has no `activate`, takes too long or
registers a view or a panel the manifest does not list, MOLDA takes back what it registered. The Toolkits room says "Its views did
not load", with the reason, and so does each of its views. The main module and its tools keep working.

`host` is a `UiHost`. It has `toolkit` (`id` and `version`), and what follows. Like the main module's
host, it takes no more calls once the toolkit is released.

### three.js

The window has one copy of [three.js](https://threejs.org), of the version the SDK names in `THREE_VERSION`. MOLDA
draws with it, and so does every toolkit. Your UI module imports it by name:

```ts
import * as THREE from 'three'
import { ConvexHull } from 'three/addons/math/ConvexHull.js'
```

Leave both out of your bundle. With esbuild that is `external: ['three', 'three/addons/*']`. The window's import map
leads these names to MOLDA's copy, so your objects and MOLDA's work together. A second copy in your bundle would not.

Only `three` and `three/addons/<path>` exist in the window. Write an addon's whole path, with `.js` at the end. Names
such as `three/examples/jsm/...`, `three/webgpu` and `three/tsl` don't resolve, so the addons that import `three/webgpu`
or `three/tsl` don't load either. A bundled library that imports one of these names fails in the same way. The addons
run under the same content security policy as your module, so one that loads a script or a decoder from the network
doesn't work.

For types, add `@types/three` to your dev dependencies. A test that runs your UI module in Node needs `three` there too,
at `THREE_VERSION`.

### `host.call` and `host.on`

The UI module can't read an item's files. Ask your main module, which can:

```ts
const note = await host.call<{ text: string }>('read', { item: ctx.item.id })
```

`call` rejects if no handler has that name, if the handler throws, after 30 seconds, and for a body or an answer that
is not JSON or is over 4 MB. `host.on(event, fn)` hears what the main module sends with `host.ui.send`, and returns what
stops it.

Since 1.3, a `call` made in the handler of the person's own act, before anything is awaited (the acts that count are
[the chat's box](#the-chats-box)'s), reaches its handler as the person's press. That is the one place where
[`writeSource`](#changing-a-source-for-the-person) is honoured. Any other call reaches it as before.

To load a file you wrote under `<project>/.molda/<id>/`, such as a picture, `host.storage.url(project, 'cache',
'plot.png')` gives its `molda-project://` address. That protocol serves files under the open project's `.molda/`, up to
256 MB each. Like `dir`, it refuses `builds` as the first name. For a build's files, use `host.builds.url`.

### Views

A view is one way of looking at an item, shown as a tab of the item's page. List it in the manifest's `views` and
register it by its kind and id:

```ts
host.views.register('note', 'text', {
  mount(el, ctx) {
    // draw into el
    return () => {
      // stop listening and clean up
    }
  },
  capture(options, size, ctx) {
    // see "Pictures: capture"
  }
})
```

A view or a panel can also take the person somewhere else; see [`host.show`](#hostshow).

`mount` draws into `el`, an element MOLDA owns and sizes, and returns the unmount. `ctx` has the `project`, the `item`
(`id`, `toolkit`, `kind`), the marking `tool`, the [build to draw](#the-build-to-draw) and
[`compare`](#views-in-compare). Your unmount stops whatever you started with any `on` of `host`, such as `host.on`,
`host.selection.on`, [`host.brief.on`](#hostbrief-in-the-ui) or the `on` of a scene tool's state. MOLDA doesn't stop
those when the view goes, so one you leave runs until your toolkit is released. MOLDA does drop the `ctx.tool.on`,
`ctx.onShow` and `ctx.onBuild` listeners itself. A `mount` that throws shows "This view could not be drawn" with the
reason in the view's place.

The size of `el` can change while the view is mounted, so watch it with a `ResizeObserver`. The person can resize the
window, and can also drag the chat wider or narrower. When only the chat moves, the window gets a `resize` event too, at
most once a frame, so code that listens for that event also hears of it.

`ctx.onShow(fn)` calls `fn(data)` when `show` passes a place in this view, which for now means the `at` of a build's
or a job's problem. If the place was shown before your view started listening, you get it as soon as you subscribe, as
long as the person is still on what was shown. `data` is what your toolkit put there, as JSON. Check it before you use
it, because an older version of your toolkit may have written it. Panels never get this call. Neither does a view in
Compare, or one that's mounted only for a picture. A panel can read the selection.

#### The build to draw

For a kind that [builds](#builds), `ctx.build` is `{ number }`: outside Compare, the newest good build whose folder is
there. It is `null` if there is none. `ctx.onBuild(fn)` calls `fn` with the new value whenever it changes, so redraw
then.

A view is never given a path. To load a file from a build's folder, ask for its URL:

```ts
if (ctx.build) {
  const url = host.builds.url(ctx.project, ctx.item.id, ctx.build.number, 'plot.json')
  const plot = await (await fetch(url)).json()
}
```

Each argument after the number is one name on the way to the file. The URL is a `molda-project://` address inside your
own toolkit's build folder. A folder can be pruned while a view is open, so expect the load to fail.

A build's problems come from the host, not from your main module:

```ts
const problems = await host.builds.problems(ctx.project, ctx.item.id, ctx.build.number)
```

`problems` returns the problems of that build's record, which keeps the first 100, in order. The first one is problem 1.
The prompt, the `builds` tool and `show` use the same numbers, so a pin or a list of yours can show them too. A record
outlives its folder, so this works for any recorded build. It rejects for a build with no record. Don't send problems
over `host.ui.handle`. Your own `data` from the record may go that way, and so may anything else your main module knows.

#### How builds stand

`host.builds.on(itemId, fn)` tells you how the builds of an item stand. It works for any item of the open project,
another toolkit's too, and `fn` gets the same [`BuildState`](#asking-about-builds) that `host.builds.state` returns in
your main module. This snippet is not from the example, and `draw` stands for your own code:

```ts
const stop = host.builds.on(ctx.item.id, (state) => draw(state.status, state.progress))
// in the unmount: stop()
```

`fn` is first called with how the item stands now. That call comes after `on` has returned, and not before the window
has heard from MOLDA how the builds stand. After it, `fn` is called each time the state changes, a new line of
[progress](#long-builds) included. An item with no builds is `idle`. `on` returns what stops it. It follows the project
that is open when you call it and no other, and it throws if no project is open or if the id isn't an item id.

A view or a panel that only needs the build to draw uses `ctx.onBuild`. Use `builds.on` for the rest: a build that
failed (`state.failed`, as in the example's [`sum` view](../toolkits/example/ui/index.ts)), one that is running, or
another item's. There is no need to poll your main module for any of this.

#### Panels

A panel stands beside an item's view, whichever tab is open. An item shows all of its panels at once, in a column, each
in a box with its name. List them in the manifest's `panels` and register each one:

```ts
host.panels.register('note', 'lines', {
  mount(el, ctx) {
    // draw into el
    return () => {
      // clean up
    }
  }
})
```

`mount` works as a view's does, with the same `ctx`. A panel has no `capture`, so `look` can't take a picture of it, and
its `ctx.onShow` is never called. If its `mount` throws, its box says `This panel could not be drawn: <reason>`, and the
view and the other panels carry on. The example's panel shows how many lines the note has.

The person can fold a panel by pressing its name, and can drag the column to make it wider or narrower. A folded panel
stays mounted but isn't shown, so its element has no size, and `ctx` says nothing about it. If your panel measures
itself, measure again when its size changes (a `ResizeObserver` will tell you).

While an item's 3D view is on show and your ref maps name parts in it, MOLDA puts its own panel, Parts, at the top of
the column, above yours. It is the tree of those parts, and `L` folds and unfolds it, so no scene tool of yours gets
that key. A toolkit can't replace the panel, move it or draw in it. A panel of yours with the id `parts` is an ordinary
panel, listed below under its own name.

#### Views in Compare

[Compare](#compare) mounts your view twice, once for each build, and your panels with each. `ctx.compare` is `null`
everywhere else. There it is `{ side, other, data }`: `side` is `from` or `to`, `other` is the other side's build
number, and `data` is what your `diff` returned, or `null`. Each mount gets its own copy of `data`. `ctx.build` is the
side's own build, and `onBuild` is never called. A view that ignores `ctx.compare` just draws its build, so draw from
`ctx.build` and not from whatever is newest.

### Selection

The open project has one selection, a list of refs, whoever set it: a click in 3D, a view, you or the agent.
`host.selection.get()` returns `{ refs, from }`, `on(fn)` hears each change, and `set(refs)` takes the place of the whole
list. When a view sets it, `from` is `view:<toolkit id>`. A list holds at most 50 refs, and each has to belong to an
item of the project. `set` returns nothing, and a refused list is logged in the window's console.

The example's view selects with a button:

```ts
select.onclick = () => host.selection.set([`${ctx.item.id}/title`])
```

When the agent shows a ref in your view, it arrives as a selection, so follow `selection.on` to highlight it.

### `host.show`

`show` takes the person to a view of the project. Call it from something they clicked, such as a row of a list:

```ts
row.onclick = () => void host.show({ view: ctx.item.id, problem: 2 }).catch((e) => (note.textContent = e.message))
```

It takes `view`, and either a `ref` or a `problem`, as the agent's `mcp__molda__show` does: `view` is `map`,
`assembly`, `<item>` or `<item>/<view id>`, and `problem` is a number of the item's latest build. A job's problems are
for the agent alone. MOLDA applies the tool's rules and rejects, in the same words, wherever the tool would refuse: an
unknown view or ref, an item that isn't ready, or a problem that isn't there.

Because it's the person's own move, the window shows no "Claude is showing" pill and no way back, and it moves at
once, even while they are typing. A problem with a place of its own reaches that view's [`ctx.onShow`](#views). A ref
is framed in a 3D view, and in any other view it becomes the selection, from `person`.

`show` also takes a `build`, which the agent's tool doesn't. A problem's number only means something for one build,
and a newer build may be recorded while your list is still on screen. So pass the number of the build you listed:

```ts
await host.show({ view: ctx.item.id, problem: 2, build: listed })
```

If that is no longer the item's latest build, MOLDA refuses the show with `<item> has a newer build, #<n>.` The latest
build is the last one recorded, even if it failed. The prompt and the `builds` tool number that build's problems.
MOLDA reads `build` only together with `problem`, and ignores it on a show of a ref.

### Marks in a view

A mark is a numbered pin with a note, which the person or the agent puts on something. A draft of the person's goes
with their next prompt. MOLDA places and draws the pins in the 3D views. In your own view, that is your job.

MOLDA's tools stand in a bar that lies over your view, halfway down its left edge, so keep clear of that spot anything
of yours that has to be pressed.

`ctx.tool.get()` is `'pin'` while the person holds the "Pin" tool, and `ctx.tool.on(fn)` hears it change. While it is
`'pin'`, a click in your view should add a mark:

```ts
host.marks.add({
  item: ctx.item.id,
  anchor: { in: 'view', view: `${ctx.item.id}/text`, data: { line: 3 } },
  note: ''
})
```

`view` is `<item>/<view id>`, one of your views of that item. `data` says where in the view, in any form you like: it is
JSON of 4 KB at most, and only your toolkit reads it. The mark is the person's draft, and they write the note in
MOLDA's list of marks. `add` rejects with the reason when the mark is refused. A project holds at most 500 open marks,
and a note is at most 2000 characters.

`host.marks.list(itemId)` returns all the marks of an item, resolved ones too, and `host.marks.on(fn)` hears each
change with all the project's marks. Draw the ones whose anchor is in your view and whose `status` is not `resolved`.
Check `data` before you trust its shape, since it comes from a file in the project.

### `host.brief` in the UI

A view or a panel can show the entries of the [brief](#hostbrief) that apply to its item, its own and those of its
links. This snippet is not from the example, and `draw` stands for your own code:

```ts
const stop = host.brief.on(ctx.item.id, draw)
draw(host.brief.list(ctx.item.id))
// in the unmount: stop()
```

- `host.brief.list(itemId)` returns them as MOLDA's main process last told the window. Each is a `BriefEntry`, as the
  [main module](#hostbrief) gets it.
- `host.brief.on(itemId, fn)` calls `fn` on each change to that set, with the set as `list` returns it. It returns what
  stops it.
- `host.brief.add({ item, kind, text, check? })` adds an entry in the person's name and returns it, so call it only
  for something they did in your view. `kind` is `words`, `requirement` or `decision`. A requirement may have a
  `check`, `{ check, params }`, which names one of your toolkit's own [checks](#hostbrief) for the item's kind. If
  MOLDA refuses the entry, the call rejects with the reason.

### Items in the UI

`host.items.list()` returns the project's items, each with its `id`, `toolkit` and `kind`.

`await host.items.create({ kind, id?, reference?, input?, pick? })` makes a new item of one of your kinds. MOLDA first asks the
person, in a question of its own that names the kind, the id and each value of the input. Without an `id`, the item
gets the next free `<kind>-<n>`. With `pick`, `{ key, title, extensions }`, MOLDA first asks the person to choose a
file and puts its path into `input[key]` in the main process. `key` is a field of the kind's `createInput`, which your
`input` leaves out, and `extensions` are written without the dot (`[]` allows any file). Your UI never sees the path.
The question shows only the file's name and size, and warns about a file over 64 MB, since a copy of it in the project
would make the project that much bigger. MOLDA takes the path out of any error it sends back. Your kind's `create`
does get the whole path, so don't pass it on to your UI.

`reference` makes the item a [reference](#reference-items) or not, over the kind's `startsAsReference`. It sits beside
the kind and the id, never inside `input`.

`create` resolves to `{ id }`, or to `null` if the person says no or chooses no file, and rejects with the reason if
something goes wrong. MOLDA asks about one new item at a time, and waits 5 minutes for the answer.

### The chat's box

`host.chat.insert(text)` puts `text` into the chat's box at the caret, in place of what is selected there, and moves the
focus to the box. It never sends. The person reads it and sends it, or doesn't. The text is 1 to 2000 characters, and new
lines are fine.

Call it in the handler of the person's own act, a press, a key or a choice made in a field, or in what MOLDA calls from
one, such as a scene tool's `changed` or a layer's `down` and `up`. Do it before anything is awaited. The listeners that
count are `keydown`, `keyup`, `pointerdown`, `pointerup`, `mousedown`, `mouseup`, `click`, `dblclick`, `contextmenu`,
`change` and `submit`. `input` doesn't count, so a field being typed in never loses the keys to the chat, and neither
does anything about moving, scrolling or focus. A callback that MOLDA makes outside those, such as `selection.on` after
a pick, doesn't count either. After a timer or an answer you waited for, the call throws and the box is left as it was.
It also throws with no project open. You can't read anything back from the box.

### Layers and `host.scene.three`

A layer draws something of yours over items in 3D, such as the example's ring over a note whose title is selected.

```ts
const { three } = host.scene
host.scene.layers.register('note', {
  attach(layer, { project, item, controls }) {
    const shape = new three.RingGeometry(23, 26, 64)
    const paint = new three.MeshBasicMaterial({ color: 0xd9822b, side: three.DoubleSide })
    const ring = new three.Mesh(shape, paint)
    layer.group.add(ring)
    // ... show and hide it as the selection changes, then call layer.redraw()
    return () => {
      layer.group.remove(ring)
      shape.dispose()
      paint.dispose()
    }
  }
})
```

`host.scene.three` is the same module as `import * as THREE from 'three'` gives you (see [three.js](#threejs)). Use
whichever you like.

- A layer attaches only to your toolkit's own items of that kind. Another toolkit's kind of the same name is not yours.
  To draw something over another toolkit's item, make an item of your own that is
  [placed with it](#placed-with-another-item), and draw in a layer of your item's kind.
- `attach` is called once for each such item in each scene that draws it: the Assembly, the item's own 3D view, each
  side of Compare and the one a picture is drawn in. What it returns is called when the item leaves that scene. Free
  your geometries, materials and textures there. If `attach` throws, that layer is left off the item.
- So one item can have several of your layers at once, such as the one on screen and a picture's, or the two sides
  of [Compare](#views-in-compare). Keep what belongs to a layer inside `attach`. Whatever you share between them has
  to hold with any number attached: any of them may write it or hear the same change, and the last to attach or
  draw may not be the one the person sees.
- `layer.group` is in the item's frame. Add only your own objects to it.
- `controls` in the second argument holds the item's [scene controls](#scene-controls) in the scene the layer is
  attached in. Draw from these and never from [`host.scene.controls`](#scene-controls-in-the-ui), which is the window's:
  the scene of a picture can have others. `controls.get()` returns this item's controls with all three fields, with
  nothing cut, moved or hidden where the scene sets nothing. `controls.on(fn)` calls `fn` with them each time they
  change while the layer is attached, and returns what stops it. In a picture's scene, `get` always returns what the
  picture was asked with, and `on` never calls. The example's layer draws a square on the plane that cuts a note.
- `alternate` in the second argument is what this scene draws of the item: the name of an
  [alternate](#alternates), or `null` for the main content. Only the item's own 3D view and a picture of an alternate
  give a name. It stays the same for as long as the layer is attached, so there's nothing to listen to. When a scene
  switches between the main content and an alternate, or between two alternates, MOLDA detaches the item's layers and
  attaches them again. A layer on an alternate hears the pointer over its [targets](#handles-in-a-layer) only, since
  nothing in an alternate is picked.
- `build` and `onBuild(fn)` in the second argument are a view's [`ctx.build` and `ctx.onBuild`](#the-build-to-draw),
  for the layer's own item. `build` is `{ number }` for the newest good build whose folder is there, or `null`, and
  `onBuild` calls `fn` when it changes while the layer is attached. To draw from a build's files, load them with
  `host.builds.url` and load them again in `onBuild`. In a scene of [Compare](#views-in-compare), `build` is that
  side's build and `onBuild` is never called. In a picture's scene, `build` is the newest good build when the layer was
  attached, and `onBuild` is never called there either.
- Nothing is drawn unless something changed, so call `layer.redraw()` after you change yours.
- `layer.onPointer(fn)` hears `{ type, ref, point, target, ray }`, where `type` is `down`, `move`, `up` or `cancel`
  and `point` is in the item's frame. It hears the pointer over its item and over its targets. When the pointer moves
  off them or leaves the view, it hears one `move` with `ref` and `point` `null`. An item that was pressed also hears
  the release, with both `null` when that is off the item. Layers are not picked, so `ref` and `point` are never of
  anything a layer draws. [Handles](#handles-in-a-layer) covers the rest.
- A picture is taken as soon as the items have loaded, and doesn't wait for anything a layer loads later.

#### Handles in a layer

A layer can draw a handle that the person drags, such as one that moves a section's plane. torno's section rule has one.
This snippet is not from the example, and `whereItIs`, `moveTo` and `putBack` stand for your own code:

```ts
const knob = new three.Mesh(shape, new three.MeshBasicMaterial({ color, depthTest: false }))
layer.group.add(knob)
layer.targets.add(knob)
let from = null // what the drag started at, while there is one
layer.onPointer((e) => {
  if (e.type === 'down' && e.target === knob) {
    e.capture()
    from = whereItIs()
  } else if (!from) return
  else if (e.type === 'move') moveTo(e.ray)
  else {
    if (e.type === 'cancel') putBack(from)
    from = null
  }
})
```

- `layer.targets.add(object)` makes an object of `layer.group` one the pointer can hit, and
  `layer.targets.remove(object)` undoes that. Only your own objects can be targets, never the item's content. A hit on
  anything inside a target counts as a hit on the target. If one target is inside another, the inner one wins.
- A target is hit only while it's in `layer.group` and it and everything above it up to the group are `visible`. For a
  hit area bigger than what you draw, add a mesh with `material.visible = false`. MOLDA finds hits with each object's
  `raycast`, so don't switch that off on a handle.
- Nothing in front of a target blocks it, whether that's the item's content or another layer's drawing. Draw your handle
  over everything (`depthTest: false`) so people can see what they're about to grab.
- A handle can stick out past its item. While the pointer is on a target, it counts as over that target's item, even
  with another item's content under it. Where targets overlap, the nearest one wins, whether they're on different items
  or in different layers of one item. Only the layer that owns it gets it as `target`. The item's other layers get
  `null`.
- Every event has `target` and `ray`. `target` is the object you registered that the pointer is on now, or `null`, so
  during a drag it can be `null`. Remember in your `down` what you took hold of. A press with any button but the first
  has a `target` of `null`.
- `ray` is `{ origin, direction }` in the item's frame, from the camera through the pointer, with a `direction` of
  length 1. It says where the pointer is when `point` can't, because the pointer is on none of the item.
- A `down` event also has `capture()`. You can only call it for a press on one of your targets: if the event's `target`
  is `null`, it throws. Call it in the listener that was handed the event, before the listener returns. Calling it later
  throws. From then until the button is let go, your layer gets every `move` and the `up`, wherever the pointer is,
  even outside the view. `ref` and `point` are `null` whenever the pointer is off your item. MOLDA holds the camera
  still.
- A handle belongs to your layer and isn't part of the item. A press that starts on a target never selects anything and
  never places a pin, even if you don't capture it. If you don't, dragging from it still moves the camera.
- While you hold the pointer, no other layer hears it. All layers hear the `down` itself, so a listener that tracks
  presses should treat each `down` as a new one.
- Every capture ends with one `up` or one `cancel`. You get `cancel` if the person presses Escape or the pointer is
  lost, for example when the window loses focus, and also just before your layer is detached mid-drag. `cancel` has
  `null` for `ref`, `point` and `target`, and the last `ray` you had. Put back what the drag changed. After an Escape,
  the camera stays still until the button is let go.

You can't use this to drag the item's own content, and a handle takes no keys. Since the keyboard can't reach a handle,
a layer that has one must offer the same change in a field of a panel.

### Scene tools

A scene tool is something the person uses on your items in 3D, such as a probe or a way to move a thing. MOLDA draws it
as a button in the bar on the view. Register one for a kind with `host.scene.tools.register`. The manifest doesn't list
tools. The example has one of each type; this is its first:

```ts
host.scene.tools.register('note', {
  id: 'point',
  name: 'Point',
  icon: 'dist/icons/point.svg',
  key: 't',
  type: 'hold',
  card: {
    mount(el, ctx) {
      // draw into el, as a panel does
      return () => {
        // clean up
      }
    }
  },
  changed(state, { item }) {
    // state is { active }
  }
})
```

There are three types:

- A `hold` is held, as MOLDA's pin is.
- A `switch` is on or off.
- A `choice` is one of 2 to 12 `options`, each `{ id, name }`. It may have none, and then it isn't drawn for an item until
  an [offer](#offers) gives it some.

A tool's state is `{ active, choice? }`. `active` means held for a hold and on for a switch, and is always `false` for
a choice. Only a choice has a `choice`, the id of one of its options. Until one is taken, a choice's `choice` is its
first option offered for that item, and `get()` returns no `choice` for an item the tool has no options for. Each item has its own state for each
tool. MOLDA keeps it in the window while it runs and writes it to no file.

`host.scene.tools.state(itemId, toolId)` reads, sets and follows the state of one of your tools for one of your items:

- `get()` returns it.
- `set(change)` changes the fields you give. It throws, and changes nothing, for an option the choice doesn't have, a
  `choice` on another type, or `active: true` on a choice.
- `on(fn)` calls `fn` each time it changes, and returns what stops it.

`state` throws when no project is open and for an item or a tool that isn't there. A panel, a card or a layer can all
use it. `changed(state, ctx)` in your definition is called for every change, whoever made it: the person with the
button or the key, your own `set`, or MOLDA letting go of a hold. `ctx` has the `project` and the `item`. A `set` that
changes nothing calls nothing.

#### Offers

A tool is drawn for every item of its kind unless you say otherwise. `state(itemId, toolId).offer(offer)` says how the
tool stands for one item, in place of its definition. It is your say, not the person's, so it is no part of the tool's
state.

```ts
host.scene.tools.state('bracket', 'layout').offer({ options: [{ id: 'flat', name: 'Flat' }, { id: 'stacked', name: 'Stacked' }] })
host.scene.tools.state('bracket', 'probe').offer({ off: 'This part has no holes to probe.' })
host.scene.tools.state('bracket', 'probe').offer(null) // the definition again
```

- `shown: false` stops the tool being drawn for this item, and its key does nothing. There is no `shown: true`: a tool
  is shown unless an offer says it isn't.
- `off` draws the tool dimmed. It can't be pressed, its key does nothing, and the words, 1 to 120 characters on one
  line, are its tooltip and its accessible description.
- `options` is for a choice only. It gives this item's options in place of the definition's, 2 to 12 of them. An offer
  of fewer than 2 throws, and so does `options` on a tool that isn't a choice.
- `null` puts the definition back. MOLDA keeps an offer in the window while it runs and writes it to no file, so make
  it again after a reload.

An offer that hides a tool or turns it off lets go of it if it is held, and turns it off if it is a switch that is on.
A choice whose option is no longer offered goes to the first one that is. Each of these is a change, so `changed` and
`on` hear it. `set` throws for a tool that is off or not shown for that item. An offer for an item that has gone does
nothing.

#### Holding

The window holds one tool at a time. If a toolkit's tool is held and the person takes up another one, MOLDA's Select
and Pin included, MOLDA lets go of the first. `set({ active: true })` on a hold takes it up from your code, and lets go of whatever was
held. It works only for the item the person is on: the item whose page is open, or in the Assembly the one selected
item. For any other item it throws, because nothing on screen would show the tool as held.

While one of your tools is held:

- A click on a scene's content selects nothing and places no pin. This also goes for a press that began while the tool
  was held, even if your layer let go before the release.
- A drag still moves the camera, unless a [layer captured](#handles-in-a-layer) the press.
- Layers hear the pointer as they always do. A layer asks `state(...).get().active` to find out whether its tool is
  held.
- Escape lets go. That press does nothing else, so a second Escape does what it would have done, such as ending a
  captured drag or stopping the chat's turn.

MOLDA also lets go when the person moves to another item (in the Assembly, when the selection changes to another one),
when the item's content is no longer drawn, and when the item switches to an [alternate](#alternates-in-the-ui).

#### The bar and the cards

Where the bar shows is up to MOLDA, so don't count on it. Today it's in an item's views that MOLDA draws as a scene,
and in the Assembly for the selected item when exactly one item is selected. It isn't in Compare, in a picture or in a
view that your toolkit draws. Tools show only while the item has content drawn. MOLDA's own tools come first, then
yours in the order you registered them. How a choice is drawn may change.

A `card` shows while its tool is active, for the item the bar is on. Its `mount` takes the same arguments as a
[panel's](#panels) and returns the unmount, and you read the tool's state there with `state` like anywhere else. MOLDA
sets the card's width and place and scrolls it if it's tall. When more than one tool is active, MOLDA decides which
cards show, so don't count on your card being shown beside another. A choice is never active, so it has no card.

#### Switches outside the bar

MOLDA may show a switch, and turn it, for an item the person isn't on. Today that is the item's row in the Assembly's
list of parts. So `changed` and `on` act for the item they are told about, and you can't count on the tool's card being
mounted or the item being in hand. A hold or a choice is only ever changed by the person, for the item they are on. A
row shows switches alone, honors an offer, and shows no card.

#### Icons

`icon` is the path of an SVG file in your toolkit's folder. MOLDA draws it as a one-colour glyph in the bar's text
colour, using the file as a mask, so only its shape and transparency count. Give it a `viewBox` of `0 0 24 24`. The
checks are those of [the logo](#the-logo), with a smaller limit: a regular file inside the folder, under 16 KB, whose
root is `<svg>`. A bad icon never stops anything. MOLDA warns in the window's console and draws the tool with its name.

`molda-pack` takes `dist/` and what the manifest names, and the manifest doesn't name tool icons. Put them in `dist/`,
as the example's [build](../toolkits/example/build.mjs) does, or a packed toolkit will be missing them.

#### Keys

`key` asks for a key, and you may not get it. It is one character, and Shift makes no difference. All digits belong to
MOLDA, and its own keys win. Your tools come next, in the order you registered them. When two toolkits ask for one
key, the item's toolkit gets it. A key that is already taken is dropped for the tool that asked for it later. A tool
whose key is refused has none: MOLDA logs that once, and the tool's tooltip shows no key. A key works only while the
view has the focus, and not while the person is typing in a field. It takes up or puts down a hold, turns a switch, or
picks a choice's next option.

#### Limits

| What | Limit |
|---|---|
| Tools of a toolkit for one kind | 12 |
| A tool's `id` | Written as a [panel's](#panels), and used once for each kind |
| A tool's `name`, and an option's | 1 to 40 characters on one line |
| A choice's `options` | 2 to 12, with ids written like a tool's, each used once |
| An offer's `off` words | 1 to 120 characters on one line |
| A tool's `key` | One character, not a digit |
| A tool's icon | Under 16 KB |

`register` throws for an `id` that the kind already has, a 13th tool, a choice with options that aren't 2 to 12, `options` on
another type, a kind the manifest doesn't list, and any other field that breaks a rule above. A bad icon or key
doesn't make it throw. Tools are taken away with your UI, as views and panels are, and a held one is let go first.

### Scene controls in the UI

`host.scene.controls` is how a panel or a view reads and sets an item's [scene controls](#scene-controls) in this
window. A layer doesn't use it to draw. It reads [its context's controls](#layers-and-hostscenethree), which are those
of its own scene.

- `get(itemId)` returns them.
- `set(itemId, change)` changes the fields you name and keeps the others. It throws, and changes nothing, for controls
  that break the rules.
- `on(itemId, fn)` calls `fn` with the controls each time they change, whoever changed them, and returns what stops it.

All three are about the open project, and `get` and `set` throw when none is open. The controls apply to every scene in
the window that draws the item. MOLDA keeps them while it runs and doesn't save them.

### Alternates in the UI

`host.scene.alternates` chooses which content of an item its own 3D view draws: the main one or one of the build's
[alternates](#alternates). MOLDA has no switch of its own for this, apart from the way back in the list of parts, so a
panel or a [scene tool](#scene-tools) of yours offers it.

- `show(itemId, name)` draws that alternate, and `show(itemId, null)` the main content. You can call it while the view
  isn't on screen. It throws, and changes nothing, when no project is open, for something that isn't an item's id, and
  for a name that the item's [build to draw](#the-build-to-draw) doesn't have.
- `get(itemId)` returns the choice for the item's own view: an alternate's name, or `null` for the main content. It
  returns the same wherever you call it, also while the Assembly or Compare is on screen. It doesn't tell you what a
  particular scene draws.
- `on(itemId, fn)` calls `fn` with the choice each time it changes, and returns what stops it.

`get` and `on` throw in the same cases as `show`, apart from the name.

MOLDA keeps the choice in the window while it runs and writes it to no file. It lasts through later builds that answer
the same name. The first good build without that name puts the item back on its main content. The camera stays where it
is. When the agent or [`host.show`](#hostshow) frames a ref in the item's 3D view, MOLDA goes back to the main content
too, since the refs are there. As an item switches to an alternate, MOLDA lets go of a held [scene tool](#holding) of a
toolkit's. Your tools still show.

The Assembly and Compare always draw the main content, whatever the choice is. So a
[layer](#layers-and-hostscenethree) doesn't ask `get`: it reads `alternate` in its context.

### Pictures: `capture`

`look` gives the agent a picture of a view. MOLDA draws the 3D views itself, with your layers. For one of your views it
calls `capture(options, size, ctx)`, and a view with no `capture` can't be pictured.

```ts
async capture(options, size, ctx) {
  const note = await host.call<{ text: string }>('read', { item: ctx.item.id })
  // draw on an OffscreenCanvas of size.width by size.height, then
  return { data, mimeType: 'image/png', width: size.width, height: size.height }
}
```

- `data` is the PNG's bytes, as a `Uint8Array`, 8 MB at most. It has to be exactly the size asked. The size is 16:10,
  with a long side of 1280 unless the agent asks for 400 to 2000.
- `options` are as your main module's [`captureOptions`](#hostviews) shape read them, defaults filled in.
- If the view is not on screen, MOLDA mounts it off screen first and unmounts it after. It doesn't wait for anything
  `mount` started, so have `capture` get what it needs itself.
- The whole `look` has 15 seconds.

### A staged Assembly

Since 1.4. A toolkit can ask MOLDA to draw the Assembly its own way: only some of the project's items, some of them
moved, some lit, with words over them. The ask is a `Stage`, plain JSON:

| Field | What it is |
|---|---|
| `items` | The ids of the items to draw, none twice. Only these are drawn. |
| `hidden` | Refs of nodes not drawn, each below one of those items. |
| `moves` | By ref, how far to draw it moved, in millimetres in the project's frame. A key that is an item moves it, and what is [placed with it](#placed-with-another-item) moves too. A key that is a ref below an item moves that node. |
| `emphasis` | Items and refs drawn in MOLDA's highlight. |
| `labels` | Words over refs: `{ ref, text }`. MOLDA draws them, as chips over a view and in a picture, at the middle of the ref. A ref your ref map does not name is the item's: its label stands at the middle of the item. |

Every ref is an item of `items` or one below it. A number is finite and no further than 1e9 mm from zero. MOLDA refuses
a stage that breaks a rule, in words, and draws nothing of it.

| What | Limit |
|---|---|
| `items` | 200 |
| `hidden`, `moves` and `emphasis` | 500 refs each |
| `labels` | 50 |
| A label's `text` | 1 to 60 characters, one line, no control character |
| Staged views of one toolkit, not yet disposed | 4 |
| A picture's `size` | whole numbers, 400 to 2000 each; 1280 by 800 with none |

A staged scene draws the newest good build of each item named, with its [layers](#layers-and-hostscenethree), and
nothing of the person's own view of the Assembly. It follows none of the switches, Explode, the selection, the marks and
the [scene controls](#scene-controls), and changes none of them. It has no legends and no marks, and a click in it
selects nothing. A layer in it gets the stage's moves and hidden refs as its context's controls. An item that cannot be
drawn is left out: one that is not placed, has no good build, has left the project, or is of a kind that draws nothing.
A staged view says so in a line over it. Your toolkit is handed no object of the scene, only the stage and the camera,
which are JSON.

**A view.** In your UI module, `host.scene.stage(el, stage, { camera? })` draws the scene in `el`, an element you own
and size, and returns a `StagedView`. It is a second scene with its own canvas. The person can turn, pan and zoom it.

- `view.set(stage)` draws another stage in its place, whole. The camera stays where it is.
- `view.camera.get()` is where it is looked at from, `{ position, target }` in millimetres in the project's frame, Z up,
  with MOLDA's field of view. `camera.set` moves it, and `camera.on(fn)` calls `fn` after the person lets go of a turn,
  a pan or a zoom, and after `camera.set`. With no camera given, the scene is framed on what it draws, as the Assembly
  is at first.
- `view.dispose()` takes it out of `el`. Call it when your view unmounts. A toolkit has 4 staged views at a time, and a
  fifth `stage` throws until one is disposed. MOLDA disposes what is left when it releases your toolkit or the open
  project changes.
- It throws for a stage or a camera that breaks a rule, and with no project open. With no WebGL, MOLDA says so in `el`.

`host.scene.stage` is absent on a MOLDA before 1.4. Test for it, as in [Using something newer](#using-something-newer),
and your toolkit works on both.

**A picture.** From your main module, `host.scene.look(project, { view: 'assembly', stage, camera?, size? })` returns a
`Picture` of the staged Assembly. It is the agent's `look`, so it needs the window to have the project on show, and
rejects in words when there is none. It takes up to 15 seconds. You can call it from an export's `make`, from a job and
from a tool's run.

- With a `stage`, `view` is `assembly`, and `controls` is not given. `ref` and `camera` are not both given.
- `camera` is as above. With none, the picture is framed on what it draws.
- `size` is the picture's width and height, and the picture has exactly that size.
- `stage` is of the Assembly alone. `camera` and `size` are of any 3D view, the Assembly or an item's `scene` view, with
  a stage or without one. For a view that is not a 3D view, `look` rejects them, in words.
- It rejects only where nothing in the stage can be drawn. An item that cannot be drawn is left out, and the `Picture`
  does not list it.

A MOLDA before 1.4 ignores `stage`, `camera` and `size` in `look`, and pictures the view as it always did, so you can't
find out by looking. A toolkit that passes any of them says `^1.4.0` in the `sdk` range of its manifest.

The example's `stage` [view](../toolkits/example/ui/index.ts) draws every item with one note lifted, lit and named, and
shows where the camera is. Its `staged` [export](../toolkits/example/main/exports.ts) takes a picture of the same stage.

### The look

MOLDA has a light and a dark theme. For your views and panels to fit both, it promises you a set of CSS custom
properties. `THEME_TOKENS` in `@molda/sdk/ui` lists their names, and `ThemeToken` is the type of one of them. Unlike the
rest of that module, `THEME_TOKENS` is a value, so import it without `type` if you need the list in your code.

| Token | What it is for |
|---|---|
| `--surface` | A surface of the window. |
| `--raised` | What is raised from a surface, such as a card. |
| `--sunk` | What is sunk into one. |
| `--ink`, `--ink-2`, `--muted` | Text: the main one, a second one and a quieter one. |
| `--line`, `--line-2` | Borders and rules. `--line-2` is the stronger. |
| `--accent` | The accent, a signal yellow. MOLDA uses it only for what needs the person. A fill. |
| `--accent-soft` | A wash of the accent. A fill. |
| `--on-accent` | Text on `--accent`. |
| `--ok`, `--warn`, `--fail` | States. |
| `--font-ui` | The face of the interface. |
| `--font-mono` | The face of refs and code. |
| `--font-name` | The condensed face of names and headings. Promised since 1.4. |
| `--radius` | The corners of a card. |
| `--radius-control` | The corners of a field or another control. It is 10px today, made for fields. MOLDA writes its pill shapes as `999px` and promises no token for them. |

What you can count on, in both themes:

- `--ink`, `--ink-2`, `--muted`, `--ok`, `--warn` and `--fail` are text colours. Each reads at a contrast of at least
  4.5:1 on `--surface` and `--raised`. Nothing is promised for them on `--sunk`.
- `--on-accent` reads on `--accent`.
- `--accent` and `--accent-soft` are fills. Never set text in them, or draw a thin line with them: the yellow doesn't
  read on a light surface. On `--accent-soft`, write in `--ink` or `--ink-2`, the only two MOLDA keeps readable there.

In CSS, use `var(--ink)`, in a `<style>` element or an inline style. It follows the theme with no code of yours. A
canvas, or a three.js material, doesn't understand `var()`, so read the value from the root:

```ts
const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()
```

What you drew with a value you read stays as it was drawn. To hear the theme change, listen to
`matchMedia('(prefers-color-scheme: dark)')`, which follows MOLDA's theme setting. Inside the listener, read the values
again and redraw. Remove the listener when your view unmounts.

#### The kit's classes

For buttons, fields and the like, put the kit's classes on plain elements, and your panels look like the rest of MOLDA.
`KIT_CLASSES` in `@molda/sdk/ui` lists the ones you can count on:

| Class | Put it on | What it is |
|---|---|---|
| `molda-button` | `button` | A button, drawn as a line. For a plain one, write this class alone. |
| `molda-button-ink`, `-quiet` | the same `button`, beside `molda-button` | An ink fill, or no frame until the pointer is over it. |
| `molda-button-line` | the same `button`, beside `molda-button` | Asks by name for the line the plain button already draws. |
| `molda-field` | `input`, `select` or `textarea` | A field. |
| `molda-field-label` | the `label` around a field | The field's name above it. |

The look of a state comes from the element, so there is no class for it:

| State | How you say it |
|---|---|
| Disabled | the `disabled` attribute of a button or a field |
| Keyboard focus | `:focus-visible`, which the browser sets |
| A toggle button that is on | `aria-pressed="true"` |
| A field whose value is wrong | `aria-invalid` |

The kit styles nothing else. Its other classes, the pegboard, the cables and the theme button among them, are
MOLDA's own. Don't define a class that starts with `molda-`; yours start with `<toolkit id>-`. You can add rules of
your own to a kit element through a class of yours.

Those classes and the tokens are all MOLDA promises of its styles. The window's other custom properties, its other class
names and its elements may change in any version, and so may the values of the tokens, so don't copy a value into your
code.

Four rules:

- Your own classes start with `<toolkit id>-`. Define none that starts with `molda-`.
- Your own custom properties start with `--<toolkit id>-`, such as `--example-gap`.
- Never set a listed token, on `:root` or on an element of yours.
- A canvas that draws text waits for `document.fonts.ready` before its first draw. That covers the faces the page is
  already loading. One that nothing on the page has used yet isn't loading, so ask for it first with
  `document.fonts.load(font, text)`. Pass the text you're going to draw: a face comes in a file for each range of
  characters, and only the ones that text needs are loaded.

The example's [view and panel](../toolkits/example/ui/index.ts) are styled this way, and the picture its `capture` draws
reads the same tokens.

## Skills

Each folder under the manifest's `skill` folder that has a `SKILL.md` is one skill. See
[`skill/example-notes/SKILL.md`](../toolkits/example/skill/example-notes/SKILL.md). When a session starts, MOLDA
copies the skills of the loaded toolkits into a Claude Code plugin of its own, each in a folder named
`<id>-<skill folder>`, and gives it to that session only. It installs nothing in your Claude Code. It copies plain
files and folders, and skips links.

## Sub-agents

A sub-agent is one Markdown file, `<agents folder>/<name>.md`. It starts with YAML frontmatter, and the body is its
system prompt. This is [`agents/counter.md`](../toolkits/example/agents/counter.md):

```md
---
name: counter
description: Counts the words of a text and reports the number. Use it for a text too long to count in the conversation.
model: haiku
tools: mcp__molda__example_echo
---

You count the words of the text you are given.

A word is a run of characters with no space or line break in it.
Do not change the text, judge it or sum it up.
Report the number, and nothing else.
```

MOLDA allows these fields and refuses a file that has any other.

| Field | Required | Notes |
|---|---|---|
| `name` | yes | The same as the file's name: 2 to 31 small letters, digits or hyphens, a letter first. |
| `description` | yes | 1 to 300 characters on one line. It is how the session decides when to use the sub-agent. |
| `model` | yes | The model that runs it. |
| `effort` | no | |
| `maxTurns` | no | |
| `tools` | no | |
| `disallowedTools` | no | |
| `skills` | no | |

The body may not be empty. If MOLDA refuses a file, it records why and still loads the toolkit.

The full name is `molda:<toolkit id>:<name>`, here `molda:example:counter`. MOLDA lists each sub-agent by that name,
with its description, in the system prompt.

`tools` may name tools of your toolkit's and of MOLDA's own. Of MOLDA's own, name only those that read, which are
`project`, `describe`, `builds`, `jobs`, `compare`, `marks`, `brief`, `look`, `build_sources`, `exports` and `shelf`,
and `build_wait`, which waits for a build and changes nothing. None of the tools that write the brief, the links or the
items, or that move what the person sees, belongs in a sub-agent. Always give a `tools` line, because a sub-agent
without one gets every tool the session has. MOLDA doesn't check this when it loads your toolkit. A
[test](../host/src/toolkitAgents.test.ts) holds the sub-agents in this repository to it.

Three rules, which MOLDA cannot check for you:

1. A sub-agent never makes a choice that is the person's, or one that crosses items. It does not see the
   conversation.
2. The toolkit must work fully without sub-agents, with its skills and tools alone, for an agent that has none.
3. Name the cheapest model that does the job.

## Timeouts

A name in capitals is the constant in MOLDA's source. A later 1.y may make a limit longer, but never shorter
([Versions](#versions)).

| What | Limit |
|---|---|
| `activate` (the import with it) | 10 s |
| `deactivate` | 5 s |
| A readiness check | 20 s |
| A part's `promptContext` | 4 s |
| A Stop's whole answer, which is MOLDA's hold for builds (`STOP_TIMEOUT_MS`) | 20 s |
| Its wait for a build the turn started (`HOLD_WAIT_MS`) | 15 s of those |
| A long build's turn: after that wait the turn may end, and the build runs on, to the end of its time | 15 s |
| After the last change to a source, before a build starts (`SETTLE_MS`) | 300 ms |
| A kind's `reads` (`READS_TIMEOUT_MS`), asked after that and before the build is due | 4 s |
| A build (`BUILD_TIMEOUT_MS`); a long kind may set its own with `limitMinutes`, from 10 to 720 | 10 min |
| A toolkit's hold of an item's turn (`TURN_HOLD_MS`), from when it starts | 2 min |
| A job whose signal has aborted, before it is given up on (`JOB_GIVE_UP_MS`); a job that runs has no limit | 10 s |
| A kind's `diff` (`DIFF_TIMEOUT_MS`), the only thing that aborts its signal | 30 s |
| `build_wait` | 60 s unless it says, 120 s at most |
| An engine asked to go: after its input closes, and again after the signal | 2 s each |
| `uv --version` (`host.engine.uv`), for each uv it asks | 3 s |
| A container runtime's `--version`, `docker` then `podman` | 3 s each |
| Asking that runtime anything else: `info`, `image inspect`, a kill by name, each | 5 s |
| Removing the containers an earlier run left behind, at start | 10 s |
| A pull of an engine's image (`host.engine.sync` in a container) | none; the person can cancel it |
| A UI module's `activate` (the import with it) | 10 s |
| `host.call`, from a toolkit's UI to its main side | 30 s |
| A kind's `create` (`CREATE_TIMEOUT_MS`) | 30 s |
| A kind's `scene` (`SCENE_TIMEOUT_MS`) | 30 s |
| A kind's `createInput` reading a new item's input (`CREATE_TIMEOUT_MS`) | 30 s |
| The person's yes to an item a toolkit's UI asks for (`YES_TIMEOUT_MS`) | 5 min |
| A kind's `carry` (`CARRY_TIMEOUT_MS`) | 10 s |
| A kind's `wentBack` (`WENT_BACK_TIMEOUT_MS`) | 10 s |
| A shelf kind's `read` (`SHELF_READ_TIMEOUT_MS`) | 10 s |
| A shelf kind's or a library's `preview` (`PREVIEW_TIMEOUT_MS`) | 30 s |
| A library's `search` (`SEARCH_TIMEOUT_MS`) | 5 s |
| A library's `describe` (`DESCRIBE_TIMEOUT_MS`) | 10 s |
| What MOLDA keeps of the `line` that `read` answers (`MAX_SHELF_LINE_KEPT`) | 2000 characters |
| What the `shelf` tool's list says of that line (`MAX_SHELF_LINE_LISTED`) | 120 characters |
| A folder recognizer, all of them asked at once (`RECOGNIZE_TIMEOUT_MS`) | 10 s |
| An offer's `adopt` (`ADOPT_TIMEOUT_MS`) | 60 s |
| A kind's `describe` | 10 s |
| A kind's `forget` (`FORGET_TIMEOUT_MS`), after which its item's folder builds again | 5 s |
| A ref's label in a prompt, after which the ref goes alone | 1 s |
| `show`, or a toolkit's `host.scene.show`, for the window's answer | 10 s |
| `look`, or a toolkit's `host.scene.look`, the whole of it | 15 s |
| A kind's `features` (`FEATURES_TIMEOUT_MS`) | 10 s |
| A kind's `surface` (`SURFACE_TIMEOUT_MS`) | 5 s |
| A kind's `needs` (`NEEDS_TIMEOUT_MS`) | 5 s |
| A kind's `cardLine` (`CARD_LINE_TIMEOUT_MS`) | 2 s |
| A toolkit's requirement check (`CHECK_TIMEOUT_MS`) | 20 s |
| An export's `pieces`, and its `advice` (`EXPORT_ASK_TIMEOUT_MS`) | 10 s |
| The `export` tool's wait, after which what it started runs on (`EXPORT_WAIT_MS`) | 120 s |
| After a change, before checks run (`CHECK_SETTLE_MS`), from the first of the changes | 300 ms |
| The check of an entry the agent just wrote or changed, before its tool answers | 20 s |
| `brief_check` | 60 s |
| A [download](#from-an-address) of a toolkit's archive, until the head of each answer, a redirect's too | 30 s |
| A download with no byte coming | 30 s |
| A download, the whole of it | 10 min |

## Checked by hand

MOLDA's tests use a stand-in for the Claude Code CLI. These things it relies on were checked against the real one by
hand, with the recipe in `docs/hand-checks/`:

- `--plugin-dir` loads the plugin's `agents/` folder, subfolders too: `agents/<toolkit id>/<name>.md` becomes the
  sub-agent `molda:<toolkit id>:<name>`.
- A sub-agent's `tools` may name an MCP tool of MOLDA's, `mcp__molda__<toolkit>_<tool>`, and the sub-agent can call it.
- `permissions.ask: ["mcp__molda__item_new"]` wins over `--allowedTools mcp__molda__*` in the mode "Ask before edits":
  a card with "Allow" and "Deny" shows before the item's folder is made. The card offers only those two.

The session's settings keep that `ask` rule in every mode, because they're set when the session starts and the mode can
change later. When the CLI asks, MOLDA answers by [the mode at that moment](#hostitems): it shows the card,
allows the call or refuses it. It also refuses `item_new` in plan mode inside the tool, in case a call gets through
without an ask. The tests hold this with the stand-in.

## Not checked yet

Check these by hand before stage 8, with the recipes in `docs/hand-checks/`.

- One run of molda:pino:drc on a real board, by hand, with the recipe in docs/hand-checks/
- A study solved on the real engine through the app, by hand, with the recipe in docs/hand-checks/
- Whether a resumed conversation copes with tools that went away. Switching a toolkit off and restarting the chat
  resumes a conversation that may have called its tools.
- A real section cut of a part with a hole, drawn from the real engine. Tests draw cuts only from the stand-in.
- `item_new` in the other modes and in a resumed chat. In "Accept edits" the item should be made with
  no card. In "Plan first" nothing should be made and no card should show. After you approve a plan, the next
  `item_new` should follow the new mode, which relies on the CLI reporting that mode in a `system`/`status` line. After
  "Deny", there should be no folder and `molda.json` should be unchanged.
- What the CLI calls a plugin skill whose `SKILL.md` `name` differs from its folder. In the example the folder in the
  plugin is `example-example-notes` and the `name` is `example-notes`.

## Building

Run these from the repository root:

```sh
pnpm install
pnpm build                        # every toolkit, then the app
pnpm -C toolkits/example build    # one toolkit
pnpm -C toolkits/example test     # the example's own test
```

The example's [`build.mjs`](../toolkits/example/build.mjs) uses esbuild to bundle `main/index.ts`, with zod, into
`dist/main.js` (`format: 'esm'`, `platform: 'node'`), and `ui/index.ts` into `dist/ui.js` (`platform: 'browser'`, with
`three` and `three/addons/*` left out). Git ignores `dist/`, and everything under `toolkits/` but the example.
`pnpm build` runs the `build` script of the workspace's packages under `toolkits/`. If you keep a toolkit of your own
in this repository, name it in `pnpm-workspace.yaml`, in `.gitignore`'s exceptions, and in `pnpm test` and
`pnpm typecheck`. `scripts/ci.test.mjs` holds those four to the example alone, so add it there too.

A toolkit in a folder of its own names the SDK by the release's address, as [above](#writing-a-toolkit). Run
`pnpm install` there, then the toolkit's own scripts.

## Packing a toolkit

`molda-pack`, a program that comes with `@molda/sdk`, writes your toolkit's archive. Installing the SDK installs it
too. Give your `package.json` a script for it, as the example does:

```json
"scripts": {
  "pack": "node build.mjs && molda-pack"
}
```

Run it with `pnpm run pack` in your toolkit's folder. Don't leave out `run`: `pnpm pack` is pnpm's own command, which
makes an npm package and never runs your script.

```sh
pnpm run pack                   # writes <id>-<version>.tgz into the toolkit's folder
pnpm run pack --out release     # or into another folder; a relative path starts at the toolkit's folder
```

It prints each file's name, size and SHA-256. It builds nothing, which is why the script runs your build first. From
`toolkit.json` it reads only `id`, `version`, `main`, `ui`, `skill`, `agents` and `icon`, to know which files to take.
It doesn't check the rest of the manifest. MOLDA does that when the toolkit is added, and your own tests can do it with
[`parseManifest`](../sdk/src/manifest.ts).

### The archive

This part, to the end of [What MOLDA refuses](#what-molda-refuses), belongs to the 1.0 promise: a MOLDA with SDK 1.y
reads every archive that a 1.x `molda-pack` wrote.

The archive is `<id>-<version>.tgz`: a gzipped plain POSIX ustar with one top folder, named by the id. It holds only
regular files and folders, sorted by path, byte by byte. A file's mode is `0644`, or `0755` when the source file is
executable, and a folder's is `0755`. Every entry has uid and gid 0, no user or group name and the mtime `315532800`
(1980-01-01), and the mtime in the gzip header is 0. There are no pax headers and no GNU headers, so each path,
with the top folder, has to fit ustar's name (100 bytes) and prefix (155 bytes), split at a `/`. It also has to be
within [MOLDA's limits](#what-molda-refuses). With these choices, packing again on the same computer gives the same
bytes. Nothing promises the same bytes on another computer, because gzip's output may differ between versions of Node
and zlib.

```
<id>/toolkit.json
<id>/dist/...                 all of dist/ (main and ui are in it)
<id>/engine/...               when there is one: all of it but tests/, .venv/, __pycache__/, *.pyc, .pytest_cache/,
                              .ruff_cache/, .mypy_cache/
<id>/<skill>/...              the folder the manifest's `skill` names
<id>/<agents>/...             the folder `agents` names
<id>/<icon files>             each file `icon` names
<id>/manual/...               when there is one: the toolkit's chapter of MOLDA's manual
<id>/LICENSE, NOTICE, README.md   those that exist
```

Nothing else is packed, so every file your toolkit reads while it runs has to be in one of these places. Your
`main` and `ui` have to be files in `dist/`. Of the folders named for `engine/`, `tests/` stays behind only at the top
of `engine/`. The rest, and `*.pyc` files, stay behind at any depth. Everything else there goes in, including files
that Git ignores.

`molda-pack` writes nothing and says why if:

- anything it would pack is a link, or is reached through one (links in what it leaves out don't matter);
- anything it would pack is neither a file nor a folder;
- `main` or `ui` isn't a file in `dist/`;
- a folder that `skill` or `agents` names, or a file that `icon` names, isn't there;
- ustar can't hold a path, or a name has a backslash in it;
- the archive would pass one of the [limits](#what-molda-refuses).

### What MOLDA refuses

MOLDA refuses a whole archive, and keeps nothing of it, if any of the following is true.

The file as a whole:

- it isn't gzip data (a web page saved as `.tgz`, say);
- the gzip data is damaged, so that its check fails, or ends early.

The tar inside:

- a header has a bad checksum;
- a header's magic says it isn't plain ustar, as in GNU tar's own format and the old tar format;
- it doesn't end with two blocks of zeros;
- after the first block of zeros comes anything but more whole blocks of zeros;
- it has no entries.

An entry:

- is a symbolic link;
- is a hard link;
- is a pax header;
- is a GNU long name or long link;
- is anything else that isn't a regular file or a folder;
- is a folder with data;
- has a size that isn't written in octal, such as one in GNU's base 256.

A name or a path:

- a name isn't UTF-8;
- a name has a backslash in it, or a NUL inside it;
- a path is absolute, such as `/etc/x`;
- a path has a `..` part, such as `../x`, a `.` part or an empty one, as in `a/./b` and `a//b`;
- a file's name ends in `/` (a folder's may, in one);
- a file isn't inside a top folder;
- there are two top folders;
- the same path is there twice, or one path is both a file and a folder.

And the archive passes one of these limits:

| What | Limit |
|---|---|
| The archive itself, compressed | 200 MB |
| The files in it, unpacked | 200 MB, as for a folder |
| Entries, which are files and folders, the top folder among them | 5000 |
| A path, counted after the top folder | 240 bytes |
| How deep it goes, counted after the top folder | 32 folders |
| The zeros that end the tar | 1 MB, which leaves room for GNU tar's usual padding |

### The test archive

`pnpm run pack --test` also writes `<id>-<version>.test.tgz`, which holds `<id>/test/` and nothing else. It is a tool
for MOLDA's own checks: its end-to-end tests run the stand-in engines and fixtures of the toolkits that MOLDA ships.
It isn't part of the 1.0 promise, and it may change.

## Where MOLDA looks for toolkits

MOLDA looks in two folders. Each folder directly inside one of them that has a `toolkit.json` is a toolkit.

1. Those that come with MOLDA: the repository's `toolkits/`. `MOLDA_TOOLKITS=<folder>` names another folder to use in
   its place.
2. Those you add: `toolkits/` in MOLDA's data folder, which on Linux is `$XDG_DATA_HOME/molda/toolkits`, by default
   `~/.local/share/molda/toolkits`. On a Mac it is `~/Library/Application Support/MOLDA/toolkits`.

A link to a folder works too, so you can link the folder you work in. MOLDA skips names that start with a dot. It
reads both folders when it starts, so restart it if you put a toolkit or a link there yourself, or rebuild one. It runs
what is in the folder and builds nothing there, so build your toolkit first.

If two toolkits have the same id, only one runs. MOLDA takes the highest version among those whose `sdk` range includes
its own SDK version, so one it can't load never hides one it can. On a tie, the one that comes with MOLDA wins, and
then the first by folder name. If it can load none of them, it lists the one that comes with it, or else the first by
folder name, with the reason it didn't load. The choice looks only at versions and `sdk` ranges: if the chosen one fails
to start, MOLDA doesn't try another. The Toolkits room says which version is in use. Under it, the room lists each
other one and why it isn't running. One you added has its own "Remove", which asks first, deletes MOLDA's copy of it and
leaves the running one alone.

## Adding a toolkit

You can add a toolkit while MOLDA is running, from a folder, from an archive that [`molda-pack`](#packing-a-toolkit)
wrote, or from the `https` address of such an archive. MOLDA never runs git.

1. With no project open, go to the Toolkits room and press "Add a toolkit".
2. Pick one of the three:
   - "From a folder": choose the folder that has `toolkit.json`. Build it first, because MOLDA runs no build.
   - "From a file": choose the `.tgz`.
   - "From an address": type the archive's `https` address, such as that of a file on a release page.
3. MOLDA asks "Add <name> <version>?". Under the warning about [trust](#trust), the question says where the toolkit
   came from. For an archive it also gives the SHA-256 of the file MOLDA unpacked, which you can compare with the one
   its author published. It shows an address without its query, fragment, user name or password.
4. Press "Add".

Before it asks, MOLDA copies or unpacks the toolkit into a hidden folder inside `toolkits/` in its data folder. What
you say yes to is that copy, so a later change to your folder or file doesn't change what gets added. After your yes the
copy becomes `toolkits/<id>/` and MOLDA loads it right away. If you say no, MOLDA deletes it. A toolkit that doesn't
start is still added, and the room shows "Did not load" with the reason.

A copy of a folder leaves out `.git`, `node_modules`, `.DS_Store` and names that start with `._` at any depth, so whatever your main module and engines import
from `node_modules` has to be bundled into them. It also leaves out links that point inside the folder. An archive is
unpacked as it is.

### From an address

This is the only download MOLDA makes. It takes an `https` address and follows up to 5 redirects, each of them to
`https` too. The answer has to be a 200 with no more than 200 MB, within the [times it is given](#timeouts). MOLDA
saves the file in its cache folder and deletes it once it's unpacked. While it downloads, the room shows how much has
arrived, out of the total when the answer gives one, with a "Cancel" button. Cancelling deletes what arrived, and you
can add something else right away.

### A newer version

If you already added a lower version of the same id, the new one replaces it. The question then also says "This
replaces 1.0.0.", and if that copy is the one running, "Its builds and jobs that run now are stopped." After your yes,
MOLDA stops the old copy if it's running, puts the new one in its place and loads it. If the swap fails, the old copy
stays. A replace keeps the toolkit's environment, its [cache folder](#hostcache) and each project's `.molda/<id>/`
folder. If the old copy was a link you made in `toolkits/`, MOLDA deletes the link and leaves your folder alone.

The question also tells you what happens to other copies of the id, such as the one that came with MOLDA:

- If the new one goes ahead of the copy that's running, without replacing it, the question names that copy and says its
  builds and jobs that run now are stopped.
- If another copy would be chosen over the new one, as when you add a version lower than the built-in one, or the same
  version, the question says the new one will be kept but won't be the one that runs, and names the other one's version.

A toolkit that comes with MOLDA is never replaced. You can add one with the same id, and
[the higher version runs](#where-molda-looks-for-toolkits). To try a copy of the example, give it a higher version or
another `id`.

### What MOLDA won't add

MOLDA says why, and adds nothing, if any of these is true:

- `toolkit.json` is missing or has problems (the room lists all of them);
- you already added that version of the id, or a newer one (to go back to an older version, remove the newer one
  first);
- `toolkits/` already has a folder named by the id, and MOLDA can't read a toolkit of that id in it;
- in a folder, a link points outside it (links under `.git` and `node_modules` are not looked at), or the files to copy
  come to more than 200 MB;
- an archive is one that [MOLDA refuses](#what-molda-refuses), its top folder has no `toolkit.json`, or the top
  folder's name isn't the manifest's `id`.

Changes you make in your own folder don't reach the copy. After you rebuild, raise the `version` and add the toolkit
again, or remove it and add it again.

### Removing one

"Remove" asks first. It then stops the toolkit and deletes MOLDA's copy. It keeps the toolkit's environment, its
[cache folder](#hostcache) and each project's `.molda/<id>/` folder. If there is another toolkit with the same id, such
as the one that came with MOLDA, it starts right away, with no restart. Toolkits that come with MOLDA have no "Remove". If you linked your folder into `toolkits/`
yourself, "Remove" deletes the link and leaves your folder alone.

## Trust

A toolkit is trusted code, like an editor extension. Its main module and engines run with your rights, and MOLDA does
not sandbox them. Add only toolkits you trust. An engine in a container runs as you and sees only what MOLDA mounts, but
that keeps things tidy and is no sandbox either.
