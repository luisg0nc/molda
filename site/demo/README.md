# The demo project, and how the home page's model was made

`sim-panel/` is a MOLDA project: a printed box (`box`, torno), the button board inside it (`buttons`, pino), the clamp
arm that holds it (`arm`, torno) and a strength study of the arm (`arm-load`, limite). `molda.json` places them and
links the board to the box, and `.molda/brief.json` holds the first words and the link's requirement. Its files were
written by hand for the site.

It is a demonstration. The board isn't routed and nobody has made it. KiCad's own footprint for its USB-C socket is
0.0056 mm under pino's clearance from copper to a hole, which pino reports as four errors. The study's result is an
estimate, as every result for a printed part is.

## Making the model again

You need Linux, uv, KiCad 10 with its symbol, footprint and 3D model libraries, and CalculiX. A first run fetches the
toolkits' Python environments, about 1 GB. From the repository's root:

```sh
pnpm install
pnpm build
node site/demo/build.mjs     # MOLDA builds the project, in a hidden window
node site/demo/model.mjs     # the model, its stills and made.json, from those builds
pnpm test:site
```

`build.mjs` starts the built app as the end-to-end specs do (`MOLDA_TEST=1`, so no window shows), on a copy of the
project in `site/.demo-run/`, which git ignores. The app gets a home, a profile and a uv cache of its own in that
folder, runs no agent, and pino asks the network nothing (`PINO_PARTS_OFFLINE=1`). It makes each toolkit's environment
by pressing "Make it now", opens the project and waits for the builds. Delete the folder when you're done with it.

`model.mjs` reads each build's `.glb`, places it as `molda.json` says, thins the triangles with meshoptimizer (KiCad's
part models are far finer than a page needs) and keeps torno's own edges. It writes:

- `site/public/model/assembly.bin` and `assembly.json`, the model (`src/model/format.mjs` says its layout);
- `site/public/model/still-*.png`, the still pictures, drawn from the same triangles with no browser;
- `made.json`: the date, the tools' versions, the SHA-256 of each file of the demo, what MOLDA said of the link and
  the study, and where the home page's labels point.

The home page quotes the checks from `made.json`. `site/test/model.test.mjs` fails when a file of the demo changes and
the model isn't made again, when a check no longer passes, and when the model grows past 450 KB or a still past
120 KB.

A face's number belongs to one build. If `arm.py` or `box.py` changes what faces there are, look at the numbers in
`arm-load/study.json` and in the brief's check again.

## The car

`rc-car/` is a second MOLDA project, one that uses all four toolkits: a radio-controlled car at about 1:18, 250 mm
long. Its items are:

- `body` (torno): the printed shell, open at the bottom, and the floor that closes it, with four posts for the board.
  It stands 12 mm over the road. It has no wheels.
- `wing` (torno): a rear wing on two uprights, with a foot under each that is bolted to the body's rear deck. The
  section is an upside-down NACA 4412, nose down by 8 degrees, cut short so its trailing edge prints.
- `controller` (pino): the board inside the body. An ESP32-C3 module, a DRV8837 H-bridge for the motor, a 3.3 V
  regulator, and connectors for a 2S LiPo battery, the motor, the steering servo and a serial cable.
- `airflow` (tunel): the air round the body and the wing as they stand in the Assembly, at 15 m/s over a road that
  moves with the air, on the quick mesh.
- `wing-load` (limite): the wing's uprights, held at the feet and loaded on the wing's skin.

`molda.json` places them and links the board to the body, and `.molda/brief.json` holds the first words and three
requirements, each with a check that MOLDA runs: the board fits inside the body (the host's `fits-inside`), the
uprights hold their load with a factor of at least 2 (limite), and the wing pushes the tail down with at least 0.4 N
at 15 m/s (tunel). `made-car.json` says how each came out. In short: the board has 27.7 mm to spare, the uprights
hold with a factor of about 179, and the wing makes about 0.46 N of downforce for 0.08 N of drag. The whole car has
about 0.39 N of drag (a drag coefficient of 0.41) and 0.38 N of downforce, since the body alone lifts a little. The
flow study nearly settled on about 457,000 cells, and its last figures move by a few thousandths from one solve to the
next.

It is a demonstration, like the panel. The board isn't routed and nobody has made it. pino reports three warnings on
it: KiCad's library has no 3D model of the XT30 socket or of the DRV8837's package, and two power symbols' words overlap
on the schematic. Nobody has printed the body or the wing, and nothing holds the floor in the shell in the model.

The strength study's load is the flow study's force on the wing, taken 4 times, which is that force at 30 m/s, and
rounded up. A crash or a fall is not in it. Its result is an estimate, as every result for a printed part is.

What was not checked: the flow study ran on the quick mesh alone, and on one OpenFOAM version, v2512, in tunel's own
image. tunel's manual says a quick mesh is for comparing one design with another, and that its drag runs about 15
percent high on a body with sharp edges. The study ended nearly settled: over the last fifth of its 500 iterations the
drag moved by less than 0.1 percent, but two residuals stayed above tunel's limit for settled. The car has no wheels,
so their drag is not in it. A normal or fine mesh was not run.

### Making it again

You need Linux, uv, KiCad 10 with its libraries, CalculiX, and for the flow study either OpenFOAM (ESI's, v2406 or
newer) or Docker. The script runs tunel's engine in its container with Docker: the image is about 634 MB to download
and 2 GB on disk. From the repository's root:

```sh
pnpm install
pnpm build
node site/demo/build-car.mjs     # MOLDA builds the car, in a hidden window, and writes made-car.json
pnpm test:site
```

`build-car.mjs` starts the app as `build.mjs` does, from the same run folder, with a config of its own that puts
tunel's engine in its container. It presses "Make it now" for each environment and "Get the image" for tunel's image
when it is not there yet, opens a copy of the project, waits for every build and every check, and prints them. It
lets the app use 18 CPUs, so that the flow study solves with 16 processes and the computer stays usable. The flow
study takes about 4 minutes on 16 cores. `site/test/car.test.mjs` fails when a file of the project changes and the
project isn't built again, and when a build or a check no longer passes.

The link's check and the strength study name faces by tags (`body/floor/@top`, `wing/wing/@upper`, `@lower`,
`@foot_left`, `@foot_right`), which the models give, so a change to a model keeps them on their faces.

## Whose the pieces are

The box, the arm, the car's body and wing, and the two boards are the projects' own, under the repository's licence.
The 3D models of the boards' parts are from KiCad's 3D model library, under CC-BY-SA 4.0 with the library's exception,
which waives the share-alike terms for designs and the files made from them: https://www.kicad.org/libraries/license/
