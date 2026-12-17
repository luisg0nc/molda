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

## Going public

- `scripts/community/` holds the security and community files of MOLDA and of the toolkits' repositories.
  `apply.mjs` writes them from its templates, and `workflows.test.mjs` holds what each repository's workflows and files
  must be: read-only by default, no `pull_request_target`, `workflow_run` or secret but `GITHUB_TOKEN`, every action
  pinned by its commit, `ci.yml` runnable by hand, an engine's image pushed only by `image.yml`, which starts by hand
  alone, no job's token writing but `image.yml`'s (packages) and `pages.yml`'s (pages), `permissions` written only in the
  plain block form that the test reads, and a toolkit's `site/` published to GitHub Pages as it is, by `templates/pages/`
  (written only where `site/index.html` is), at the address `repos.json` names as its `pages`.
  For a toolkit it is run on that repository's folder: `node scripts/community/workflows.test.mjs <folder>`.
  A toolkit with no engine (no `engine/pyproject.toml`; torno, pino, limite and tunel keep their rules by name) has no
  `image.yml`, no `macos.yml` and no step for an engine, and its `CONTRIBUTING.md` asks for no engine's tests.
  Change a template and apply it again, a Dependabot bump of a workflow too. A toolkit's own templates are in
  `templates/<id>/`: its `macos.yml`, which installs the programs the manual has a Mac's person install and runs its real
  script (tunel has none: it is not run on a Mac). No `macos.yml`, MOLDA's or a toolkit's, is a required check. `settings.sh` sets a repository's GitHub
  settings, approval for every outside contributor's workflow runs among them, and is the maintainer's to run.
- `scripts/audit/` has the audit, `public-candidate.sh` (a one-commit repository of a ref without the plans, which
  writes no file and refuses a ref whose toolkits lock is not the empty one, then the audit of it) and `plans-repo.sh`.
  Neither pushes anything.
  `no-plans.test.mjs` holds that nothing in the tree needs a plan, and holds the root to `workflows.test.mjs`.
- The versions of the root's and `host/`'s `package.json`, the site's `VERSION` and the release notes
  (`docs/release-<version>.md`) go up together (`scripts/ci.test.mjs`).

## The site

`site/` is molda.luisg.me: Astro 7 (on Vite 8, as the rest of the workspace is) with static output. Its Markdown is made by `@astrojs/markdown-remark`'s
`unified` (`astro.config.mjs`), not Astro's default Sätteri, since the link rewrite is a rehype plugin.
`pnpm site` builds it into `site/dist/`.

- It reads the repository around it at build: the app's `tokens.css` as it is, the toolkits' logos and manifests, each
  `toolkits/<id>/manual/index.md` as `/<id>/`, `docs/toolkits.md` as `/write-a-toolkit/` and `docs/manual/install.md`
  in `/install/`. A relative link of those files becomes a link to the file on GitHub (`src/rewriteLinks.mjs`).
- What is built fetches nothing from another origin and sets no cookies. `test/links.test.mjs` holds that, the links and
  their anchors, each page's title and description, and that no page or file names a local path. Cloudflare, which
  hosts the site, adds its Web Analytics script as it serves a page: it is wanted, and every page's footer says so.
- The header's link to the repository has its star count, read once at build from GitHub's public API with no token
  (`src/stars.mjs`, 3 s at most) and written as text: with no answer, or zero, there is no number. `MOLDA_SITE_STARS`
  (a number, or `none`) is taken in its place and GitHub is not asked: CI's step that runs `pnpm test:site` and the
  builds of `test/stars.test.mjs` set it, and no `site` script ever does, since a deploy's build has to ask. Run
  `MOLDA_SITE_STARS=none pnpm test:site` by hand.
- With `prefers-reduced-motion`, and with no script, a page is whole and still: the model is never fetched, the scroll
  drives nothing and the word stands in the mascot's place. What moves is started through `whenMotion` alone.
- "How it works" is a section of the home page, `/#how-it-works` (`components/Story.astro`), before the last screen.
  `/how-it-works/` only leads there (a meta refresh and a link). The header links to neither: the pages' own buttons lead
  to the section. The page's one scroll is shared by `model/scroll.mjs`: the model's last move ends before the section's
  top, where its view draws nothing, and the story (`story.mjs`) leaves its first frame only below it. The story's script
  and its drawings (files of their own, `pages/story/`) are fetched when the section is near (`story-start.mjs`); the room it takes played is made at once.
  `test/story.test.mjs` holds all of this, and that the last screen is reached with nothing held.
- The home page asks for each font it draws with from its head (`pages/index.astro`): `load` then waits for them, and a
  reload part way down ends where it was left. A font first asked for as the page is laid out may come after the browser
  has put the scroll back, and the reader then moves by as much as the page above shrinks. `test/story.test.mjs` holds
  that the head's list is what the page asks for when it is handed over with those preloads taken out, since a preload
  fetches its file whether or not anything is drawn with it: a face the page begins or ceases to draw with fails the test
  until the list says so.
- `test/links.test.mjs` lists every address the site ever had, and each still answers.
- The home page's model is a real MOLDA build of `site/demo/sim-panel/`, kept in `public/model/` and made by hand
  (`site/demo/README.md`). `test/model.test.mjs` holds its size and that it was made from the demo as it is: change a
  file of the demo and make it again. The page quotes the checks from `demo/made.json`.
- The header is one, `Base.astro`'s, and its box is set in `styles/base.css` alone: a centred frame (`--frame`, 1520 px
  between the gutters; 16 px gutters up to 920 px). A page's sheet may lay it over what is under it, and never sizes,
  pads or centres it. `test/header.test.mjs` holds it in the same place on every page.
- The ground is one, `--ground` with the pegboard's dots, set in `styles/base.css` alone: no page's sheet gives its own
  or fills a side of the window. `test/ground.test.mjs` holds it on every page in both themes.
- Over 920 px the home page's words and model's canvas stand in that frame too, and the type grows with the window up to
  it. `test/layout.test.mjs` measures it. Both run in headless Chromium (`test/browser.mjs`, with scrollbars drawn;
  skipped where `pnpm -C site exec playwright install --only-shell chromium` was never run, except under `CI=true`).
  `test/labels.test.mjs` holds where the words reach, as measured there: change the words'
  size or a view's `span` or `shift` and measure them again.
- The mascot (`src/mascot.mjs`, `MASCOT` of `src/site.mjs`) is Anthropic's, as `NOTICE` says. Each toolkit's line has
  one scene, torno's and pino's as their sites drew them, and all five are drawn in one frame, so that the creature is
  the same size in every line. `test/motion.test.mjs` holds that each scene has its own things and that the sentence
  reads whole. A line shows a scene at little more than the height of its letters: draw large shapes, and look at it at
  that size in both themes.
- The quickstart's three pages have one layout and the chapters and the guide another. Text people read goes through
  the humanizer, with no long dash.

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

## The package

`pnpm package` fetches the lock's toolkits and the pinned uv, builds, and has electron-builder
(`host/electron-builder.config.mjs`) make `MOLDA-<version>-x86_64.AppImage` and `.tar.gz` in `host/dist-package/`
(ignored). `pnpm -C host test:package` then reads what came out (`host/package.test.ts`, which starts no window) and runs
the packaged specs (`host/e2e-packaged/`); neither is in `pnpm test` or `pnpm test:e2e`. CI's `Package` job does both on
a pull request into `main` or a run asked for by hand, the specs under `xvfb-run`, and releases nothing.

The packaged specs hold what only the unpacked app can say: `three` through the import map, the two protocols, the
bundled fonts, where its files go, pino's engine synced and then started after the folder has moved, the usual folders
added to a bare `PATH` where the login shell gives nothing, and a computer with no `claude` and no network for uv. `host/e2e-packaged/launch.ts` is the one way one starts the app: a copy of
`dist-package/linux-unpacked` in a temporary folder with `resources/` read-only, in a hidden window, with the rest as
`e2e/launch.ts` has it. The sync of pino's engine needs the network.

