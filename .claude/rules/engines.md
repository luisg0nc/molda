---
paths:
  - "host/src/main/toolkits/{engine,container}*.ts"
  - "sdk/src/containerChecks*.ts"
  - "scripts/fetch-uv*"
  - "scripts/uv.json"
  - "host/test/fake-container.mjs"
  - "host/e2e/engineContainer.spec.ts"
---

## Jobs, Compare and engines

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
