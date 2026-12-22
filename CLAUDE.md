# MOLDA

A desktop workbench where an AI coding agent builds things with toolkits, for Linux first and for Apple silicon Macs as
a preview. The app is one host that opens a project folder and runs the agent; what it can build comes from the toolkits
it loads.

The design in short:

- A project is one folder with one chat running at a time. It holds items, each one toolkit's, in a folder of its own,
  and `molda.json` lists them with the links between them. The brief holds what the person wants of them.
- The host learns no domain. A toolkit teaches one, is written against `@molda/sdk` alone, and is trusted code with no
  sandbox.
- MOLDA runs Claude Code as a CLI behind a chat of its own, and gives it its tools through an MCP server.
- An item is built when its sources are saved. MOLDA keeps the sources of each build and never runs git.

The specs and plans it was built from are no part of this tree.

## Packages

One pnpm workspace with three kinds of package, and the site ("The site"). `docs/toolkits.md` is the guide to writing a
toolkit.

- `host/` (`molda-host`): the Electron app (TypeScript, electron-vite, React). `src/main` is the shell, `src/renderer`
  the window, `src/shared` the types and the pure rules both sides use. Every name that is the app's own comes from
  `src/shared/app.ts`.
- `sdk/` (`@molda/sdk`): the contract between the host and a toolkit: the manifest and what a toolkit is handed. It is
  TypeScript source with no build of its own, so `host/electron.vite.config.ts` bundles it into main.
- `toolkits/example/`: the one toolkit of this tree, which shows the contract. It builds into its own `dist/`, which
  `pnpm build` and `pnpm test:e2e` do before the app.

**The toolkits that come with MOLDA** are torno (parts in Python), pino (circuit boards in Python, built with KiCad),
limite (strength checks of torno parts, meshed with gmsh and solved with CalculiX), tunel (flow studies of torno
parts, meshed with gmsh and solved by OpenFOAM, which the person installs) and guia (a booklet of what a project needs
to buy, order and make and the steps to put it together: TypeScript only, with no engine, and its manifest says
`startsOff`). Each has a repository of its own, `github.com/luisg0nc/<id>`, with its code, its engine where it has one
and that engine's tests; a change to one is made there and reaches MOLDA as a release. `toolkits.lock.json` pins a
version of each, and `pnpm install` fetches what it names into `toolkits/<id>/` (`scripts/fetch-toolkits.mjs`): the
release's archive, with its test archive in `test/`, which has the stand-in engines the specs run. Git ignores everything under `toolkits/` but the example, and no folder fetched is a
package of the workspace. A folder the script did not fetch is never touched, and `MOLDA_NO_FETCH=1` fetches nothing.
`MOLDA_TOOLKITS` names another folder for MOLDA to find the toolkits that come with it in, in place of `toolkits/` or a
package's resources: that is how a build of a toolkit that is not released is tried, as is adding its archive. The lock
may be empty ("An empty lock", under "Tests"), and then MOLDA comes with the example alone.

`@molda/sdk` is not on npm, and the `@molda` name there belongs to someone else: no install of a toolkit may ask a
registry for it. A toolkit's `package.json` names the file on the SDK's release, by its address, as the dependency
itself, with no range and no override, and its `main/sdkPin.test.ts` holds the version in the address to the `sdk` range
of `toolkit.json`. The override of `pnpm-workspace.yaml` for `molda-toolkit-example` alone links the example to
`sdk/`, so no install here asks for the address and no line of the root lock names it (`scripts/sdk-address.test.mjs`).

For a toolkit's own repository: `node scripts/standalone-check.mjs <id> --from <folder>` copies it to a temporary folder
and there installs from its own lock, typechecks, tests and packs it; it refuses a range or an override for `@molda/sdk`
as committed, and a lock that does not name it by the release's own address, with its integrity. `--local-sdk` packs
`sdk/` as it is here and installs the copy from that, unfrozen: for a contributor who works on both, and no CI uses it.
`--keep <dir>` keeps both archives. `node scripts/sdk-address.mjs <folder>` puts the address in place of a range and an
override, `node scripts/toolkit-lock.mjs <folder>` makes such a repository's lock and writes it once the check passes
with it, and `node scripts/lock-entries.mjs [--from <dir>] [<id>@<version>...]` writes entries of `toolkits.lock.json`
from the releases' files, or from a folder's.