On a Mac with Apple silicon, `pnpm package` makes `MOLDA-<version>-arm64.dmg` and `.zip` in their place: `package`
names no platform, so electron-builder makes the one of the computer. The app is signed ad hoc, with no hardened
runtime and no notarization; `bin/uv` is left out of signing (`signIgnore`), so that it holds the pin's bytes and its
makers' signature. In a pull request's run electron-builder signs nothing unless `CSC_FOR_PULL_REQUEST` is true.
`pnpm -C host test:package` there runs `host/package.mac.test.ts` and `host/e2e/packaged.mac.spec.ts` (which
`test:e2e` leaves out). `host/build/icon.icns` is drawn from `src/assets/molda.svg` by `node scripts/make-icns.mjs`
(it needs `rsvg-convert`), to be run again when that changes. `.github/workflows/macos.yml`, from its template in
`scripts/community/`, does all of it on a pull request into `main`, weekly and by hand, keeps the dmg, the zip and
`SHA256SUMS-macos` as the artefact `molda-macos`, and runs the whole e2e suite in a job of its own; no job of it is a
required check, and nothing is released. The engines' pytest is not there: their tests are in the toolkits' own
repositories. Before the packaged specs the job installs KiCad and CalculiX in the manual's own words, and one spec
starts the app as Finder does (a bare `PATH`, a login shell that gives nothing, `MOLDA_TEST_LOGIN_PATH=1` so that it is
asked under test) and holds pino's and limite's checks to pass. Where the two are not installed it is skipped with why,
and fails under `CI=true` (`scripts/outside-programs.mjs`), unless a run asked for by hand turned them off
(`outside_programs`). With KiCad there, the second-path spec starts the second copy with the first one's path gone and
holds pino's checks of KiCad to say the same. Of what is kept, one value may name the first copy: `working_dir` in
KiCad's own `kicad_common.json` under pino's cache (`heldWords`, luisg0nc/pino#31).

With an empty `toolkits.lock.json` the install goes on and says so, and `pnpm package` refuses at its first step
(`fetch-toolkits.mjs --for-package`), as electron-builder's config does: the package would carry no toolkit. CI's
`Package` job does not get that far with an exactly empty lock ("An empty lock" under "Tests"). On the same
two events CI's `SDK tarball` job, which needs no toolkit, keeps `pnpm -C sdk pack`'s file with its `SHA256SUMS` as the
artefact `molda-sdk`, for the SDK's release.
On a computer that must not have its home written to, set `XDG_CACHE_HOME`, `ELECTRON_BUILDER_CACHE` and
`electron_config_cache` to folders under the temporary folder.

- In its resources: `toolkits/<id>` for each id of `toolkits.lock.json` and no other, without `test/` and
  `.lock-entry.json`; `bin/uv`; `icon.png`; `LICENSE` and `NOTICE`. A toolkit of the lock that was not fetched stops
  the package.
- The window's class is `WM_CLASS` (`shared/app.ts`). `desktopName` in `host/package.json`, the builder's config and
  `host/build/molda.desktop` say it too, and the package's test holds them equal. `molda.desktop` is appended to the
  `.tar.gz` after it is made: as one of the unpacked app's files it would replace the AppImage's own desktop entry.
- The AppImage's runtime is the static one (`toolsets.appimage`, which electron-builder calls a beta): it needs no
  libfuse2, and mounts with the computer's `fusermount3` or `fusermount`. The mount and `AppRun` are as with the old one,
  and the package's test holds that the runtime has no dynamic loader.
- `executableArgs` is empty, so that the AppImage's desktop entry does not say `--no-sandbox`. electron-builder's
  `AppRun` still adds it where `unshare -Ur true` fails.
- On Linux the window's sandbox is never off without being said (`main/sandbox.ts`): where `app.commandLine` has
  `no-sandbox`, whoever added it, and not under test, every start sends a notice with two ways to turn it on, each with
  commands the person runs (an AppArmor profile for the AppImage's path first, then a system-wide sysctl). MOLDA runs
  neither. The manual and the release notes say the same words. With `"requireSandbox": true` in `config.json`, written
  by hand (no setting writes it), MOLDA shows those words in a dialog instead and quits. Off Linux `sandbox.ts` does
  nothing, `requireSandbox` included, and the AppImage's variables are taken out of what MOLDA starts
  (`sessions/agentEnv.ts`) on Linux alone.

## Toolkits in the host

`host/src/main/toolkits/` finds, loads and adds them; `room.ts` is what main does for the Toolkits room.

**Folders.** Toolkits are found one level into two folders, each toolkit a folder with a `toolkit.json`: those that come
with MOLDA (`builtInToolkitsDir()`: `<repo>/toolkits`, a packaged app's resources, or `MOLDA_TOOLKITS`) and the added
ones (`installedToolkitsDir()`, `<userData>/toolkits/<id>/`; under test, in the run's profile). A folder whose name
starts with a dot is skipped. A toolkit's environment is `<userData>/envs/<id>`, and what it keeps of a project is
`<project>/.molda/<id>/`. An environment is made when `molda-synced.json` is in its folder, which `host.engine.sync`
removes before uv starts and writes when it ends well: the project synced and the SHA-256 of its `uv.lock`. What else
the folder holds says nothing.

**Where engines run** (`engineChoice.ts`, SDK 1.2). `engineIn` in `config.json` (`{ <id>: 'container' }`, this
computer's, absent for native) is the person's choice in the Toolkits room, offered only where the manifest has an
image for this platform, and refused in words with no Docker or Podman. A change while a build of the toolkit runs is
refused with the items that build, the room asks, and the yes stops them (`Builds.stopToolkit`, any kind, running or
waiting, with no record); then the config is saved, the toolkit's engines end, its readiness runs again and nothing
starts. MOLDA never switches by itself. `ToolkitState.engine` tells the room. A readiness check's `how` is folded under it with commands to copy, which MOLDA never runs.

**Loader** (`loader.ts`).
- An id is one toolkit's, chosen by `chooseOne` (`locate.ts`): of the folders whose `sdk` range this host satisfies, the
  highest version (semver), a tie going to the built-in one, then the first by folder name. Where none can be loaded,
  the built-in one, else the first by folder name, listed with its problem. A bad manifest has no id: its folder is
  listed by itself. The others of an id are never states: they are in its `others`, each with why, and the room says
  which is in use, and lists each other under it with why. An added one among them has a Remove, after a yes
  (`removeOther` in `room.ts`, which deletes only a folder listed there, and `forgetOther`); a built-in one has none.
  A version that fails to start does not give way to another. `loadOne` chooses again, stopping the one
  that runs if the new one wins, and `unload` starts the best of the others in its place; both tell `onStarted`.
- Each starts after what it depends on. A missing or failed dependency, or a circle, makes it `blocked`; a bad
  manifest, an SDK range this host does not satisfy, or an `activate` that throws, is missing or is too slow makes it
  `failed`. One that fails does not stop the rest, and what it registered is taken away (`release`).
- One call at a time. `loadOne` and `unload` work while the app runs; unloading blocks what depends on it. Node reads
  only the main file again on a reload, so a toolkit's main must be one bundled file.
- At a normal quit each loaded toolkit's `deactivate` is called (`deactivateAll`, all at once, nothing released), after
  the sessions have ended and before the host's engines are (`leaveOnce` in `main/quit.ts`, 12 s at most for the whole
  quit). A failed exit and a crash call none.
- The loader runs no readiness check: after `loadOne`, `readiness.run(id)` is called for each toolkit that started, one
  that was blocked too, and `room.ts` does the same for those an `unload` starts. A change of readiness is told by `ReadinessBook.onChange`, not by the loader's.
- `toolkitStates()` (`states.ts`) is the one source of the full list, for the window and the `project` tool.

**Switched on, per project** (`switches.ts`). The list is `toolkits` in `molda.json`. A session is given what was on
when it started (its tools, skills, sub-agents and prompt lines), and keeps that while it runs: what
answers a session asks `SessionSwitches.of`, not the file. A call to a tool of a toolkit switched off is refused in
words only in a session that was not given the toolkit: a session keeps the tools it started with until it ends (what
such a call then asks of the host that goes by the file, such as `host.jobs.run`, is refused).

The switches are in one list (`ui/ProjectToolkits.tsx`), opened from two places: the button at the head of the chat
(`ui/ToolkitsButton.tsx`: the count switched on and the worst light of those, both in its accessible name), and the
project's panel ("The project's panel"), where the list says each light's words beside it too (`said`). Escape and a
press outside put either away (`ui/dismiss.ts`); specs open the chat's with `toolkitList` (`e2e/helpers.ts`). While a chat holds something else than the
file, the list says so under the switch, as main works it out against `SessionSwitches.of` (`ProjectToolkit.chat`),
and offers "New chat". Beside each switch is one light (`stateLight` in `states.ts`), whose words are its accessible
name and tooltip (`<name>, <state>`), which is how specs find a state. A press on one that is not green, and the link
at the list's foot, show the Toolkits room in the page's place (`navStore.toolkit`, `''` at no toolkit): the project
stays open with its chat.

**Checks and calls.** `readiness.register(check, { optional })`: a failed optional check leaves the toolkit ready and
stops only the tools that name it in `needs`. `needs` takes ids of `optional` only (`activated` fails the load
otherwise). An optional id an answer lacks counts as failed. The book leaves `waitsFor` only on a check that waits (it
failed, so did its target, and there is no circle) and `setup` only on a failed one with an action. What those come to
is `shared/readiness.ts`, which the room, the refusal and the `project` tool all ask: a refusal tells of the end of a
check's chain, and a toolkit is "not set up yet" when every such end of its required failures is a setup step. The host
learns that from `setup` alone, never from a check's id. Neither field changes what runs. Each call of a toolkit's tool has a signal: `calls.ts`
aborts it at a release, a switch off during the call and a project's close; `mcp/server.ts` at a cancel
(`notifications/cancelled` comes in a request of its own, matched by the session's grant and the call's id), a dropped
connection and a revoked token. Nothing waits on it. `jobs.run` rejects for a job it does not start, and resolves to
`{ done }` for one it does.

**Adding** (`install.ts`, `addFrom`). From a folder, an archive's file or an archive's https address. It is staged
first, in `<userData>/toolkits/.adding-*`: a folder's plain files and folders are copied, without `.git`,
`node_modules` and Finder's files (`isFinderFile`; a link that stays inside is left out), and an archive is unpacked there (`unpack`), a download going
to `<cache>/downloads/<random>.tgz` first and deleted once unpacked. The person is then asked, in the window's own
dialog, about what was staged: where it came from (an address without its query, fragment, name or password), an
archive's SHA-256, which is of the bytes unpacked, the version it replaces, and what a yes would do to what runs, which
is `Loader.foresee`'s answer, by `chooseOne` (`room.ts`): `stops`, the copy running now that would be stopped (the one
replaced, or one the new one goes ahead of), and `behind`, the copy chosen over one that would be kept and not run. The
window says nothing is stopped without `stops`. A download is told to the window as `toolkits:download` (at most each
250 ms, then that it is over, which is after its unpacking and before the question) and can be cancelled by its number
until then: the add answers null, with no problem said, and the window is free for the next at once. On the yes it is renamed to
`toolkits/<id>/`, so a toolkit is whole or not there; the rule is read from disk again first, and a change since the
question refuses. Refused, with nothing added: a manifest with problems; for a folder, a link that leads out and more
than 200 MB (`MAX_TOOLKIT_BYTES`); for an archive, what `unpack` refuses and a top folder that is not the manifest's
id; an added copy of the id of the same version or a higher one; a folder `toolkits/<id>` that is no copy of the id. A
built-in toolkit of the id is no refusal (`chooseOne`). A lower added copy is replaced (the one at `toolkits/<id>`,
else the highest): it is renamed to `.gone-*`, the new one renamed in, the old one deleted, and a failed second rename
undoes the first (where that fails too, the first error is thrown, with the second as its cause). All of that is one
turn of the loader (`Loader.replace`), so no other copy of the id starts in between. No refusal says the picked path or
the address. A start of MOLDA removes `.adding-*` and the downloads left by a run that was cut short (`sweep`), and
renames a `.gone-*` back to `toolkits/<id>` where nothing is there. One it cannot put back stays, with a notice; a
`.gone-*` is never deleted at a start. The toolkits are looked for once that is done (`desk.swept`). Removing, which the room asks
the person's yes for, deletes `<userData>/toolkits/<folder>` and keeps its environment, its cache and every project's files; a built-in one is not
removed.
`toolkits:addFrom` (a source the window names) is heard only under test: specs use `window.__moldaTest.addToolkit`.
Outside a test the window names no path: `toolkits:add` takes an address, else main's dialog gives the folder or file.

**Timeouts.** The table of the host's limits is in `docs/toolkits.md`, under "Timeouts"; a limit that changes is changed
there.

**Notices.** `main/notices.ts` is the one way main tells the person something: it logs the words and the window shows
them in a banner, once for each id, until dismissed. All of a run's are held, and sent when the window listens. One may
say `how` the person can act, folded under its label, with commands to copy. These
send one: the window's sandbox off ("The package"), a `.molda` (or a folder under it) that is a link or a file, MOLDA started again on another folder while a
project is open, a `molda.json` that will not be written over or was changed outside MOLDA, a `marks.json` that
cannot be read or written, a `brief.json` that cannot be read whole (one with entries that are kept and not shown too) or was changed outside MOLDA, what failed
after a new project's folder was made, a folder's offer (one refused, and what an adoption brought over and left
out), a `.gone-*` copy of a toolkit that a start could not put back, and the end of a long build that went on after
its project was left ("Builds"). Toolkits have no way to send one.

## The window's two protocols

`host/src/main/protocols.ts` owns them. `molda-toolkit://<toolkit id>/<path>` is a file of a loaded toolkit's folder,
which its UI module is imported from. `molda-project://<project id>/<path>` is a file under the open project's
`.molda/`. Both answer GET only, and 404 with no reason for all else: a `..`, a link that leads out of the root, what
is not a regular file, an unknown id, a project that is not open, a file over 256 MB. The window's policy
(`renderer/index.html`) loads scripts only from itself and `molda-toolkit://`.

Of a toolkit that is not loaded (failed, blocked, or the one the person is asked about adding, which `room.ts` holds
while the question is open), `molda-toolkit://` serves only the files `toolkits/icon.ts` took as its icon, each looked
at again as it is served. A bad icon is a warning (`parseManifest`'s `warnings`, `ToolkitState.manifestWarnings`), never a
problem. The window draws a logo only through `renderer/ui/ToolkitLogo.tsx`: an `<img>`, never inlined, with the
toolkit's name beside it or as its accessible name, and never tinted or dimmed. It is identity, not state, and the
yellow-only rule does not cover it.

## Builds

`host/src/main/builds/` watches the items whose kind builds, runs one build at a time for each, and holds a turn for
them (`hold.ts`). The watcher (`watch.ts`) is chokidar's, but on macOS `lookWatch.ts`'s: there Node has one stream of
the system's for all its folder watches, which any watch that starts or stops replaces, dropping what it had not told.
So macOS gets one recursive watch of the project, whose events only ask for a look: at the folder an event is in, or
at all for an event that names nothing or the root, for a new rule of what is watched, and once a minute after the last
such look, since Node passes on no word of a dropped event. A look over 1 s is logged, once. A second `fs.watch` of a
folder in main would bring the loss back, made good by a later event in that folder or the next look at all.
`docs/toolkits.md` says what a toolkit sees of it. A cancelled build takes no number and leaves no
record. The host writes three things for builds, all held to `own.ts`'s rule, which follows no link:

- **`<project>/.molda/builds/<item id>.jsonl`** (`records.ts`): one record to a line, oldest first, the newest 500
  (`MOST_RECORDS`) and the newest `ok` one beside them when it is older. A file is read once and held; after that this
  run is what writes it, whole, one write at a time for an item. A record is known in memory before its file is
  written, and a quit waits for the writes. A file that cannot be read (a link, or no plain file), or one behind a
  linked folder, is not written over.
- **`<project>/.molda/history/files/<first 2 of the hash>/<sha256>`** (`history.ts`): each source of a build, once,
  written only when absent, before the kind's `build` is called. `sources.ts` says which files are sources and which
  are left out (over 256 MiB, past the first 2000, a link out, unreadable). One over 2 MiB is hashed and not stored.
  Nothing is taken out of the history. A file
  that cannot be stored is listed in the record's `skipped` and does not stop the build.
- **`<project>/.molda/<toolkit id>/builds/<item id>/<number>/`** (`outs.ts`): a build's folder, made empty before the
  kind's `build` and deleted when the build leaves no record. The folders of the records past the newest 5
  (`NEWEST_FOLDERS_KEPT`) are deleted after each record, but the newest `ok` one's, and never while refs of the item are
  being carried from them (`main/carry.ts`, after each good record). A record's `kept` is asked of the
  disk when it is read; the line in the file names the toolkit whose folder it was (`folder`). One goes by being
  renamed to `.gone-*` at once and emptied after. The sources are hashed again when `build` returns: a difference is a
  cancel. A scene file outside the build's folder fails the build, as does `data` over 64 KB. A `diff` may write into the
  folder of its `to` build, and two may run on one pair at once (the window's and the agent's).

**Shared files** (`KindDef.shared`, `BuildContext.shared`, `BuildRecord.shared` and `changedShared`). Files of the
project's folder that every item of a kind is built from. `readSources` takes a `SharedRead` (`root`, the globs and the
folders of all the project's items, which `Builds` has from `Items.all`) and reads them after the item's own, by their
paths from the project's folder in a map apart, so a path never means two things and no old line changes meaning. They
never match inside an item's folder, under `exports/` or under a name that `ignoredName` passes over, `.molda` too; a
shared file is a regular file: a symbolic link a glob matches is no shared file, wherever it leads, and is listed in
`skipped`. An entry of `skipped` for a shared file says `shared: true` (one with none is a source's), since one string
may be a path of both: whoever looks a path up there goes by it. They are hashed with each build, kept in the history under
the same limits and counted in the same 2000 files. The watcher (`watch.ts`) tells a change to one as a change to every
item whose kind matches it, each with its own settle timer, and watches the rest of the project's folder only while a
kind shares anything. `queue.ts` sees a shared file that differs when a build returns as a source that moved, and
`builds.current` and the look when a project opens (`needsBuild`) compare both maps; a record with no `shared` is read
as an empty map, so a kind that begins to share files is built once. A shared file that a `Write` or `Edit` of the
agent's own named is the agent's cause, by its whole path as a source is. `changedShared` is left out when none differs,
and `changedMore` counts what is past the first 50 of both lists. **Go back writes no shared file**: its plan
(`GoBackPlan.shared`) lists the ones that differ from the build's and says they stay, and `WentBack.shared` makes the
build after it say no `backTo` while they are not as that build had them. A 1.y may offer to restore them.

**A build's card** (`BuildAnswer.card`, `BuildRecord.card`, `builds/card.ts`). A picture a build answers for its item's
card on the Map: the whole path of a `.png` or `.svg` file (lower case) inside the build's folder, checked as a scene's
path is, after the build returns and before the record is kept (`cardProblem`; an `ok` answer only). Outside the folder
(a linked folder on the way too), not a plain file, a link, over `MAX_PREVIEW_IMAGE_BYTES` (1 MiB) or bytes that are not
the type the extension says (`pictureType`) fail the build, in words. The record keeps the path inside the folder, with
`/` (`isCardPath`: relative, no `..`, no empty part, `.png` or `.svg`). A card is no part of what a build reads: a
record's line with a bad one is read without it. "The Map" says where it is drawn.

**The toolkit's version** (`version` on a record's line, beside `folder`; no field of `BuildRecord`) is the loaded
manifest's as the build began. Only a source builds an item again, never a newer toolkit. Where the newest good
record's line says another version than the loaded one, `BuildState.builtWith` names it, and the item's card on the Map
and the head of its page say so, each with a Rebuild (`ui/BuildLine.tsx`). A line with no version says nothing. A
toolkit has to raise its version for this to show.

**A build's cause** (`BuildRecord.cause`, `changed`; `cause.ts`). The host writes both and takes neither from a tool,
the window or a build's answer; a toolkit's `note` is its only say, cut to one line of 200. A queue holds the cause of
the newest change since its last build began; a fault the host records is `reads`, and a build that read what a Go back
or a change in a panel wrote is `person` whatever the watcher heard after (`BuildRecords.wentBack`, `personWrote`). A
source is the agent's only when a `Write` or `Edit` of its own
named it (`ClaudeWrites.named`, narrower than `by`: no command and no other server's tool) and no other turn runs.
Who calls `builds.request` is `toolkits/asker.ts`'s (`AsyncLocalStorage`): `asking` marks a tool's run (`mainHost.ts`)
and a UI handler (`uiCalls.ts`), with the toolkit whose UI called and whether the window made the call in the person's
press (`pressed`, `pressedIn`), and the mark ends with the call, so what a call leaves behind is `toolkit`. What
starts when a held-back folder is let go (`Turns.holdBack`, and the request after `personWrites`) runs `unmarked`, so a
build a press's write freed carries no press. A new way
into a toolkit on somebody's behalf has to be marked there. The turn is kept as the prompt's id alone.

**A build's row** (`ui/BuildRow.tsx`) is the one way a build is drawn in a list: in the Map's build list, where two are
ticked and compared, and in the table of the strip at an item page's foot, where it is drawn as cells (`cells`) and each
row has its own Compare, with the good kept build before it. **The strip** (`ui/BuildStrip.tsx`, its rules in
`ui/buildHistory.ts`) is on the page of each item whose kind builds, never the Assembly or Compare. Its line, one press
that opens and folds it, says the build that runs, else the newest, in a sentence (number and outcome, verdict, when,
why, what changed, and how many of the last five failed), with a bar for each of the last 20 at its right, the newest at
the right, whose height and colour say how it came out. Open, the line stays over a table of every record the host
keeps, the newest at the top, grouped by day, with a build that runs first (with Cancel where its kind's builds are
long). On a narrow page (a container query of 700 px) each build folds back to a row with no headings. One row at a time
is a Tab stop; its keys are the rows of scope `builds` in `shared/keys.ts`, Escape folds from anywhere in the strip.
Whether it is open is `openStrips` in `config.json` (`<toolkit>/<kind>`, the newest 200). It reads the list while folded
too, for its line. What a row is given is `builds:list`'s `BuildSummary`, which `main/builds/summaries.ts` makes: the
record's fields by name (never `data`, the host reading nothing of a toolkit's: what a row says of what was made is the verdict and the note),
the prompt's number and first words from the chat logs, and for a `reads` cause the items whose build differs from the
one the record before read. A row names the toolkit's version that made its build, where the line says one. The words of the cause are `shared/buildCause.ts`'s. An `open` cause reads "when the
project opened", though it also covers an item that is new to the host while the project is open.

**Turns** (`queue.ts`, `Turns`). A kind's `atOnce` caps its items' turns, counted by toolkit and kind over all projects.
A build and a `host.builds.hold` each take one; a cancelled build keeps its until `build` returns, and a long build that
goes on in a project that was left keeps its until it ends. A build that waits behind one of those says so
(`BuildState.waitsAway`, `waitsAwayWords`: "waits for solve, still building in lamp"). What waits starts in the order it
joined the line, and a change sends a waiting build to its back. A kind's `forget` is called once its
item's build has ended, and nothing starts in that folder until it returns or is given up on.

**Reads** (`reads.ts`, `KindDef.reads`). `ReadsGraph` holds what each item's kind last said it reads; the queue asks
again after a change of the item's sources, and every reader is asked at each change of the items. A due build of a
reader meets a gate, in this order. A fault of its own (`reads` threw or was slow, an item not in the project or of a
kind that does not build, a circle) is a failed record the host makes: a number, no folder, one problem with the code
`reads`, and none of the kind's `atOnce` turns. A cause outside it leaves it blocked: no record, and not `underWay`, so
no hold waits for it; it stays in the line and starts when the cause goes. While an item it reads is under way, it
waits and takes no turn. A good build of an item builds its readers again and cancels theirs that run. A folder that was
handed to a running build is not pruned until that build returns (`holdOut` in `outs.ts`). While a reader's build is on
its way or runs, nor are the folders its newest record, its newest good one and its last run were handed (`holdPast`
in `queue.ts`): limite's refs carry from there.

**A reader that waits** (`Reads.onChange: 'wait'`, SDK 1.1; `ReadsGraph.waits`). A good build of what it reads builds
it not and cancels nothing of it (`readAgain` passes it over): its running build ends on what it was handed. It is built
for its own sources, a request (the person's Rebuild too) and its first build; `lookReader` at an open builds it only
when its own sources need it, but for a record that is a fault of the host's. `BuildState.behind` (the window's and the
SDK's, from `Builds.behind`) names what it reads whose newest good build is newer than its newest good build read, then
what it reads now that that build did not read and that has a good build, and the Map's card and the item's head say
"Out of date: … built since." with a Rebuild (`ui/BuildLine.tsx`, beside `builtWith`). `holdPast` holds nothing of it
between its builds, so the folders it read may be pruned by its next one: such a kind keeps what it needs of them in its
own build's folder (the SDK's doc and the guide say so). A move is no build: a kind that cares compares frames itself.
Another `onChange` is a fault of its own.

**Placed with** (`Reads.placedWith`, which `Items` is handed as `placedWith`, from the reads graph; `Builds` says when
it would answer another, and main then calls `Items.changed` and the checks). Such an item has no place of its own.
Every reader of a place asks `standingFrame` (`main/frame.ts`), which follows to the end of the chain (`standsOn`),
never `molda.json`; `Items.place` refuses a follower, and it is never listed as not placed. The window is told
`ItemState.placedWith`. Every placed item has a switch in the Assembly's list of parts
(`state/assemblySwitches.ts`, for the run), with "only" and "Show all"; a follower's and a reference's begin off and every other's on (`drawnInAssembly` and `assemblyOf` of
`shared/place.ts`, which pictures use too, a `bare` one with no switches). A show of a ref there turns its item's switch
on (`state/nav.ts`). A picture's answer names the followers in it and the other items the person switched off, which
`look` says and its stale line goes by. Where its content `covers`, the other's content alone is not drawn or picked (`SceneItems.cover`, `Drawn.covered`;
`hiddenWhole` of `shared/controls.ts`), and its layers and marks stay; hidden whole or switched off, the other's is
drawn again. Else the follower's materials have a depth offset, and the highlight goes one step past it.

**On the Map** (`ui/map/Wires.tsx`), what an item reads (`ItemState.reads`, from the reads graph; main calls
`Items.changed` when the set is another) and what it is placed with are a line from reader to read, worded `reads` or
`stands on` in its title and accessible name. It is no link and must not look like one: dots of ink with a head, no
plug and no tag. A follower's card is directly under what it stands on ("The Map"). A follower's pictures, `look`'s and
the card's, are of its item alone, as its own page draws it: limite's content is the part itself, coloured.

**Legends** (`shared/legend.ts`). `legendProblem` holds each rule of the SDK's `Legend` and answers the first one
broken in words: a build's answer that breaks one fails the build, and a kind's `scene` answer or a record's content
that does is "Nothing to draw". The window (`ui/SceneLegend.tsx`) draws a card for each content drawn, but none for one
covered or hidden whole, and a picture (`scene/picture.ts`) paints the same cards, except a `bare` one. At most
`MOST_LEGENDS` (3) show, the items listed last first, then `and N more`. `LEGEND_BOX` holds the measures, which
`styles/item.css` repeats. The host draws the ramp as given and never checks it against the content's colours.

**Long builds** (`KindDef.long`) and **progress** (`progress.ts`). `BuildProgress` holds the newest line of each
running build in memory and tells of an item at most 4 times a second; the queue passes on `ctx.progress` of the live run
alone, and forgets the line when the run ends or is aborted. At `HOLD_WAIT_MS` a Stop lets go when every build still
running is long, and still says what had failed. The long ones it let go on are owed: one that fails holds the next Stop
that looks, whichever turn started it (`SessionBuilds`). The next prompt and `builds` name one still running, with its
progress, and say that `build_wait` may be called again to keep waiting (120 s at most each time). The person's Cancel (`Builds.cancel`, long builds only; no tool
does it) aborts as a change does, and `open` then does nothing for that item until `change` (a source, a request, a new
build of what it reads) or its kind is followed anew; the next prompt says it was cancelled. It is not kept across runs.
A build has `BUILD_TIMEOUT_MS` (10 min), or a long kind's `limitMinutes` (SDK 1.1, a whole number from 10 to 720;
`registerKind` refuses it without `long`), as `limitOf` of `queue.ts` says, and its failure's words say those minutes.

