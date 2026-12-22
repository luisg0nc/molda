---
paths:
  - "host/electron-builder.config.mjs"
  - "host/package.json"
  - "host/package*.test.ts"
  - "host/e2e-packaged/**"
  - "host/e2e/packaged.mac.spec.ts"
  - "host/build/**"
  - "host/src/main/{sandbox,macMenu}*.ts"
  - "scripts/{fetch-toolkits,fetch-uv,lock-entries,make-icns,outside-programs,package-gate}*"
  - "scripts/uv.json"
  - ".github/workflows/{ci,macos}.yml"
---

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