## Tests

Run from the repository root.

```sh
pnpm test                               # unit tests: host/src/**/*.test.{ts,tsx}, sdk/src/**/*.test.ts, toolkits/example (vitest) and scripts/
pnpm typecheck                          # host, sdk and the example toolkit
pnpm test:site                          # builds site/ and runs its tests on what came out (in CI's checks job, not in `pnpm test`)
bash .claude/hooks/guard-bash.test.sh   # the Bash guard's cases
```

The unit tests and the engines' tests of torno, pino, limite and tunel are in their repositories, as their READMEs say.
Here the e2e specs run them as fetched, each against its toolkit's stand-in engine from `test/` (`MOLDA_PINO_KERNEL`,
and `MOLDA_LIMITE_ENGINE` and `MOLDA_TUNEL_ENGINE`, heard only when `MOLDA_TEST=1`), so no test here needs uv's
environments, KiCad, CalculiX or OpenFOAM. tunel's engine is tested in its own repository, in `engine/`: `uv sync
--frozen`, then `uv run --no-sync pytest -m "not gmsh and not openfoam"`. Its stand-in is `test/fake-engine.mjs`, and
`node test/real-solve.mjs` there is run by hand, with OpenFOAM installed, after a change to the engine or to how it is
spoken to. guia has no engine, so no stand-in either: `e2e/guia.spec.ts` runs it as fetched, with the example toolkit,
over the small project its test archive brings (`test/fixtures/rc/`).

One file: `pnpm -C host exec vitest run <file>`, for example `src/domain.test.ts` (`-C sdk` for the SDK's). While iterating run the focused
test; run all of the above before a commit, and `pnpm test:e2e` too: it builds the app and runs `host/e2e/*.spec.ts`
against it in a hidden window (`host/e2e/launch.ts` is the one way a spec starts it). `pnpm start`, which is
`scripts/molda`, starts the app itself, with a window.

Under test WebGL is drawn by SwiftShader (`host/src/main/testGraphics.ts`), so no GPU is needed; on a Mac it is not
asked for, and WebGL is what the computer gives. A spec that needs WebGL says
so with `needsWebGL` (`host/e2e/helpers.ts`), never with a `test.skip` of its own: it is skipped on a computer that
gives none, and fails under `CI=true`. The hidden window has no frame-rate limit, without which it gets next to no
frames, so under test it holds its own `requestAnimationFrame` to 60 a second (`renderer/state/pacedFrames.ts`):
unheld, a camera's move drew thousands of frames a second, and what next waited for the GPU waited seconds for them.
A 2D canvas is drawn by the CPU under test on every platform, never through SwiftShader, where the first read of one
could take seconds.

A spec file that runs torno, pino, limite, tunel or guia names them at its top with `needsToolkits`
(`scripts/lock-words.test.mjs` holds it), and reads nothing of theirs while it loads, so that the other specs still run
where they are not in `toolkits/`.

**An exactly empty lock** (`"toolkits": {}`) is the one state in which what needs a toolkit that is not there stands
aside, each saying so in words (`scripts/lock-words.mjs`, whose test holds both sides):

- `needsToolkits` skips the file's specs, under `CI=true` too, and `e2e/asideReporter.ts` says how many.
- The site is built without that toolkit's chapter: its address answers with a page that says why, the Toolkits page
  says no version or item kinds of it, and the tests of those are skipped (`site/test/asideReporter.mjs` says how many).
- CI's Package job reads the lock first (`scripts/package-gate.mjs`) and ends green with "no package: the lock is
  empty". `pnpm package` itself still refuses.

Each of the three puts one line in its CI job's summary. Under any other lock, one that names a toolkit that is not
there or names none of those missing, those specs and the site's build fail with why.

## The rules by area

What holds for one part of the code is in `.claude/rules/<name>.md`. Claude Code loads a rule by itself when it reads
or edits a file that the rule's `paths` name. A search loads none, and a long chat that was summarised may have lost
one: read the rule yourself before you plan a change to its area, and when you answer a question about it.

A name in quotes in these files, such as "The shelf" or "Placed with", is a section or a paragraph of one of them.

What is new about an area goes in its rule, not here. A new rule has `paths` and a row below. `scripts/rules.test.mjs`
holds that each row has its rule, that each path matches a file, and the sizes: 10 KB for a rule, 25 KB for this file.

| Rule | Holds |
|---|---|
| `site` | The site |
| `going-public` | Going public |
| `package` | The package: the AppImage, the Mac's dmg, the packaged specs, the sandbox |
| `toolkits-host` | Toolkits in the host: folders, where engines run, the loader, the switches, checks and calls, timeouts |
| `toolkits-adding` | Toolkits in the host: adding one, replacing it, removing it |
| `notices` | Toolkits in the host: notices |
| `protocols` | The window's two protocols, a toolkit's icon and logo |
| `builds-queue` | Builds: the three things written, a toolkit's version, a build's cause, turns |
| `builds-reads` | Builds: shared files, reads, a reader that waits, placed with |
| `builds-window` | Builds: a build's card and row, the strip, reads on the Map, legends, builds in a toolkit's UI |
| `builds-long` | Builds: long builds, progress, one that goes on after its project is left, the question before one is lost |
| `jobs-and-compare` | Jobs, Compare and engines: jobs, Compare, `host.provide` and `host.use` |
| `engines` | Jobs, Compare and engines: engine processes, uv, an engine in a container |
| `exports` | Exports, and the Export page |
| `shelf-store` | The shelf: entries, copies, the tools, who is asked |
| `shelf-window` | The shelf: the room, the drawer over a project, the leaf, the filter, the keys |
| `previews` | The shelf: previews |
| `libraries` | The libraries |
| `home-paths` | Paths the window shows |
| `go-back` | Go back; A source changed in a panel |
| `known-folders` | Folders a toolkit knows |
| `items` | Items, the scene and marks: folders and ids, making and placing items, references |
| `item-kinds` | Items, the scene and marks: a kind that draws nothing, what an item needs |
| `agent-tools` | Items, the scene and marks: which of Claude's tools ask, and in which mode; a sub-agent's tools |
| `refs-and-selection` | Items, the scene and marks: refs of one build and their carry, the selection, marks, a prompt's lines |
| `scene-content` | Items, the scene and marks: a content's space, alternates, layers, scene controls |
| `staged-assembly` | Items, the scene and marks: a staged Assembly |
| `scene-view` | Items, the scene and marks: the view's bar, Display, the camera, pointing, the keys |
| `scene-tools` | Items, the scene and marks: a toolkit's scene tools and their offers |
| `viewer-tools` | The viewer's tools: Section, Measure, Explode |
| `parts-tree` | The tree of parts: Show only, the chips over a scene |
| `brief-store` | The brief: its files, links, who may change what |
| `brief-window` | The brief: an entry's card, a new entry, the Brief page |
| `brief-checks` | The brief: checks, questions, the prompt's line, the limits |
| `map-board` | The Map: the head, New item, links, menus, a card's line and picture, far out, the zoom |
| `map-layout` | The Map: where things go, the router and its bound, the surface |
| `projects` | The Projects room, a new project and pictures |
| `bar` | The project's panel; The bar's row of items |
| `chat` | The chat column: the model and effort, its width, an item page's columns |
| `chat-pictures` | The chat column: the chat's pictures |

## Global invariants

- The app is written MOLDA in everything a person reads. Identifiers, env, folders and the MCP server are lower case
  `molda`.
- Nothing in `host/` or `sdk/` names a domain that belongs to a toolkit. `host/src/domain.test.ts` holds this and
  lists the words. Fix the code or the text it reports; never weaken the test.
- A toolkit never imports a file of `host/`. The example toolkit imports `@molda/sdk` types only.
- Nothing under `host/` imports a toolkit's source (`host/src/boundaries.test.ts`). A spec uses a toolkit at runtime
  alone: the built app with it, its stand-in engine run as a process, the files of its fixtures.
- Everything here is public, or about to be: no personal paths, machine names, account details or private project
  names in code, tests, fixtures, docs or commit messages.
- Commits carry no AI attribution trailer (`.claude/settings.json` turns attribution off).
- Work merges into `dev` by pull request; `main` is the last release.
- The host writes only its config, its user data, its cache, `<project>/.molda/`, the project's `molda.json`, and
  these, each after the person's yes, or for Claude's tools in a mode in which they allowed edits beforehand:
  - a new item's first files, in `<project>/<item id>/`;
  - an item's source files, written back and removed when the person goes back to a build (`writeItemFiles` of
    `own.ts`, "Go back"; no tool does it);
  - one existing source file of a toolkit's own item, replaced whole when the person changes it in that toolkit's panel
    (`items.writeSource`, `main/sourceEdit.ts`, "A source changed in a panel"; the press is the yes, and no tool does it);
  - a shelf entry's files, copied into `<project>/<item id>/<place>/` ("The shelf"), and the `.shelf.json` of the folder
    an update of an entry was put from;
  - the shelf's own folder (`shelfDir()`, in user data unless the person chose another).

  Without a yes, under `.molda/` only, it also makes and prunes export sets
  (`<toolkit id>/exports/<item id>/`) and writes `exports.json`. A toolkit writes only under
  `<project>/.molda/<toolkit id>/`, through `host.storage` (which refuses `builds`, `exports` and a name that starts with `_` as a first name) or in
  a folder the host hands it, a build's (`ctx.out`) or an export set's (`out`), which the host makes and deletes, and
  what it keeps of this computer only in its cache folder (`host.cache`), where nothing is kept that cannot be lost. A
  toolkit writes nothing in an item's folder. And one more place outside `.molda/`: the project's `exports/` folder, only files of the person's saved exports, written by `exports/publish.ts` alone and held
  to `own.ts`'s rule (a real folder, no link followed). A file there that MOLDA did not write is never overwritten or
  deleted, but for the one file the person chooses "Replace it" or "Remove it" for, and the files of one saved export
  that they choose "Replace all" for, after a question that lists each. MOLDA never runs git.
- MOLDA deletes no project's folder. "Move to Trash…" of a card's menu in the Projects room moves a known project's
  folder to the system Trash (`shell.trashItem`, `main/trash.ts`) after the person's yes, and never for the open project,
  one whose long build goes on after it was closed (the refusal names the item), a link or a folder not on the list; where the Trash refuses it, nothing is removed. Under test it moves nothing.
- `molda.json` is written only through the open project's `ProjectBook` (`host/src/main/projectFile.ts`; the write
  is `writeProjectFile` of `own.ts`), but for "Rename" of a project that is not open, which writes the name alone
  through a book made for that (`closedBook` of `main/rename.ts`). Either writes only over the bytes it read last, and
  never in a project folder that is gone.
  One it cannot read whole (not a plain UTF-8 file, not JSON, an unknown format, an item it would leave out, or a
  number a write would change, such as an integer past `Number.MAX_SAFE_INTEGER`) is never written; the person is told why. Such a file is read again at the next change (`readAgain`, for whoever looks
  at the file before changing it), so a fix by hand needs no reopen.
- The HTTP server binds `127.0.0.1` only. Every request carries the session token in `X-Molda-Session`. The token is
  never in an argument, a file or a log.
- Renderer: `contextIsolation: true`, `nodeIntegration: false`.
- Tests never run the real `claude` (they set `MOLDA_AGENT_CMD` to `node host/test/fake-agent.mjs`) and never open a
  visible window (`show: false` when `MOLDA_TEST=1`; never `page.screenshot()`, never the clipboard).
- Chat only. There is no terminal view of a session.
- Linux first. macOS on Apple silicon is a preview, said as "built and smoke-tested by CI; a chat with Claude was not
  tried on a Mac" and never called supported; an Intel Mac cannot run it. Where the platforms pull apart, Linux's
  behaviour does not change. Apache-2.0.
- The look's tokens are in `host/src/renderer/styles/tokens.css`, both themes, and only `prefers-color-scheme` on
  `:root` changes one (the theme setting acts through `nativeTheme.themeSource` alone). The accent is a fill, never text
  or a thin line. Fonts are bundled, never fetched. The sheets beside the tokens are one for each area, with no colour
  of their own (`styles.test.ts`). No stylesheet is copied from the apps MOLDA comes from (`NOTICE`).
- The SDK follows semver from 1.0: a removal or a change of meaning is 2.0, and the three.js version it hands over and
  zod 4 are part of the major version. Its doc comments and `docs/toolkits.md` ("Versions") are the contract.
- pnpm, never npm. Node 22.23.4 or later.

## Where MOLDA keeps its files

`host/src/main/paths.ts` owns three roots, each by platform. Linux and macOS run; Windows is decided and tested.

| Root | Holds | Linux | macOS | Windows |
|---|---|---|---|---|
| `configDir()` | `config.json` | `$XDG_CONFIG_HOME/molda` (`~/.config/molda`) | `~/Library/Application Support/MOLDA` | `%APPDATA%\MOLDA` |
| `userDataDir()` | `toolkits/`, `envs/`, `agent/`, `shelf/`, Electron's `userData` | `$XDG_DATA_HOME/molda` (`~/.local/share/molda`) | `~/Library/Application Support/MOLDA` | `%LOCALAPPDATA%\MOLDA` |
| `cacheDir()` | what may be deleted with no loss: Chromium's `sessionData`, `crashes/`, `toolkits/<id>/` (`host.cache`), `previews/` (the pictures of shelf and library entries), `downloads/` (an archive while it is added), `containers/<id>/<version>-<12 hex of toolkit.json's SHA-256>/` (a toolkit's folder, copied for its container in an AppImage) | `$XDG_CACHE_HOME/molda` (`~/.cache/molda`) | `~/Library/Caches/MOLDA` | `%LOCALAPPDATA%\MOLDA\Cache` |

The shelf is `shelfDir()`: `<userData>/shelf`, or the folder `config.json`'s `shelf` names by its whole path.

A toolkit's cache folder is `toolkitCacheDir(id)`, made by `host.cache.dir`, which follows no link below it. Under
test the run's profile is the data and the cache folder both, whose `toolkits/` are the added ones, so the cache is
`<profile>/cache` (`testCacheDir`).

In a run, ask Electron for the data folder (`app.getPath('userData')`, which `agentConfigDir` and its neighbours do):
under test it is the run's temporary profile, and `userDataDir()` is still the person's. The window keeps nothing in
browser storage or cookies, which is why `sessionData` is cache; keeping something there means moving it back. A
project's files stay in its own `.molda/`.

## Never run a real agent CLI from tests

No test runs a real Docker or Podman, nor any container: `MOLDA_CONTAINER_CMD` names the stand-in,
`host/test/fake-container.mjs`, which keeps a book of its images and containers and refuses a run MOLDA must not make.

Tests set `MOLDA_AGENT_CMD` to the stand-in, `node host/test/fake-agent.mjs`. No test runs `claude`: it spends the
person's subscription and depends on their login and settings. A check against the real CLI is done by hand. A spec of
what a start with a bare `PATH` finds also sets `MOLDA_TEST_LOGIN_PATH=1`, heard only when `MOLDA_TEST=1`: the login
shell is then asked as at a person's start (`SHELL` is `silentShell()` of `e2e/launch.ts`, which gives nothing).
`.claude/settings.json` runs `.claude/hooks/guard-bash.sh` (it needs `jq`) before every Bash command. It refuses the
real `claude` (`claude --version` aside), and `killall`, `pkill` of a bare program name or of a whole user, and
`kill -1`.