**A long build goes on after its project is left** (`Builds.leave`, which a close and an open of another folder call;
`stop` is the quit's, and ends them too). The queue of an item whose long build runs `goAway`s: the build keeps its
engine, its folder and its records' writer, and its record is written as any other's; nothing else of the project
starts (no build that waited, no reader's, no check, carry or picture: `landed` tells nobody), the watcher closes, a
change at its return (`moved`) cancels it with nothing after, and its kind's `forget('closed')` waits for its end. What
else runs is dropped as `stop` drops it. The project's `Running` stays in `Builds.away` until it is opened again, ended
or not, so that its records have one writer in a run: `start` takes it back (`comeBack`), the build that runs is the open
project's again, with its progress and Cancel, and is never started a second time. A build that went on and ended is
dropped from its queue, so the open looks at its item as at any other. `awayBuilds` lists each (running, with progress,
or ended: `ok`, `failed`, or `stopped` with why) for the Projects room's card (`ui/projects/ProjectTag.tsx`, with
`builds:away`, `builds:cancelAway` and `builds:awayChange`), and `onAwayEnded` sends a notice
(`away:<project>:<item>:<number>`, `awayEndedWords`). The person's Cancel there, or a stop of its toolkit's builds,
leaves no mark. A kind no longer registered (`kindOf`, a toolkit unloaded) stops it. Of a left project, `stillBuilds`
asks `kindOf`, and shared files are read with the item folders last listed (`Running.dirs`). A container a build that goes on
started under its mark is ended neither at its project's close nor at another's open, but once its project's last such
build ends while it is not open (`onAwayOver`). A build's run carries a mark of its project (`inBuild` and `buildMark` of `toolkits/asker.ts`, which the
queue sets): from within it, what a toolkit only reads of such a project is answered from `Builds.awayView` (the items
as last listed and their frames as last read while it was open, the records as they are), and so is `storage.dir` of its own folder; what starts or
writes is refused as for any project not open, in words that say its long build goes on (`HostParts.away`), and the
refusal is noted on the mark, so that a failure that carries its words (the error, a cause of it, the verdict or a
problem: `failedWith` of `queue.ts`) is a cancel with no record; a caught refusal and a failure of the build's own is a
failed record. An engine started within the run is mounted with that project (`EnginesOptions.goesOn`), and refused in
words where the project is neither open nor going on. The frames are read at each `follow`, as the items are: by the
`leave`, `Items.frame` can no longer read the project. From the start of a close (`BuildsDeps.isOpen`, which asks
`Opened.leaving`) `follow` changes nothing, so a change of the items heard then drops no queue, and the close leaves the
builds before it stops the sessions. Of the containers that mount such a project, only those started under the
mark of a build that goes on (`Builds.goesOnUnder`) are kept at its close and at another's open; every other one ends.
Where such a build's toolkit, or one it reaches through `host.use` (`reachesContainer`), runs its engines in a container,
an open of another project asks first (`OpenedDeps.mayOpen`, `leaveQuestion(lost, 'open')`: "Open and lose it?", "Open"
and "Keep building"); a yes cancels them (`builds/openAsk.ts`, `Builds.goingOnWith`), a no throws `KeptBuilding`. A window that cannot take the
question or answer it is a no there (`openAnswer` of `quit.ts`), where a quit's is a yes. A close asks nothing. A record written while it is away prunes no folder until it is opened again and the carry has run (`owed`). Once
nothing of it goes on and its records are written, nothing is held of it (`letAwayGo`); `onAwayOver` then ends its
containers, after a Cancel too. A job is no build: jobs end at a close.

**Before a long build is lost** (`builds/lost.ts`, pure). While one runs, of the open project or one that goes on in a
project that was left (`awayLost`), a quit (the window's `close`, and on a Mac `before-quit` too, through
`askBeforeQuit` of `quit.ts`) asks first, in the window's own dialog (`view:ask` kind `leave`, `ui/LeaveAsk.tsx`, heard
whatever the window shows): "solve is still building (solving, 50%). Quit and lose it?", "Quit" and "Keep building". A
close asks nothing, and an open of another folder only as above, where a container is reached. A no keeps everything as it was; a yes goes on as before, and after a
yes to a quit no other attempt asks. No answer in 5 min is a no. A window that cannot ask is none, and what it
held goes on (`leaveAnswer`, `NotHeard` of `window.ts`): no window, or one whose page is gone or does not respond
(`watchRenderer`), or whose page has not said it has the question (`view:heard`) within 3 s. On Linux what comes to
`before-quit` asks nothing and is never held: there a person quits by the window's close, and the rest are SIGTERM,
SIGHUP and SIGINT, which Chromium turns into a quit before Node hears them (a logout's SIGTERM among them), and MOLDA's
own quits. A failed exit (`app.exit`) and a crash ask nothing. Under test main's hook answers (`leaving` of `__moldaMain`: yes,
no, or `window` to ask the window), yes unless a spec says otherwise, and keeps each question asked.

**In a toolkit's UI.** Each state the window is told carries `standing`, what `host.builds.state` answers on the main
side (`Builds.forWindow`), so the queue tells of a change of what is on its way too. `UiHost.builds.on` reads that alone
(`toolkits/uiParts/builds.ts`). While the item's newest record is a failed one, what it answers says its number and
verdict (`failed`, SDK 1.4), a build on its way or not. A scene is given the builds its layers are told (`LayerBuilds`): the window's scenes the
newest good ones as they change, a side of Compare its side's, a picture's the newest good ones with no `subscribe`.

## Jobs, Compare and engines

- `main/jobs.ts`: one job for each item, apart from builds: it holds no turn and no build waits for it. Held in memory
  only. The status line shows it with Cancel; the host tools `jobs` and `builds` say it; the next prompt says how it
  ended, once (5 jobs at most, `JOBS_LIMIT` 1500 characters). The newest 200 lines are kept. Its signal aborts on
  Cancel, quit, failed exit, release, the toolkit switched off in the project, its item removed and the project closed.
  None starts for a toolkit switched off, whatever the session was given. Its problems are read, cut and numbered as a
  build's are (`builds/answer.ts`, `problemLines`), `code` and `at` with them; a place's data over 4 KB or not JSON
  fails the job. `show` takes one by `problem` with `job: true`.
- `main/compare.ts` picks and refuses the two builds and asks the kind's `diff` (200 lines, 1 MB of `data`). It takes
  no turn, so it looks again for both folders when the kind has answered. The window draws the item's view and panels
  twice (`ui/ComparePage.tsx`), as the view `<item>@<from>..<to>`.
- `main/toolkits/engine.ts` owns every engine process and the toolkit's `uv sync`: each leads its own process group
  and is ended at release, quit and failed exit. An engine's pipes are the toolkit's to speak over; its last 200 lines
  of stderr are kept.
- uv comes with a package of MOLDA, at `<resources>/bin/uv` (`bundledUv` of `paths.ts`): `scripts/uv.json` pins one
  version, with an archive for each platform (`linux-x64`, `darwin-arm64`), and `node scripts/fetch-uv.mjs` puts that of
  the platform it runs on at `host/build/bin/uv` (ignored), keeping one that is there only when it has
  that pin's `binarySha256`: a new version pins both hashes of each platform. The one on `PATH` runs when it says, within
  3 s, a version at least the pinned one; from source there is no other. `Engines` makes the choice (`uvCommand`), and
  every spawn of uv uses it. No environment keeps a path of its toolkit's folder, which in an AppImage is another at
  each start: syncs pass `--no-install-project`, and `host.engine.python` puts the project's `src/` (or its folder) on
  `PYTHONPATH`. With `sync` on its command is `/bin/sh` running such a sync and then `uv run --no-sync`, since `uv run`
  alone would install the project. So an engine has no console scripts or `importlib.metadata` of itself, takes
  `PYTHONPATH` out of the environment of any other program it starts, and hands its own `src/` to a child of its own
  that is run with `-I`.
- **An engine in a container** (SDK 1.2): where the person chose it for a toolkit whose manifest's `container` has a
  digest for this platform (`chosenContainer`, `toolkits/container.ts`, which holds the pure rules: the command line,
  the mounts, what `reads` and `writes` may name, the image's verdict). The runtime is `docker`, then `podman`, each
  asked `--version` (3 s) and `info` (5 s), and kept for the run; under test it is `MOLDA_CONTAINER_CMD` alone
  (`runtimeCommandOf`), and with none there is no runtime, so no test asks a real one. Each engine is one
  `run --rm -i --init --pull never` of `image@digest`, named `molda-<id>-<8 hex>` with the label
  `me.luisg.molda.run=<this run's id>`, as the person (`--user`, or `--userns=keep-id` for rootless Podman, neither for
  rootless Docker), `--network none` unless the manifest says `network`, `--security-opt label=disable`, each mount at
  its own path (the toolkit ro, from a copy in `<cache>/containers/` where its folder is in the AppImage's mount, which a
  root daemon cannot enter (`containerCopy.ts`, `APPDIR`), the open project ro, its `.molda/<id>/` rw, its cache rw with the container's `HOME` in
  `_home`, the previews' working folder rw, the shelf ro, then `reads` ro and `writes` rw). `python` gives
  `/opt/venv/bin/python -m`, `environment()` is the image (`image inspect`: here for this platform, and its label
  `me.luisg.molda.lock` the SHA-256 of the project's `uv.lock`; before any call has named the project, of any `uv.lock`
  in the toolkit's folder or up to three folders below it (2000 entries at most), since a toolkit's first check asks before
  that; an inspect that fails or is slow says that the runtime could not be asked, and a start then runs nothing; with no
  runtime, no answer or one that cannot be read, `environment()` answers `asked: false` (SDK 1.4) beside `made: false`,
  and `containerChecks` then says it could not ask and offers no pull), and `sync` is the one pull, after which
  `<envs>/<id>/molda-container.json` names the project. `dispose` kills by name in place of the SIGKILL, `killAll` fires
  a kill by name for each, a project's close ends the containers that mount it (`projectClosed`) and an open those that
  mount none or another (`projectOpened`); both answer whose they ended, and those toolkits are checked again
  (`ReadinessBook.runAgain`), since an open can end the probe of a check under way and leave it failed. The shelf's
  folder is made before it is mounted, and a start where any
  `engineIn` is set removes the containers of another run's label (`sweep`, 10 s). What the runtime adds around the
  error of a run it refused is left out of a contained engine's `stderrTail()` (`withoutRuntimeHint`), since a toolkit
  quotes its last line. A build's record line says `where`
  (`native` or `container:<12 hex>`), and its row says "in a container" where it differs from the newest good build.
  A container is no sandbox, and the docs say so.
- `host.provide` is taken before `activate` returns, and `host.use` answers only for a toolkit in `dependsOn`.

## Exports

`main/exports/`: `store.ts` is the one writer of `<project>/.molda/exports.json` (`{ format: 1, sets, saved, orphans? }`,
kept in git; every name in it that becomes a path is checked as it is read, and a file that cannot be read is moved
aside). `run.ts` makes a set as a job of its item, `prune.ts` owns the sets' folders
(`.molda/<toolkit>/exports/<item>/<build>/<export>-<key>/`, ignored in git), `saved.ts` runs the saved exports and
`publish.ts` writes `<project>/exports/<item>/`. The rules the window and main share are `shared/exports.ts`.

- A set is keyed by item, export, build, options and pieces (`setKey`). The same again answers the set there is.
- Pruning is one rule (`toPrune`), after each new set: the newest 3 builds' of each item and export, the kept ones and
  those whose job runs stay. Only a folder the host made for a record is deleted.
- A file in `exports/` is MOLDA's when `exports.json` lists it (a saved export's, or one left by a removed one:
  `orphans`) with the SHA-256 it still has. The new hash is recorded before the renames (`next`), and both are accepted
  until the run ends. For the same pieces the names must be the same. Of two saved exports naming one file, the first
  to write it has it. A departed piece's file stays.
- Two file names that are one file on any computer MOLDA runs on are one name on all of them: `sameFile` of
  `shared/fileNames.ts` (NFC, lower case with no locale), which whatever compares export names asks, and the brief's
  reference files and the shelf's note too. Two chosen pieces
  whose ids are one name refuse the export before `make`; two such files a `make` names make no set. `exports.json`
  keeps names as written. What stands at a name is judged by the disk, and a record under another spelling is dropped
  only where the disk has one file for both (`respelled` of `exports/publish.ts`).
- Saved exports of an item run one after another. Another job of the item refuses "Export"; "Keep up to date" waits for
  it, takes the newest good build then, and holds no turn.
- `export` writes into the project, so the CLI asks before it as before `item_new`, and the mode answers
  (`sessions/itemNew.ts`). No tool can replace or remove a file; the refusal says to tell the person.
- A file is written over unasked never. The person may choose one file ("Replace it") or every file in the way of one
  saved export ("Replace all", `SavedExports.replaceAll`): one that is no longer as it was listed refuses them all, and
  one run follows. `foreignWords` names every file, for the reports and the agent; the window, past one file, says
  `inTheWayWords` over one line for each.
- Under test "Show in folder" opens nothing: main keeps the paths in its test hook (`revealed`).
- At most 500 set records (`MOST_EXPORT_RECORDS`) and 100 saved exports (`MOST_SAVED_EXPORTS`).

**The page** (`ui/ExportPage.tsx`) is a table of the items (`ExportTable.tsx`), directly under it the chosen item at the
page's width (`ExportItem.tsx`, `ExportSaved.tsx`), and at the foot what holds for the whole project: two sentences of
quiet text with no card or heading, then "Show in folder" and "Export all" as quiet presses, under which what came of
"Export all" is said. From when it is said the board is held at its end, since the item above may grow after it, until
the person scrolls, presses or types. What was said and what went wrong are over the table.
`main/exports/page.ts` answers it in two parts: `exportRows`, which asks no toolkit anything, and `exportItem`, for the
one shown. A saved export's state is `savedState` (`shared/exports.ts`). A long list
is one line a thing, in a box or behind its count. The keys are the scope `export` of `shared/keys.ts`
(`ui/exportKeys.ts`).

- **Make usual** (`Exporter.usual`): of the exports of the item's kind, in the order the toolkit registered them, the
  first whose `advice` of the newest good build answers a `suggest` is made with those options and all pieces. The row
  says its name and the advice's line before the press. With none, no good build, or an advice that throws or is slow
  before one suggests, the row has no button and offers to open the item. Only rows on screen are asked for, at most
  `USUAL_AT_ONCE` (3) at once; each export's advice is kept by item and build number for the run (a failure too), for
  the table and the item alike.

## The shelf

What the person keeps to use again, across projects: `shelfDir()`, outside any project, `<entry id>/shelf.json` with
the entry's files in `files/`. `main/shelf/store.ts` is what the tools (`mcp/shelfTools.ts`) and the window ask, one
change at a time; `shelf/copy.ts` is the one code that writes the shelf or a copy. Its rules are `shared/shelf.ts`.

- A toolkit's shelf kind says what a folder is (`read`, asked of the staged copy, so of what the shelf will hold) and
  where a copy goes in an item (`place`).
- `shelf_put` takes a folder of an item, or with `from: 'project'` of the project's folder. A copy is plain files and
  folders, made beside its place under a hidden name and renamed. `.git`, `node_modules`, inner links and Finder's files
  (`.DS_Store`, `._*`: `shared/finderFiles.ts`, which whatever would take one for the person's change asks) are left out;
  a link that leads out refuses the whole, as do 64 MiB and 5000 files and folders.
- `shelf_use` writes `.shelf.json` (`entry`, `version`, `copiedAt`, `hash` of the files) beside the files, and replaces an
  older copy of the same entry whole. It refuses, in words, a copy whose files differ from the version it names (the
  `hash`; one with none is compared only when it names the shelf's version), unless the call has `replace`. Over any
  other folder or file it is refused. No link is followed on the way to it. Where a folder to be marked, or an entry,
  holds a file that is `.shelf.json` on some computer and is not (`noteIsFree`), the put or the use is refused.
- An entry is updated only from a copy of it (a folder whose `.shelf.json` names it, at the shelf's version) or by a put
  with `replaces: <version>`; any other put of a taken id is refused. Either way the person is asked in every mode, since
  the version that goes cannot be given back. The folder an update was put from gets a `.shelf.json` for the new version (`writeBeside`, which never
  writes over a link or a folder); other copies stay behind, and "Used in" says which.
- The drawer over a project puts a copy with the person's press, with no second question, but for a copy with changes
  of its own: that asks, and the yes names the version asked about (`shelf:use`'s `replace`), so a shelf that has
  another by then writes nothing. The Shelf room removes an
  entry (only a folder whose `shelf.json` names it, since the chosen folder may hold anything else) and changes the
  folder, which copies nothing.
- At most 500 entries. Under test `MOLDA_TEST_SHELF` answers the folder dialog.
- The room's "Used in" is `shelf/uses.ts`: the copies in the known projects, each read as the Projects room reads one (8
  at once, 2 s each, no link followed, nothing written). A copy is looked for where its kind's `place` puts it, so one
  that was moved is not found, and an entry with no kind loaded says nothing of use. It only lists.
- A kind's `line` is kept to 2000 characters (`MAX_SHELF_LINE_KEPT`), with its blank-line paragraphs and its `- `
  lines and every other run of whitespace one space (`keptLine` of `shared/shelf.ts`). A row of the window holds it to
  one line (`.shelf-row-line`); the chosen entry lays it out (`ui/shelf/prose.ts`, text only, no HTML or Markdown
  engine): the first paragraph, then the rest behind "Read all". The `shelf` tool's list says it as one line.
- The `shelf` tool lists at most 50 entries (`MOST_LISTED_SHELF`), those with a copy in the project first, then the
  best matches of its `query` (every word, in id or name before kind or toolkit before line) or the newest, then "N
  more, narrow the search"; 120 characters of each line, cut between words, and the whole of it for one `entry`.
- A put is one question: the tool's card, never one the agent asks first (no skill and no tool's words say to). The card
  of `shelf_put` and `shelf_use` says what a yes does by what the shelf holds (`ShelfStore.card`, given to `Sessions` as
  `cardOf`): a new entry; "replaces <id> v<n>", with the project's other items whose copy stays at it; or that a copy's
  changes are lost. Where edits are allowed, only a put of a new entry (`ShelfCard.newEntry`: where the shelf cannot
  say so, the person is asked) and a use without `replace: true` run with no question.
- An entry's picture is its toolkit's (below), and while there is none, or where there is none, its toolkit's logo in
  a small dashed mark, with no box; where none was made, "No picture was made of this one" is there for who hears the
  page.

**The window.** The shelf and each library are places apart, never one under the other, and what both places of the
window share is in `ui/shelf/` (its rules with no window in `rules.ts`, its keys in `keys.ts`).

- **The room** (`ui/ShelfRoom.tsx`, `styles/shelf.css`) fills the window: a rail with the places and the shelf's folder,
  the place's rows, and a pane that is the chosen entry's leaf. On the shelf one is always chosen, the first by name where the person chose none. The room has one
  shape whatever place is chosen: it takes the window's width, never the width of what is in it, and nothing of a column
  goes past it (`e2e/shelfRoom.spec.ts`, at the smallest window and a wide one).
- **Over a project** the bar's "Shelf", and `shelf.open` from anywhere but another dialog, open a drawer over the chat
  (`ui/ShelfOverlay.tsx`): from under the bar to the window's foot, its list scrolling inside it, with tabs for the
  places. It lists the entries that go into an item of the project, those with a copy here first as it was opened, and
  a row says in a line which items hold a copy. The chosen entry opens as a leaf to the drawer's left, over the page,
  whose list neither moves nor widens; "Fold" puts it away until a row is chosen again.
- **The leaf** (`ui/shelf/Leaf.tsx`) is the one way a chosen entry is drawn, in both places. Its head stays while its
  words scroll: the mark, name, version, id and owner, and under them a row of actions: over a project the items as
  buttons, one press each ("Put into <item>", "Update <item>", or "<item> has v<n>", which is off), and a library's
  "Use in <item>"; in the room "Remove from the shelf". Then the picture where there is one, the words, and "Used in".
  A press of an item asks what the menu asked before it (a copy with changes of its own, `useOrAsk`).
- **The filter** is over the shelf alone, in both: words (each in the id, name, line, toolkit or kind), and one toolkit
  and one kind.
- **Keys** are the scope `shelf` of `shared/keys.ts`, and `rail` for the room's rail. The drawer takes the focus into
  its filter and keeps its Escape to itself, one step at a time (a question, the leaf back to its row, the words, the
  drawer), so that
  neither the chat's stop nor a view hears it.

**Previews** (`main/previews/`, `shared/preview.ts`). `Previews.ask(key, make, wanted?)` is the one queue over the app
for a shelf kind's or a library's `preview`: one at a time, none for a toolkit while a build of it runs or waits (`busy`,
and `check` at each change of the builds), and asked only for what the window shows (`shelf:preview`, ended by
`shelf:previewLeave`; `wanted` aborts a waiting one and tells a running one to stop). What a toolkit made is made once:
`cache.ts` keeps it in `<cache>/previews/<toolkit>/<version>/`, so a new version of the toolkit makes it again and
deletes the old, and `out`, which the queue makes in `<cache>/previews/.working/`, is deleted after (what a run cut short
left there goes when the queue is built). An `image` is a
plain file inside `out`, a PNG or an SVG by its first bytes, at most 1 MiB; a `glb` is drawn by the window
(`view:ask`, kind `preview`, `renderer/scene/glbPicture.ts`: a scene of its own, no project). The window is told an
`<img>` address (`data:`), never a path. A null, a throw, a slow answer (`PREVIEW_TIMEOUT_MS`) or a bad file is logged
and shows the logo, with no notice, and is not asked again in the run until `forget` is called for its toolkit: at its
release, when what its readiness checks find changes (`previews/again.ts`) and when its environment is synced
(`Engines.onSynced`). `forget` tells the window (`shelf:previewsAgain`, of entries and libraries alike), which asks
again for what is on screen and has no picture. The window asks once for an entry shown in two places
(`renderer/state/previews.ts`).

## The libraries

What a toolkit brings, never what the person made (`LibraryDef`): `host.library.register` in `main/toolkits/mainHost.ts`
through `main/library/registry.ts` (at most 8 to a toolkit; `needs` held to the toolkit's optional checks, as a tool's,
when `activate` returns and at once after). `main/library/desk.ts` is what asks them, for the window
(`main/ipc/library.ts`) and for the agent's tool (`mcp/libraryTool.ts`: `library`, read-only, so in `mcp/readOnly.ts` and
a toolkit's sub-agent may be given it). A library is handed no project and writes nothing.

- A toolkit's code is never taken at its word. A search keeps the first 50 valid entries (an id once; the `more` it says
  and any it answered beyond 50 are counted into `more`), a line of 300 characters on one line, a name of 120, a heading
  of 60, and the entries of one heading together. A describe is cut to 4 KB of `words` and 2000 characters of `use`.
  The limits are 5 s (search) and 10 s (describe), `shared/library.ts`, in the Timeouts table.
- A library that cannot be used is not asked: its toolkit is not ready, or a check it `needs` fails (`cannotUse` of
  `mainHost.ts`, the words a refused tool call has). It is listed as not ready, with the reason, and `search` is not called.
- One search of the window's for a library is the newest: a newer one aborts the signal of the one before, which answers
  `replaced`. The agent's searches replace nothing, since its sub-agents share a session and each waits for its answer.
  The window numbers its own searches too (`state/library.ts`), so an older answer that arrives late is never drawn.
  An entry whose id holds a control character or a line separator is none (`rowOf`). A toolkit's release aborts what runs for it, and what it answers late is dropped:
  the library shows as not ready ("was unloaded while it searched").
- The window draws them in `ui/shelf/libraries.tsx`: each library is a place of its own, in the Shelf room and in the
  drawer over a project. It shows its search field and little else until something is typed or the person opens it, and
  is not searched before (`asked`). A chosen entry is described (`useDescribed`, once the choice has stood 200 ms): in
  its leaf, the room's pane or the drawer's.
- The room has no project and no chat, so "Use in <item>" is there only in the drawer: the leaf's row of actions has a
  button for each item of that toolkit, off until the entry is described. A press puts `useSentence` (`shared/library.ts`) in the chat's box
  through `composerInsert`, in the press, writes nothing, asks the toolkit nothing, and puts the drawer away, since it
  covers the box.
- An entry's picture is the library's `preview`, asked of `Previews` while it is on screen (`library:preview`), kept by the
  toolkit's id and version, the library's id and the entry's id.

## Paths the window shows

A path under the person's home is shown with `~` (`shared/homePath.ts`). The window gets the home before it first draws
(`ready.homes`, `renderer/main.tsx`) and shows a path through `shownAt`, and main's words that may name one through
`shownWords` (`renderer/state/home.ts`; `reason` does it for every refusal). A new place that shows either goes the same
way (`renderer/homePaths.test.tsx`). What is asked about, opened or copied stays whole, the commands of a notice too, as
does what the agent, a tool or an engine printed.

## Go back

The person's alone (`main/goBack.ts`, from the Map's build list): an item's sources written back from the history as a
good build had them. No tool goes back; `build_sources` only reads. Nothing is rewound: a new build follows, with a new
number, whose record says `backTo`.

- Refused while the project's turn runs or waits, a job of the item runs or the item builds.
- It never destroys bytes MOLDA cannot give back: a file it would write over or remove whose bytes, as they are now,
  the history doesn't have refuses the whole. So does a source the record names that the history lacks, a link on the
  way, and a record path that is no source of the kind.
- The yes is to the plan the window was shown, which main keeps. Any change since refuses it.
- `writeItemFiles` writes all or nothing. A crash can leave `.<name>.molda-back-<6 hex>` files, which the item's next
  Go back removes after its yes.
- The kind's `wentBack` is waited for before the build, and the next prompt says it (the newest 5, `MOST_TOLD`).
  `backTo` waiting for its build, and the line not yet told, are held in memory.
- Only the first build to start after it can say `backTo`, and only if it read the sources the build gone back to had.
  When that one is cancelled, or read anything else, no build says it.

## A source changed in a panel

The person's change to one source of a toolkit's own item, from that toolkit's panel (SDK 1.3, `items.readSource` and
`items.writeSource`; `main/sourceEdit.ts`). The toolkit asks; the host writes. No tool does it.

- Honoured only in that toolkit's `ui.handle` handler reached by a `host.call` the window made in the person's press
  (`inPress()` and transient activation, `renderer/toolkits/uiHost.ts`), while it runs (`pressedIn` of
  `toolkits/asker.ts`), and for no longer than the window waits for the answer (`CALL_TIMEOUT_MS`), asked as the call
  comes in and again just before the write. Anything else is
  refused in words; the press is the yes, with no second question. Main takes the window's word for the press, and every
  toolkit's UI shares the window: this guards against a toolkit's mistake, not its malice (toolkits are trusted code).
- One file that is there, a source by the kind's `sources` as `readSources` reads it (never a shared file, a link or one
  left out), replaced whole with at most 2 MiB of UTF-8. Nothing is made or removed.
- Only over the bytes the toolkit read (`was`, its SHA-256). The bytes there go into the history first (`keepBytes` of
  `builds/history.ts`), or nothing is written. `writeItemFiles` writes it, all or nothing, in the item's held-back turn
  (`Builds.personWrites`, which Go back shares), so the two wait for each other, and is held to `was` itself (`over`):
  the file there is renamed aside, judged, and the new one linked into place over nothing, so a save that lands at any
  moment is found or stays where it landed (`ChangedMeanwhile`).
- Refused while the project's turn runs or waits, a job of the item runs, a long build of it runs, its toolkit is off,
  the item has gone, and the project is not open or is being left (`Opened.leaving`). A short build is cancelled by it.
- The build after it is `person` (`personWrote`, held as Go back's is), and the next prompt says it once (the newest 5
  files, `MOST_TOLD`), beside Go back's line.

## Folders a toolkit knows

A folder opened with no `molda.json` is shown to every loaded toolkit's recognizer (`main/folders.ts`), after the
project has opened. A project made by "What are you making?" is not.

- Looking writes nothing, and a folder with a `molda.json` is never offered. An offer is refused whole for an item with
  no real folder, a bad, reserved or repeated id or a kind not in its manifest.
- Taken, its items and toolkit go into `molda.json` through `ProjectBook`, and then its `adopt` is asked for what the
  host writes: places, entries and marks of its own items only, each stamped `adopted: <toolkit id>`, checks of its own
  toolkit alone. What cannot be written is left out and said. A mark of the person's is a draft.
- A brought-over check that names a ref of one build is not run until it is set again (`unnamed` in `brief.json`).
- The first prompt gets at most 600 characters of the adoption's lines.

## Items, the scene and marks

- An item's folder is spelled exactly as its id (`main/exactName.ts` asks the listing, since some computers answer a
  `stat` for any capitals). A new item is refused where an entry of the project's folder is its id in other capitals,
  so is a folder's offer, and a listed item whose folder is there only so is `folder-missing`, which says how it is
  spelled, and is not built. MOLDA renames nothing.
- A scene content's `.glb` is `mm-z-up` (the default) or `gltf` (`SceneContent.space`). `shared/space.ts` has the one
  matrix that takes it into the item's frame, put at the content's root by the window (`renderer/scene/content.ts`) and
  by main where it reads the file (`refCentre.ts`). All else is millimetres, Z up. A field added to a content has to be
  named in the shape a build's answer is held to (`builds/answer.ts`), which drops what it does not name.
- `molda.json` lists the items; `main/items.ts` makes, places and describes them. What a toolkit's kind says is checked
  in main, and so is what the window answers.
- Items and links share one space of ids, and none is one of the ten of `RESERVED_IDS` (`shared/ref.ts`): `map`,
  `assembly`, `scene`, `builds`, `export`, `exports`, `brief`, `shelf`, `project` and `history`.
- A kind with `createInput` makes an item from input, read strictly by that shape. A toolkit's UI asks with
  `items.create` (`main/createFor.ts`): the file the person picks, then their yes in the window (`askWindow`, kind
  `confirm`), one at a time. The picked file's path goes to the toolkit's main side alone, and no refusal holds it.
  `host.items.place` places the toolkit's own items.
- The Map's "New item" form draws no field of a shape (`MakeableKind.how`, `howNew` of `items.ts`, read from the shape's
  JSON form, since a toolkit's zod may be a copy). A kind with no required field is `plain`: the press is the yes. One
  whose only required field is its `createPick`'s `key` is `pick`: `newItem` (`createFor.ts`) goes the way `items.create`
  goes, with the kind's own pick, never the window's, and one question at a time with the toolkit UI's. Any other kind
  is `claude`: listed in the form as one to ask Claude for, and refused in words if pressed. `registerKind` fails a
  `createPick` that has no string field in a `createInput`.
- The tools of Claude's that write what is the person's (`item_new`, `item_remove`, `export`, `shelf_put`, `shelf_use`)
  are in the session's `permissions.ask`, and MOLDA answers by the chat's mode (`sessions/itemNew.ts`, `ASKED`): a card
  in "Ask before edits" or a mode it doesn't know, none where edits are allowed, refused in "Plan first". The exception:
  a `shelf_put` over an entry that is there (from a copy of it or with `replaces`) and a `shelf_use` with
  `replace: true` destroy bytes MOLDA cannot give back, so the person is asked in every mode but "Plan first" (the CLI
  asks about a tool in `permissions.ask` in `bypassPermissions` and `auto` too: check 6 of `docs/hand-checks/`), on a
  card that says what is lost and offers no "Allow for this session". Each tool refuses in
  Plan first itself too, for a call that got through without the ask.
- A toolkit's sub-agent is given none of MOLDA's own tools but those that only read (`mcp/readOnly.ts`) and
  `build_wait`. `host/src/toolkitAgents.test.ts` holds the sub-agents here to it; the loader doesn't check it.
- A build may answer alternates (the SDK's `Alternate`): other contents of the item, with no ref map. `shared/alternates.ts`
  has their rules, which a build's answer and a record's line are both held to. The window's `ContentAnswer` lists
  them beside the main content, and `SceneFeed.show` is the one thing that puts one in its place, which only an item's
  own view (`SceneView`, by `state/alternates.ts`) and a `look` that names one ask for: everything else draws the main
  content with no work. A content so fed says `alternate`, and `Scene` goes by that: no pick, pin, highlight, part or
  ref, and the item's layers are attached again, each told it (`LayerContext.alternate`). The choice is dropped at the
  first good build without its name, and by a show that frames a ref in the item's own view. What the window is told of
  the names is `BuildState.alternates`, of the build `good` names.
- A layer's targets and capture are `renderer/scene/layers.ts`; what the camera, the click and a lost pointer do about
  a capture is `Scene.ts` (`pointer`, and `listen` for the DOM). Only the first can be unit tested:
  `e2e/layerHandle.spec.ts` holds the second. A target is hit whatever is in front of it. All of an item's layers have
  one between them, the nearest, and only its layer may capture. A press that began on one is no click. A capture is
  heard by its layer alone, and each ends with one `up` or `cancel`.
- Scene controls (`SceneControls`: a clip plane, node offsets, hidden refs) change what is drawn and nothing else. Their
  rules are `shared/controls.ts`; `main/sceneViews.ts` is `host.scene.look` and `show`. A `show` is heard only while a
  tool of that toolkit runs. `look` also takes a `stage`, a `camera` and a `size` (SDK 1.4, below), and is called from an
  export's `make`, a job and a tool's run alike.
- **A staged Assembly** (SDK 1.4, `Stage`): the Assembly as a toolkit stages it, which the toolkit asks for as plain
  JSON, a `stage` of items, moves, hidden refs, emphasis and labels, and never as a three.js object. Its rules and
  limits are `shared/stage.ts` (`stagedScene` works out what is drawn; 200 items, 500 refs for each of `hidden`,
  `moves` and `emphasis`, 50 labels of 60 characters), the window's scene `renderer/scene/staged.ts`, and a toolkit's
  view of it `renderer/toolkits/uiParts/stage.ts` (`host.scene.stage`), at most 4 live at once for a toolkit (one more
  throws). A view is a second `Scene` with its own canvas in the toolkit's element; a `look` with a stage draws the
  same into a picture (`renderer/scene/picture.ts`, `view` `assembly`, no `controls`, `size` 400 to 2000). It reads and
  writes none of the person's state: not `assemblySwitches`, the viewer's tools, the selection, the marks or
  `sceneControls`; it has no legends, picks nothing and has no scene tools. Moves are millimetres in the project's frame,
  a ref's turned into the item's frame, and what is placed with an item moves with it. Only the items named are drawn
  (the newest good build of each); one not placed, gone, not ready or of a kind that draws nothing is said as not drawn, and a
  look rejects only where nothing can be drawn. An older host ignores `stage`, `camera` and `size` in `look`, so a toolkit that passes any
  of them says `^1.4.0`; `host.scene.stage` is found by its presence. `e2e/staged.spec.ts` holds it, with the example's `stage`
  view and `staged` export.
- A ref below an item that its kind's `lasting` doesn't keep is of one build, which the host notes beside it: in the
  selection, a mark's anchor and a requirement's check (`main/carry.ts`). For a pick in the window (the selection and a
  pin) that is the build the window says it drew; an older one than the newest good is carried at once, and the
  selection leaves the ref out until then. A carry a newer good build has overtaken writes nothing to the selection.
  After each good build, when a toolkit is
  loaded or switched on again and when a project opens, the kind's `carry` says what each has become. With no like, the
  selection drops it, a mark keeps its point and an entry reads `Not checked: … has no like in #n`, never failing. With
  no `carry`, held refs are kept, but the selection still drops them.
- A ref the ref map names a node by is all of that node, with all under it, in the window (`scene/picking.ts`) and
  where main reads the file (`refCentre.ts`). The two keep one rule.
- An item with no `frame` in `molda.json` is not placed, as a new one is: the Assembly does not draw it
  (`ItemState.frame` is null) and lists it with Place (`shared/place.ts`, `main/placeBeside.ts`). Its own views and
  pictures of it alone draw it at the origin. The prompt and the `project` tool name the items not placed.
- An item placed with another stands where that one does and has no place of its own: "Placed with" under "Builds".
- **A kind that draws nothing** (`KindDef.drawsNothing: true`, SDK 1.4). `registerKind` (`checkNewMembers` of
  `mainHost.ts`) throws for any other value, for one with `scene`, and for a kind with no view of its own in
  `manifest.views`. Its items have no `scene` view (`viewsOf`), `frame` and `placedWith` null and `ItemState.drawsNothing`
  in the state whatever `molda.json` holds, are never listed as not placed (`awaitsPlace` of `shared/place.ts`, which
  the prompt, the `project` tool and `show` use), and are refused by `Items.place` (so `item_place`, `host.items.place`
  and the Assembly's Place): "<id> draws nothing, so it has no place in the Assembly." A `Reads.placedWith` that names
  one, or that such a kind answers, is none. A link check on one is not checked, in those words. A build of the kind that
  answers a scene or alternates fails (`answerOf`), the window's `BuildState` is never `empty` for it, and
  `main/pictures.ts` takes no picture of it. The Assembly's page does not count it as built. Its page draws no bar of
  view tools over its views (`ViewStage`'s `bare`): nothing of it can be picked or pinned, so there is no pin, no sheet
  of keys and none of the bar's keys.
- **What an item needs** (`KindDef.needs`, `host.items.needs`, SDK 1.4). Lines of what to buy, order made or make, from
  one good build of the item (`shared/needs.ts`: `readNeeds`, `MOST_NEEDS` 500, `NEEDS_TIMEOUT_MS` 5 s). The host reads
  no meaning into a line and never takes one at its word: it drops a line (counted in `ItemNeeds.leftOut`) for a bad or
  repeated `key`, a `group` it doesn't know, a `count` outside 0 to 1e9 or an empty `name`, and drops a `same` (a word for
  the thing itself, `<namespace>:<id>`, that means the same in any item of any toolkit, which a gatherer adds up by and
  the host never reads), a `ref` that the kind's `lasting` doesn't keep, a supplier's `url` that is not http(s) or is over
  2000, from a line it keeps. `main/needs.ts`'s `NeedsDesk` answers `host.items.needs`: `null` for a kind with no
  `needs`, a rejection in words for the rest (the project, the item, no good build, a named build that is not good and
  kept, a throw, a slow or no-list answer); only answers are kept, by project, item, build and the toolkit's version
  (`MOST_NEEDS_KEPT` 500, the oldest goes), two asks of one key share one call, a toolkit's go at its release and a
  project's at its close, and the signal aborts at 5 s, at the release and at the close. The window and the agent are
  told nothing of needs: a toolkit gathers them.
- **A reference** is an item that exists and is not made here (a rig, a room, a bought machine): `reference: true` of its
  entry in `molda.json`, a plain optional key in format 1 (`ItemEntry.reference`, `ItemInfo.reference`,
  `ItemState.reference`). It is written only as true and taken out to clear; any other value is an unknown key, kept as
  written. It builds, is checked and is placed as any item is, and an unplaced one is listed as not placed.
  - A kind's `startsAsReference` says only where a new item starts; `item_new`'s and `items.create`'s `reference` is over
    it either way (`Items.prepare` answers which, and the question says "Reference: yes"). `item_reference` sets and clears
    it (`Items.setReference`), is not asked about, as `item_place` is not, and refuses in Plan first as `item_new` does.
  - Its Assembly switch begins off (`drawnInAssembly`), so a bare picture, which has no switches, leaves it out. "Show all"
    is for what the person switched off (`switchedOffBy`), never for what began off. A `show` of a ref of one turns its
    switch on (`state/nav.ts`). A picture's answer names the references it drew (`LookAnswer.references`), which only the
    window knows, and `look` says them and goes by them for its stale line.
  - The Map's card has a "Reference" chip beside the kind's. The bar's row and its button's dot treat it as any item.
- A good build with no scene is no fault: content is answered `empty`, the window is told `BuildState.empty`, and the
  views and the Map say "Nothing built yet".
- What a prompt says of the selection and what the chip over the composer says of it (`ui/chat/SelectionChip.tsx`)
  are both made by `selectionSaid` (`selection.ts`). The item page's column that these notes call "Applies here" is
  headed "Applies to <item>"; its "Pin a note here", and the agent's `mark_add`, pin through `pinRef.ts`.
- The tools of a view (Select and Pin, one held at a time; the SDK's tool `none` is Select) stand in the bar down its
  left edge, `ui/ViewBar.tsx`, which an item's page and the Assembly draw over the view, a toolkit's too, but for an
  item that draws nothing. A toolkit's scene
  tools go in `ViewStage`'s `toolkitTools`, where the app draws the scene. A scene of the window, but not a side of
  Compare, has the camera's controls (`ui/ViewControls.tsx`), and its parts are listed in the left column ("The tree of
  parts").
  The projection chosen holds for the run; a `CameraState` with a `zoom` is orthographic.
- **How a 3D view looks** is the Display card's (`ui/DisplayCard.tsx`, `D`; `G` steps the background): background,
  style, and what "Only" leaves of the rest. `display` in `config.json` keeps what differs from the app's
  (`shared/display.ts`), this computer's, never a project's. A `Scene` nobody tells (`setDisplay`) draws shaded with no
  floor, and only `SceneView` tells one, Compare's sides too: pictures, `look` and staged views never change with it.
  The card is no popover and no `dismiss.ts` card: Escape outside it still leaves "Only".
  - The floor (`scene/floor.ts`) lies under what the view draws with nothing hidden, cut, exploded or shown alone
    (`setFloorItems`), so none of those moves it. It is overlay: never picked, framed or measured.
  - The lines of Edges and See-through (`scene/edges.ts`) are worked out in steps over the frames, never in one go, and
    kept by geometry. Past `MOST_EDGE_TRIANGLES` there are none and the card says so. In Edges a part's lines are dark
    or light by its own colour (`scene/ink.ts`). A wireframe is unlit, since a line has no surface to light.
  - Ghosts are what "Only" took away since its first press (`ui/ghosts.ts`), in the scene it was pressed in alone. A
    ghost has no pick, frame, part, legend, pin, layer or status, and covers nothing. Lines its content brings of its own
    (torno's edges) are faint with it, and the far plane takes it in.
- **The camera of a 3D view.** A drag turns about the point pressed (`scene/turn.ts`), which no `CameraState` says: its
  target stays in the middle of the view. The wheel goes to the pointer, and does nothing during a turn. The camera of
  the Assembly and of each item's view is kept for the run until the project closes (`state/cameras.ts`); a `show` comes
  after it and wins. With reduced motion no move of the camera swings. The cube
  (`ui/ViewCube.tsx`) and the axis marker (`ui/AxisMarker.tsx`) are drawn from the camera; their `--axis-*` are tokens.
- **Pointing** (`scene/glow.ts`, `state/pointed.ts`, off until `SceneView` turns it on): one thing at a time, from the view or its list, is lit in both. It
  is a mesh laid over, and touches no material, so a move of the pointer never paints the scene's materials again. None
  with a button down, with a toolkit's tool held, in Compare, or in a staged view.
- A row of `shared/keys.ts` that has `Ctrl` says its form on a Mac too (`mac`), none of them a key macOS or the app's
  menu owns (`shared/keys.test.ts` holds the list). What removes with `Delete` takes `Backspace` there too. The window
  asks the table through `renderer/state/keys.ts` alone, which tells it the platform.
- A view's keys are rows of scope `view` in `shared/keys.ts`, which is what the sheet on `?` (`ui/ViewKeySheet.tsx`)
  lists. A handler of one asks `ui/viewKeys.ts` first, so none is heard while something is typed, or in a menu or a
  dialog. A toolkit's own keys are not in the table.
- A toolkit's scene tools (`UiHost.scene.tools`) are `state/sceneTools.ts`: the registry, each item's state (the
  window's, for the run, in no file), the one hold, and the item the person is on (`itemInHand`), whose change lets go.
  The pin and a toolkit's hold are never both in hand, and Select (its button and `V`) lets a hold go. Their rules
  (limits, state changes, keys) are `shared/sceneTools.ts`. `ui/SceneToolBar.tsx` draws the buttons and the cards: it
  shows a tool while the scene says it draws the item (`SceneView`, which also drops a click made while one is held).
  Its Escape (`connectSceneTools`, from `App`) has to listen on the window before any scene does, and leaves a modal
  dialog its own. A tool's key is heard where a view's is (`viewHears`), and only with the focus in the view. A tool's
  icon is read by the window, checked, and drawn as a mask from a `data:` address.
  A toolkit says how a tool stands for one item with `state(...).offer` (`SceneToolOffer`, rules in `offerProblem` of
  `shared/sceneTools.ts`; kept by `state/sceneTools.ts` for the run, in no file, and read back by `offerOf(itemId, toolId)`).
  A tool its offer hides, and a choice with no options for the item, is not drawn (`sceneToolsShown`); one it turns off is
  dimmed (`aria-disabled`), says its words as its tooltip and accessible description, and its press and key do nothing
  (`press`), while `set` throws for it. An offer that hides or turns off lets go of a held tool and turns a switch off, and
  a choice whose option is gone moves to the first offered, all one change that `changed` and `on` hear. An offer for an
  item that has gone does nothing, and none throws in the window.
- **Section, Measure and Explode** are the app's own tools, in the bar of the Assembly and of an item's own 3D view
  (`S`, `M`, `E`; "The viewer's tools").
- On its row of the Assembly's Items tree an item shows its toolkit's **switch** tools alone (`rowSwitches`, never a hold
  or a choice), as its offer says (`shown: false` hides, `off` dims with the words), with no card, and turns one for an
  item that is not in hand: the toolkit's `changed` and `on` are told for that item.
- Selection is main's (`selection.ts`), kept in memory only. The window owns the scene (`renderer/scene/`), the views
  and the navigation; main asks it for `show` and `look` through `askWindow` (`window.ts`).
- Marks are in `<project>/.molda/marks.json` (`main/marks.ts`), at most 500 open (drafts and sent ones); resolved ones
  are kept and not counted. A file that cannot be read is moved aside, with a notice.
- A prompt's lines from the host: its own part (the view and the selection) is cut to 2000 characters (`HOST_LIMIT`),
  the selection's line to 900, and the line of the marks it carries has its own limit of 900 (`MARKS_LINE_LIMIT`). The
  whole, toolkits included, is cut to 6000.

## The viewer's tools

Section, Measure and Explode, with one lane each in the bench at the foot of the view (`ui/bench/`, `styles/bench.css`),
in the Assembly and an item's own 3D view. Compare, staged views, a toolkit's `host.scene.look` and the app's own
pictures (`bare`) have none. Only MOLDA's own `look` (`LookRequest.own`) draws the person's cut and Explode, and says
them with the sizes (`toolsLines` of `shared/look.ts`). All their state is the window's, by project and scene, for the
run, in no file, and goes at the project's close (`forgetViewTools` of `state/nav.ts`). With all three off a view works
out no bars, boxes or cuts (`Scene.worked`, for tests).

- **Section** (`state/section.ts`, `scene/section.ts`) is never `SceneControls.clip`, and the two are never on at once:
  turning it on empties the `clip` of what the scene draws, and a `clip` set by anyone turns it off. Its axes are the
  project's. Each part is cut by the plane moved as far as the part is drawn moved, so it is cut as it stood together,
  its own lines too, and picks go by that plane. A ref of `whole` is left uncut. The faces are worked out from the mesh
  (`scene/cutFaces.ts`), all meshes of a part together (`cutOfAll`), since a file may have a mesh for each face. A cut that
  does not close has an outline and no fill. Past `MOST_LIVE_TRIANGLES` they wait 120 ms after the last move. They are
  overlay: a click on one is on its part.
- **Measure** (`state/sizes.ts`, `state/sizesFollow.ts`, the sums in `shared/sizes.ts`) is a tool of the app's like
  the pin: a toolkit is told `none` for it. A face is the ref map's range under the press, else grown over the mesh
  (`scene/facePatch.ts`), and it is a plane or a cylinder or cannot be measured. An end is kept in its item's frame as
  the item stands, never where Explode draws it. A size has no `≈` only where each end is its toolkit's answer
  (`KindDef.surface`, `main/sizes.ts`) for the build drawn. An answer of another type than the mesh's is passed over.
  Whether a size of two faces is a distance or an angle is worked out each time, never stored. At most 100 in a scene.
  After a good build the refs are carried and measured again, and the lane counts those lost.
- **Keeping a size** (`SizesDesk.keep`) is the one thing here that writes: a requirement of the person's, checked by
  the first check of the kind whose `fromSize` takes it, where both ends are of one item, else with no check, which the
  lane says before the press.
- **Explode**: in the Assembly (`state/assemblyExplode.ts`) the scene is told how far to draw each item from where it
  stands (`Scene.setItemMoves`), and what stands on an item moves with it. All else reads the real places. On an item's
  page (`state/partsExplode.ts`) its top parts are moved by `SceneControls.offsets`, so they are apart in the Assembly
  too. The store knows its own offsets: any others, or a `clip`, turn it off.
- What is drawn over the model (sizes, the arrow) is placed on `Scene.onRendered`, with no React render for a frame.

## The tree of parts

The app's own panel in the left column (`ui/PartsPanel.tsx`, drawing `ui/PartsTree.tsx`), over `scene/parts.ts`, which
reads the nodes the ref maps name from what the scene has read. A scene of the window tells it what it has read through
`state/sceneParts.ts`; a side of Compare tells nothing, so Compare has no tree.

- On an item's page it is the first panel, `Parts`, above the toolkit's, while the app's 3D view is on show and has a
  part to list; a column is there for it alone too. The Assembly has the same column with it as the one panel, `Items`.
- While the item's scene is on an alternate it has no parts: the scene says which through `sceneParts` (`alternate`),
  and the panel stays, with `Showing <label>:` and `back to <item>` alone.
- `L` (`view.parts`) folds and opens it while it is there. It is a key of the host's, so no toolkit tool is given it.
- It folds as any panel does and is open at first, kept in `foldedPanels` under `molda/<toolkit>.<kind>/parts` and
  `molda/assembly/items`. No toolkit has the id `molda`, so a toolkit's panel, one with the id `parts` too, has another
  key. Its `data-panel` starts with a colon, which no toolkit's panel id can. Nothing of it is in the SDK.

- A part's `parent` makes the tree, so a part with others within it is a group: it folds, and has no opacity of its
  own. Its colour is its own mesh's material as the file had it (`parseGlb`), never what is drawn over it.
- Hidden goes through `SceneControls.hidden`, and what is hidden that the list doesn't show stays as it is. Opacity,
  and which rows are folded are `state/partsView.ts`: the window's, for the run, in no file. A picture has no opacity.
- Opacity is a copy of the material on each mesh of the part (`scene/fade.ts`), since a file's meshes may share one.
  The style and the ghosts are put on by the same copy, and a part's own opacity is multiplied with the style's.
  It goes under the highlight: the highlight comes off before it changes.
- A press on a row selects the part (`from: 'scene'`, with the build drawn), twice frames it, and a row is lit while
  its ref or one below it is selected.
- In the Assembly: each item with a row (`inAssembly`: placed, or standing on another) is
  a group over its parts, its switch and "only" being `assemblySwitches`', and what stands on it is under it, after
  `On <id>`. One that is not drawn has no parts, since none are read. With nothing drawn the scene stays, with the
  line over it (`SceneView`'s `note`), so that the tree is there. "Show all" puts the switches back only while an item
  that stands by itself is off, and shows what is hidden of the parts read.
- "Show only" of a part, and an item's "only" in the Assembly, is a toggle (`state/onlyShown.ts`), lit while on
  (`aria-pressed`), of the scene it was pressed in: leaving that view keeps it, and its chip and Escape are that scene's
  alone. From the first press it keeps the project's switches and each item's `hidden`. Pressed again, or Escape with
  Select in hand and no tool held (`backOfKey`, after a held tool and the pin; the composer's Escape is the chat's
  stop), it puts them back exactly (`assemblySwitches.put`), and never `clip` or `offsets`. On another row while on,
  that one is shown alone, and going back is still to what was before the first: an item after a part has `hidden` put
  back first, and a part after an item keeps the switches. Any other change of `hidden` or of a
  switch (an eye, an item's switch, Show all, a chip, a toolkit, Claude's show) ends it and leaves what is drawn as that
  change made it; a cut or a move apart does not. Where the scene no longer has what is shown alone (its item left, draws
  nothing, or was built again without the part: `onlyGone` of `SceneView.tsx`), it goes back, so the view is never left
  empty by it.
- The chips over a scene (`controlChips` of `SceneView.tsx`) each say one thing and take that alone off. While something
  is shown alone in the scene: one, "Only <name>", whose "Show all" is the tree's, and nothing it hid has a chip. Else
  all that is hidden is one chip, "Hidden" on an item's own view, "Hidden in <id>" for one item and "Hidden in <n>
  items" for more, whose "Show all" empties `hidden` of those items and touches no switch. Then "Cut" and "Moved apart"
  (with " in <id>" in another's scene), a chip each for each item, whose "Clear" sets `clip` or `offsets` alone.

## The brief

A project's brief is a list of entries (your words, requirements, decisions, questions, references), each on the
project, an item or a link. A link says what one item does to another. The code is `host/src/main/brief/`,
`main/links.ts`, `main/mcp/briefTools.ts` and `shared/brief.ts`, `links.ts` and `linkChecks.ts`. The specs of the
whole are `host/e2e/milestone6.spec.ts` and `briefBridge.spec.ts`.

**Files.** `BriefStore` (`brief/store.ts`) is the one writer of the two JSON files, through `writeOwn`, one change at a
time for a project.

| Under `<project>/.molda/` | Holds | In git |
|---|---|---|
| `brief.json` | The entries, the next id's number and `seq` | Kept |
| `brief/files/` | The references' files, named by a hash of their bytes; one goes with the last entry that names it, by `sameFile`, and a new entry takes a name that is there | Kept |
| `brief-state.json` | What is derived: verdicts, and what the prompts have been told | Ignored (`ignored.ts`) |

- What a prompt has told of the person's entries is kept by entry id, each with a mark of what it then said and when
  (`told` in `brief-state.json`), never as one `seq`: a git merge brings entries whose `seq` is behind this clone's.
- No verdict is in `brief.json`. A `brief-state.json` that is missing or unreadable is no state, with no notice: every
  check reads `Not checked yet` and runs again.
- An entry `brief.json` holds that this MOLDA does not show is written back as it was, with why it is kept (`KeptWhy`:
  a newer kind, scope or check, a field that cannot be read, or an id an entry before it has, which a git merge can
  leave). `state()` counts them apart, `keptWords` words each case for the window and the `brief` tool, and each read of
  a file that has some sends one notice naming them. A file of a newer format is neither moved nor written: no entry shows,
  none changes, and the reason is said. A file that is not JSON, or of the wrong shape, is moved aside with a notice,
  and the next id is above every `E<n>` its text shows. A file changed outside since it was read is never written over:
  it is read as it now is, and the change is refused.
- Links are in `molda.json`, written through `ProjectBook` like the rest of it. Link ids and item ids are one space:
  no link has an item's id, no item a link's, and neither is one of `RESERVED_IDS` (`shared/ref.ts`). A link or an entry on
  something that has left the project is kept: the link's tag says which item is gone, and the Brief page lists such
  entries.
- A link is `{ id, a, b, says, by? }`, with `by` `person` or `agent` ("Who may change what"). One with no `by` is
  nobody's, as every link written before it is. A link with any other `by` is one `molda.json` cannot be read whole
  with: it is left out, and the file is never written over.

**An entry's card** (`ui/brief/EntryCard.tsx`) is the one way an entry is drawn, in "Applies to <item>", on the Brief
page and in the drawer of a scope. Its spine, down the left edge, says how it stands (`toneOf` of `briefList.ts`):
passing, failing, dashed for not checked, the accent's fill with its tint under the card for an open question, a plain
line otherwise. A lamp at its head and its words say the same. A link's check is named above its verdict, and a check
that is not checked says its last verdict. A card is a stop of the keys: `entry.edit`, `entry.remove` (which asks first)
and `entry.adopt`, rows of `shared/keys.ts`, heard by the card with the focus in it and never from a field. Its actions
are quiet until the pointer or the focus arrives.

**A new entry of the person's** (`ui/brief/EntryForm.tsx`). A button opens the form in its place: the kind, each with a
line of what it is, the words (a reference is files instead, taken as a drop is), what it is about, and on a link's
requirement its check. `form.add` adds, `form.close` and "Cancel" put it away, and the focus goes back to the button.
It opens at "Requirement" with the focus on the kinds, but for the Brief page come by the Map's "Say what you are
making" (`navActions.showSaying`): there it stands open at "Your words", about the project, with the focus in the text,
that once.

**The Brief page** (`ui/brief/BriefPage.tsx`, its rules in `briefList.ts`) is view `brief`, left of the Map in the bar
and reached from the Map's line of your words ("The Map"). Come by that line's "N waiting for you"
(`navActions.showWaiting`), it opens with the "Open questions" filter pressed and the focus on the first card that
waits; any other way shows all (by "Say what you are making", with the form open too: "A new entry of the person's"). It lists every entry under what it is on: the project, each item in `molda.json`'s
order, each link, then what is gone, the oldest first in each; a heading with nothing under the filters is left out. Two
rows of filters, kind and state, stay at the top, and a pressed one pressed again lets go; they are kept for no longer
than the page is on show. `brief.next` and `brief.previous` step through the cards. The page draws no scene, and the
agent's `show` has no way to it. A project opens on the Map.

**Who may change what** is held in `BriefStore` (`mayChange`) and `Links`, never in a tool or the window. The window's
calls are the person's whatever they say of themselves (`brief/desk.ts`). No id, author, time, prompt or verdict is
taken from the window or a tool's arguments.

- The person edits their own entries only. They may remove any, and "Make it yours" (`adopt`) turns one of Claude's
  into theirs, keeping who wrote it first, but never a question: that is Claude's, and the person answers, moves or
  removes it (`mayChange`). No card offers it on one, and `entry.adopt` does nothing there. A question of the person's
  in a `brief.json`, taken over before or brought over with a folder, stays theirs.
- Claude changes and removes its own only, never one the person took over, and does not reword a question that has its
  answer. Its last 6 wordings are kept (`MAX_WAS`).
- Anyone answers an open question, and the first answer wins. The person moves a question to another scope, and one
  of Claude's stays Claude's (no tool of the agent's moves one).
- A reference with a file is the person's, and a question is Claude's. A link check goes on a link's requirement and
  names a ref of each of its two items; a toolkit's check goes on an item's.
- A link is its maker's: `Links` sets `by` from who calls (the window is the person, a tool is the agent), never from
  an argument. New words make it their writer's, so the person's edit of Claude's link, or of nobody's, makes it
  theirs; the words it has are no edit. Claude says anew and removes its own and nobody's, never the person's
  (`keptFrom` of `links.ts`, which `ItemRemoval` asks too: `item_remove` is refused while one of the item's links is
  the person's). A link's `a` and `b` never change: between other items it is another link. Neither the tag nor the
  Brief page says whose a link is.
- The person removes a link with all its entries, after the window says how many. Claude's removal takes its own with
  it, and is refused for a link of the person's, while they have an entry on it, while an entry that cannot be read
  names it, or while the brief cannot be read whole.

**Checks** (`brief/checks.ts`). A link's check (`lines-up`, `fits-inside`, `clearance`) is the host's, pure
(`shared/linkChecks.ts`), from the features each kind says of a ref, moved by the item's frame. An item's is the one its
toolkit registered. The host picks the build each reads: the item's newest good one. They run once the builds have been
looked at after a project opens, after a good build of an item a check reads, after any change of `molda.json` (a link,
a place, a switch), when a kind places an item with another than before (`placedWithChanged`; those two are how a change
of an item's standing frame reaches a toolkit's check), when toolkits load or unload, when an entry's check is added or
edited, at `host.brief.checkAgain`, and for `brief_check`. Not at a change of the brief itself, which a verdict is: a check whose
words change each time would run for ever. Whatever stands in the way (an item gone, not placed or with no good build,
a toolkit off, missing, slow or throwing) is `unchecked`, in words, never `failing`, with the last other verdict kept
as `last`. From a project's close until it is opened again the checker starts nothing for it (`Checker.close` and
`open`), since a build may still end while it closes. The switches are `molda.json`'s, not what a session was given. A failing check never holds a turn: it is
said in the prompt's line and nowhere in a Stop. An entry brought over with a folder whose check names something of
one build gets no `of` but `unnamed`, and is not run until its check is set again, the same one too.

**Questions** (`brief/questions.ts`). Each question of an `AskUserQuestion` becomes an entry, on the item or link whose
id and a colon begin its text (or that its header names), else on the project. The chat's card and the lists answer the
same question. Which entries belong to a live ask is held in memory only. The CLI is answered once, when every question
of the ask has an answer; until then the card shows a list's answer as chosen. An ask that is cancelled leaves its
questions open. An answer the agent did not get with its tool's result is in the next prompt. The Projects room
answers a question of a project that is not open (`answerElsewhere`). One the brief cannot hold, such as an option over
80 characters, stays on the card only.

**The prompt's line** (`brief/promptLine.ts`), after the marks': the new answers, the person's new entries, the open
questions, the failing checks and the counts, at most 900 characters. Texts are cut before fewer are named, and no id
or ref is cut. `Failing:` leaves off the word a verdict's own words begin with. A line that is only the counts is said
once in a session.

| What | Limit |
|---|---|
| Entries in a project (`MOST_ENTRIES`) | 2000 |
| An entry's text (`MAX_ENTRY_TEXT`) | 2000 characters |
| Claude's earlier words kept (`MAX_WAS`) | 6 |
| `brief.json` read or written (`MAX_BRIEF_BYTES`) | 16 MiB |
| A reference file (`MAX_REFERENCE_BYTES`), all of one drop | 64 MiB, 256 MiB |
| A reference file the window warns of before the yes (`REFERENCE_WARN_BYTES`) | 10 MiB |
| Links in a project (`MOST_LINKS`) | 100 |
| A question's options | 2 to 6, each 1 to 80 characters |
| Features of a ref | 16 |
| Checks of one project worked out at once (`CHECKS_AT_ONCE`) | 4 |
| The brief's line in a prompt (`BRIEF_LINE_LIMIT`) | 900 characters, beside the host's 2000 and inside 6000 |
| Of one kind in "Applies here" | 50, then "N more" |

Their timeouts are in `docs/toolkits.md`, under "Timeouts".

## The Map

`ui/MapPage.tsx` is the line of your words, the board under it and a foot that holds "Export all" alone. All of the
board is in `ui/map/`, and items and links are made on it.

- **The head is one line** (`ui/map/WordsLine.tsx`), 40 px high over the page's width, and nothing in it opens: the
  newest of the project's own words cut to the line (or "Say what you are making"), then, while questions wait, the button
  "N waiting for you" (the accent's fill), the count of every entry, the chips for what fails or is not checked, and
  "Open the Brief". The Map lists no question and has no form: both are the Brief page's, and a question is answered
  there or on the chat's card. With no words, "Say what you are making" is a press that goes to that page with its form
  open for them ("The brief"); of a brief that is not written it is plain text. "N waiting for you" goes to that page at
  what waits ("The brief"). The head is 60 px or
  less on the narrowest page too: the words give way first, then, by the line's width (a container query in `map.css`,
  sooner with both chips than with one), the failing and not-checked chips show their count alone (the words stay for who
  hears the page and in the tooltip; the one not checked has a dashed edge), and the words go down to 40 px. "N waiting
  for you" is never cut. A second row is the last resort, so that nothing is left out. A file dropped on the line is a
  reference of the project, and the line says under itself why a brief is not written.
- **"New item"** is a ghost card on the board, there while a kind can be made (`makeable`), with no item too. Its form
  (`NewItemForm.tsx`) stands from it as a popover: the kinds as radios, each with its toolkit's logo
  (`MakeableKind.owner`), the id and "Make item". `how` is shown as it always was: `pick` asks for its file after the
  press (the path never reaches the window, so the form only says one is asked for) and `claude` is listed and cannot
  be chosen. The rule of an id stands under its field, and an id that is taken, kept or against the rule is refused in
  main's words as it is typed (`itemIdProblem`). What was typed is kept while the form is away; while an item is being
  made it stays.
- **A link** is dragged from the handle at a card's right edge onto another card (`useLinkDrag.ts`; cards never move,
  and the drag's own cable is drawn straight over the board, not routed), or made with "Link to…" (`LinkFinder.tsx`):
  from the card's menu, its key, or a press on the handle with no drag, which lists the items out of sight too (a drag
  pans nothing). Either hangs a tag with a field (`LinkWords.tsx`), from the card it started on to the other, and
  nothing is written until it has words: Enter, or leaving the field, makes the link with what is typed; Escape or no
  words drops the tag. That tag is the window's alone, and the layout it makes is not kept in `mapOrders`.
- **A link's words** are edited in the same field on its tag, from the tag's menu ("Edit words") or its key, and written
  through `Links.edit`. Escape, no words and the words it has leave it as it was.
- **A card's menu** (`CardMenu.tsx`, its "…" button, a right press, or the keys): Open, "Link to…", Rebuild for an item
  that builds, and "Remove item", which asks the item page's question (`RemovalQuestion` of `ui/RemoveItem.tsx`) and has
  no key. A link tag's menu, by the same three ways, has Open and "Edit words". What stands from a card or a tag is
  drawn after the board, never on it.

- **Where things go** (`ranks.ts`, `layoutMap`) is one pure function of the items with their cards' heights, the links,
  what is read and whether there is a ghost card, which takes the next free place and moves no other box: no clock, no chance, and no window to test it. Ranks, left to right: a link "a … b" puts b left of
  a, whatever its words say, and what is read is left of its reader. A column is the longest chain under an item; the
  links are taken in order of id, then what is read, and one that would close a circle counts for no column (it is
  drawn all the same). Within a column the order goes by barycentre, then the order before in this run (`mapOrders`),
  then the id: `molda.json`'s order says nothing. A follower is directly under what it stands on. A link's tag is in a
  channel between its items' columns. What is joined to nothing is in a side column under "Not joined to anything".
  Where no item is joined to any other (`joinsNothing`) there is no such column and no heading: the cards lie in rows,
  by the same order, as many to a row as the board is wide at 100 %; only then is the board's width an input. A new
  link can move cards, those it doesn't join too: a known limit.
- **The router** (`router.ts`, no library) routes cables and lines together on the 24 px pegboard. No two share a
  stretch, they meet only at a straight crossing, and none enters or touches a card, a tag or the heading
  (`routeRules.ts` checks it again in the tests, on 300 made-up projects). One with no way tries other sides of its
  card and tag, and then is a straight line in its own look over what it crosses, logged once for each layout
  (`console.warn`), with no notice. At a crossing one has a gap (`gapsOf`): solid over dashed, dashed over a reads
  line, else the level one over.
- **Its bound** is `BUDGET`, a count of the router's search steps, so that the same input is always routed the same;
  past it the rest are straight lines. `ranks.test.ts` holds it by count, with no clock, at 60 items and `MOST_LINKS`
  links. 150 ms is what a layout of that size at that budget measured under on an idle desktop: raising `BUDGET` means
  measuring again. The one timed test there holds 300 ms, which a busy machine keeps to, over the ranks, the order and
  the gaps, not over the router's limit.
- **When it runs** (`useMapLayout.ts`): only when what it is given changes, never at each draw. A card is
  `CARD.width` wide, and at least `CARD.height` tall; a taller one is measured, and its height is an input.
- **The surface** (`view.ts`, `useSurface.ts`): 20 to 150 % by Ctrl+scroll (Cmd+scroll too on a Mac), a pinch, the corner's buttons and the
  `board.*` keys, which are heard with the focus on the board or on what is on it; a scroll and a drag on the ground
  pan. It is never scrolled: a scroll the page makes of it, to show what took the focus, is made a pan. Anything drawn
  outside its card, as "Go back" is, is a portal: the board is transformed and clips.
- **A card's line and picture** (SDK 1.4). A kind's `cardLine` is pulled, never pushed (`main/cardLines.ts`,
  `CARD_LINE_LIMIT` 60, `CARD_LINE_TIMEOUT_MS` 2 s): asked for each item of such a kind when the project opens, when its
  toolkit is loaded or switched on in the open project (`main/cardAsks.ts` holds those moments), after each build of the item ends (a cancel or a stop too) and at
  `host.items.cardChanged`, which a toolkit calls when what its line shows changes outside a build and which throws for
  a project not open, no such item, another toolkit's item and a kind with no `cardLine`. Asks of one item never
  overlap, and one waits at most. A throw, a slow answer or what is no string or null is no line, logged once for the
  toolkit and kind, no notice. The line is one line, cut to 60 with `…`, kept in memory by project and item, told to
  the window (`ItemState.cardLine`, `items.shown()`, which lists the items again and follows no build) only when it differs, and dropped at the toolkit's release, its
  switch off, the project's close and when the item leaves `molda.json`. The card draws it as a chip under its facts
  (`ui/map/ItemCard.tsx`), wrapping where it must; it sits with the facts, so far out it is not drawn. The card's picture is `BuildState.card`, the card of the
  newest good build (its path under `.molda/`), loaded over `molda-project://` by `ItemPicture`, before the kept scene
  picture and the toolkit's logo, each in turn where one fails to load.
- **Far out**, under `FAR_UNDER` (10/12), a card keeps its name, kind, light and picture and a tag its words and
  light, sized by `--zoom` so that no word is under 10 px. No box moves or changes size, so no wire does. The smallest
  word of a full card is 12 px (`SMALLEST_TEXT`): a smaller one on a card breaks the 10 px rule
  (`e2e/map.spec.ts`).
- The zoom is this computer's, `zoom` in the known project's entry of `config.json`, absent at 100 %
  (`shared/mapZoom.ts`). A project opens at it, never at "Fit all". The pan is not kept. The project's panel says it and
  puts it back to 100 %, which a board on show takes about its middle (`zoomedElsewhere` of `ui/map/view.ts`).
- In the page the cards come by column then down, then those joined to nothing, the ghost card, and the tags the same
  way, which is the order Tab takes. A card's handle and the "…" buttons of cards and tags are not in it: the `board.*`
  keys of making and joining (`boardKeys.ts`) do their work, each only where it means something: `board.new` with the
  focus on the board or a card, `board.link` and `board.rebuild` on a card alone (the one in focus), `board.menu` on a
  card or a tag and `board.words` on a tag; never in a field. Hover, or focus by the keys, lights by weight and in ink
  (`lighting.ts`), never by the accent.

## The Projects room, a new project and pictures

- A project is called by `molda.json`'s `name` (`shownName` of `shared/projectName.ts`: one line, cut at 64), and by
  its folder's where the file has none or cannot be read. Of the open project only its `ProjectBook` sets
  `ProjectInfo.name`, on the one object everyone holds, and `Opened.onRename` tells the window; of one that is not
  open, `main/nameIn.ts` reads it. "Rename" (the room and the project's panel, `main/rename.ts`) writes that key alone,
  through a book, and never renames the folder: the id, the known list and the agent's history hang on the path. It
  makes no `molda.json` for a project that is not open, nor while a folder's offer waits, either of which would end the
  offer. Two projects may share a name; the room shows the folder where the two differ.
- The room reads each known project from its folder without opening it (`main/brief/summary.ts`): only reads, no link
  followed, 2 s for a project and 8 at once. It reads `brief.json` and never `brief-state.json`. An answer given there
  goes the way every answer does, into a project that is not open too.
- Under a card, a long build of the project that goes on after it was left says its item, number and progress, with a
  Cancel (`builds:cancelAway`), and one that has ended since says how, until the project is opened again
  (`state/awayBuilds.ts`, "Builds").
- Each card whose folder is there has a menu (`ui/projects/ProjectMenu.tsx`: its "…", a right press, `projects.menu`):
  Rename, Show in folder, Archive or "Put back", Remove from list, and "Move to Trash…". Archive is `archived: true` on
  the known entry in `config.json` (`knownArchived` of `main/known.ts`), and nothing in the folder changes; an archived
  card is under the wall in "Archived (N)", folded at first, and opening it puts it back on the wall (`knownWith` drops
  the key). Remove from list is `projects:forget`, which asks nothing and touches no file. A card whose folder is gone
  has Forget alone. "Show in folder" and the Trash go through the test hook under test (`revealed`, `trashed`).
- A project starts one way, `createWith` (`main/project.ts`), behind "What are you making?". The words are the brief's
  first entry and the chat's first prompt, so that entry is marked told as it is sent (`BriefStore.asPrompt`). The
  toolkits that come with MOLDA and are ready start on (`shared/newProject.ts`); `DEVELOPMENT_TOOLKITS` there names
  those that start off whatever their readiness, and a toolkit whose manifest says `startsOff: true` (SDK 1.4) starts
  off too. "Open a folder" is the second way. Under test, `MOLDA_TEST_PARENT` answers the dialog for where the folder
  goes.
- `main/pictures.ts` keeps `<project>/.molda/pictures/` (ignored in git): `<item>.png` at 320x200 and `project.png`, the
  Assembly, at 480x300. The window takes them as it takes a `look`'s, with no selection and no marks (`bare`): after a
  good build, at most once a minute for a project, and the Assembly again as the project is left (`beforeLeave` of
  `opened.ts`, while it is still open, 3 s at most). The limit delays and loses nothing: every item built sooner is held
  and taken when the minute is over, or as the project is left, after the Assembly, in what is left of the 3 s. Only
  once the window says which view of the project it shows: a request sent before that is lost. A build that lands
  sooner waits for it. An item's picture is of `<item>/scene`, the 3D view every kind with `scene` or `build` has, but a
  kind that draws nothing (`PicturesDeps.draws`): no picture of its items, and no Assembly picture taken for one's build.
  Its card has the picture its build answers ("A build's card"). No item is called `project` (`RESERVED_IDS`),
  so `project.png` is no item's.

## The project's panel

What is set about the open project, under its name in the bar (`ui/ProjectPanel.tsx`): the name with "Rename", the
folder with "Show in folder", the toolkits, the zoom the Map opens at with "Back to 100 %", and "Close project". Neither
"Rename" nor "Close project" is in the bar.

- The name is a button, opened by a press or by `project.panel`, which is not heard while something is typed or chosen
  from a list, nor over another dialog. Escape and a press outside put it away, and the focus goes in and comes back to
  the name (`ui/dismiss.ts`). It is not modal, and stays up where the focus moves on.
- The bar draws the name and keeps a place after it (`state/projectPanel.ts`); `ProjectScreen`, which holds what the
  list of toolkits needs, draws the panel there, so it is the next stop after the name by Tab.
- "Rename" goes by the Projects room's rules (`useRenaming` of `ui/RenameProject.tsx`), and a name taken closes the
  panel. Specs open it with `projectPanel` and close the project with `closeProject` (`e2e/helpers.ts`).
- With a project open the bar's mark and "MOLDA" are one outlined button (`Home` of `ui/TitleBar.tsx`), which closes it
  as "Close project" does (`projects.close()`) and leads to Projects; its accessible name and title are
  `Close <name>, back to Projects`, and it is off while a project is opened or closed. With none they are no button.
  Its margin takes back its padding and line, so the letters stay put and the row of items keeps its room; on a Mac it
  does not reach left into the lights' room, and the letters stand 7 px to the right.

## The bar's row of items

- The row never scrolls (`ui/ProjectNav.tsx`). Brief, Map, Assembly and Export stay, then the items that fit in
  `molda.json`'s order, never by use; the rest are behind "N more". The item on show is always in the row, in the last
  place before the button where it would be past the edge, its id cut short if need be. Where fewer than three would
  fit, it is there alone. `ui/rowFit.ts` is the rule; `ui/useRowFit.ts` measures a ruler that draws every item unseen,
  with its words in `data-words`, so that no hidden text is found by a reader or a spec.
- The button has one dot, the worst way an item behind it stands (failed, building, waiting for you, off; none where
  all are well), said in its name.
- The picker (`ui/ItemPicker.tsx`, `pickerList.ts`) opens from the button and with `picker.open` anywhere in a
  project, but not while something is typed in a field that isn't its own, nor over another modal dialog. It has every
  item under the name and title it has in the row. Its rows are options of a listbox, which the field controls, in
  groups named by their headings, so a spec finds an item as a link in the row or as an option here. It opens over
  the title bar and is no-drag. The Map is where everything is seen at once.

## The chat column

- A new chat and a resume start on the model and effort last chosen: `agentModel` and `agentEffort` in `config.json`,
  this computer's and never a project's, absent while the person's own default stands (MOLDA then passes no `--model`
  or `--effort`). They are written when the person chooses in the chat's menus (`chat:setModel`, `chat:setEffort`, once
  the CLI took it) and in the two menus of the start screens (`ui/chat/StartChoice.tsx`, in `StartChat` and in
  "What are you making?"; `chat:choice`, `chat:setChoice`), which offer the kept model list (`models.json`). Whoever
  saves the config keeps these keys. `Sessions` reads them at each start (`kept`) and `startChoice`
  (`sessions/models.ts`) passes over a model the list no longer has, or an effort its model does not take, with a quiet
  note in the chat and never an error; what a start names itself wins.
- Its width is this computer's: `chatWidth` in `config.json`, absent while it is the default. `shared/chatWidth.ts` has
  the default (330 in a window of 1340 or less, 372 above), the least (300) and the greatest (720, and never so much
  that the open page has under 640). What is drawn is held to the window each time; what is kept is not changed by a
  narrow window. Whoever saves the config keeps the keys it does not set.
- The handle (`ui/chatResize.tsx`, on `ui/columnResize.tsx`) draws a drag once a frame. A move of the chat with the window as it was dispatches
  the window's `resize` event (`ui/chatMoved.ts`).
- An item page's own columns and its strip of builds are this computer's too (`shared/columns.ts`): `panelsWidth`,
  `foldedPanels`, `applies` and `openStrips` ("Builds") in `config.json`, each absent while it is the app's. The panels
  have a handle like the chat's, from 180 px
  to 480 and never so wide that the view has under 360; the one width is the Assembly's column's too, where there is no
  "Applies here" to leave room for; Compare's columns have none. A press on a panel's name folds it
  for every item of its kind (`<toolkit>/<kind>/<panel>`, the newest 200); it stays mounted and is told nothing.
  "Applies here" is a rail where the page has `FOLD_ROOM` or less beside the chat, unless the person pressed it the other
  way; a press that asks for what the room would do keeps nothing, so the room decides again.
- The head of the chat is drawn by `ui/chat/AgentMark.tsx`, which alone uses `assets/claude-code-mark.svg`
  (Anthropic's, `NOTICE`). With `MOLDA_AGENT_CMD` set it is the words, so under test a spec sets it to `''` to see the
  mark; no session starts then.

### The chat's pictures

- `main/sessions/pictureStore.ts` is the one writer of `<project>/.molda/chat/pictures/<sha256>.<png|jpg|webp>`
  (ignored in git with `chat/`): once for each hash, under `own.ts`'s rule, only bytes that begin as one of the three.
  One over 8 MiB is not kept. After each write the folder, which all the project's conversations share, is held to 200
  MiB: the oldest go first, never the one just written, and one kept again counts as new. The store takes bytes only.
  What the person pastes or drops is kept there too, before it is sent (below).
- **What the person sends.** A picture pasted or dropped into the box (`ui/chat/Composer.tsx`, `pictureIntake.ts`) is told
  by its first bytes (PNG, JPEG or WebP: anything else is refused in words, never sent as text), at most 8 to a message,
  and one over 8 MiB is refused. The window makes one smaller before the prompt goes when its long edge is over 2000 px or
  it is over 4 MiB (a PNG that will not fit is tried as a JPEG), and its thumbnail says "sent smaller"; one it cannot bring
  under is refused in words. The box's pictures are kept apart from its pane (`pictureBox.ts`), a session's hand-overs
  are taken in one at a time (so each counts those already there), and while one is under way the box says so and
  neither Enter nor "Send" sends; one that ends after the pane has gone still reaches the box. `Sessions.send` holds the prompt to the same rules (`shared/chatPicture.ts`), keeps the
  bytes it is about to send (`keepPicture`) and sends those very bytes, so what is sent is what is kept. The prompt is
  `[image blocks..., text]`, the shape Claude Code 2.1.334 took with `-p --input-format stream-json --output-format
  stream-json --verbose`. The `user` item and the log hold the hash, never the data; a resumed chat draws the pictures from
  the store, or says one is no longer kept. A refusal of main's, or a turn the CLI fails for its pictures, gives the text and
  the pictures back to the box.
- A tool's picture is on its item by `hash`, `bytes`, `mediaType` and size (`shared/chatPicture.ts`, which alone makes
  a path of them), never by a path and never with data. The window reads it through `molda-project://`.
- **The host never opens a file because an answer named it.** Of MOLDA's own tools it keeps what its MCP server is
  about to answer, under the id Claude Code puts on the call (`_meta["claudecode/toolUseId"]`, read in 2.1.332), which
  is the tool use's id in the stream; the answer waits for the files. Of any other tool, and of a call of MOLDA's that
  came with no id, only data the stream itself carries is kept. An item whose picture is being written (`keeping`) is
  not logged until it has been.
- The CLI's `[Image: source: …]` line is taken out of every tool result (`transcript.ts`), and no other line. Where it
  was all that came of a picture, the card says "A picture, not kept here"; a record whose file has gone says it is no
  longer kept.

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
