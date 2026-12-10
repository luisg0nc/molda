# The demo projects, and how the home page's model was made

Two MOLDA projects are here. The home page draws the car, `rc-car/`, in its first part: the model that flies together
and comes apart as you scroll, with a chapter for each toolkit. "How it works" on the same page plays the panel,
`sim-panel/`, and the part-and-board quickstart builds it step by step. Their files were written by hand for the site.

## The car

`rc-car/` uses all four toolkits: a radio-controlled car at about 1:18, 250 mm long. Its items are:

- `body` (torno): the printed shell, open at the bottom, and the floor that closes it, with four posts for the board.
  It stands 12 mm over the road. It has no wheels.
- `wing` (torno): a rear wing on two uprights, with a foot under each that is bolted to the body's rear deck. The
  section is an upside-down NACA 4412, nose down by 8 degrees, cut short so its trailing edge prints.
- `controller` (pino): the board inside the body. An ESP32-C3 module, a DRV8837 H-bridge for the motor, a 3.3 V
  regulator, and connectors for a 2S LiPo battery, the motor, the steering servo and a serial cable.
- `airflow` (tunel): the air round the body and the wing as they stand in the Assembly, at 15 m/s over a road that
  moves with the air, on the quick mesh.
- `wing-load` (limite): the wing lifted by a hand, held at its feet.

`molda.json` places them and links the board to the body, and `.molda/brief.json` holds the first words and three
requirements, each with a check that MOLDA runs: the board fits inside the body (the host's `fits-inside`), the wing
holds the car when a hand lifts it by the wing with a factor of at least 2 (limite), and the wing pushes the tail down
with at least 0.4 N at 15 m/s (tunel). `made-car.json` says how each came out. In short: the board has 27.7 mm to
spare, the wing holds with a factor of 15.9, and it makes about 0.46 N of downforce for 0.08 N of drag. The whole car
has about 0.39 N of drag (a drag coefficient of 0.41) and 0.38 N of downforce, since the body alone lifts a little.
The flow study nearly settled on about 457,000 cells, and its last figures move by a few thousandths from one solve to
the next.

The strength study's load is a hand that lifts the car by its wing, with the fingers under it: 18 N up on the wing's
underside. That is the car's weight, taken as 600 g with its battery, times 3 for a quick lift or a shake. The shell,
the floor and the wing are 181 cm3 of PETG, about 200 g as printed, and a 2S LiPo is about 80 g; the motor, the servo,
the board, the wheels and the gears are assumed to make up the rest. The air's load on the wing, about 0.5 N in the
flow study, is far under it, so the study leaves it out. The layers pull apart most where an upright meets the wing. A
crash or a fall is not in it, and its result is an estimate, as every result for a printed part is.

It is a demonstration. The board isn't routed and nobody has made it. pino reports three warnings on it: KiCad's
library has no 3D model of the XT30 socket or of the DRV8837's package, and two power symbols' words overlap on the
schematic. Nobody has printed the body or the wing, and nothing holds the floor in the shell in the model.

What was not checked: the flow study ran on the quick mesh alone, and on one OpenFOAM version, v2512, in tunel's own
image. tunel's manual says a quick mesh is for comparing one design with another, and that its drag runs about 15
percent high on a body with sharp edges. The study ended nearly settled: it went through all its 500 iterations, and
over the last fifth of them the drag moved by about half a percent. The manual says that is how a study of air round a
body usually ends, since the wake behind it never quite stops moving. The car has no wheels, so their drag is not in
it. A normal or fine mesh was not run.

### Making the car and the home page's model again

You need Linux, uv, KiCad 10 with its libraries, CalculiX, and for the flow study either OpenFOAM (ESI's, v2406 or
newer) or Docker. The script runs tunel's engine in its container with Docker: the image is about 634 MB to download
and 2 GB on disk. A first run also fetches the other toolkits' Python environments, about 1 GB. From the repository's
root:

```sh
pnpm install
pnpm build
node site/demo/build-car.mjs     # MOLDA builds the car, in a hidden window, and writes made-car.json
node site/demo/model.mjs         # the model, its stills and the model part of made-car.json, from those builds
pnpm test:site
```

`build-car.mjs` starts the built app as the end-to-end specs do (`MOLDA_TEST=1`, so no window shows), on a copy of the
project in `site/.demo-run/`, which git ignores. The app gets a home, a profile and a uv cache of its own in that
folder, runs no agent, and pino asks the network nothing (`PINO_PARTS_OFFLINE=1`). Its config puts tunel's engine in
its container. It presses "Make it now" for each environment and "Get the image" for tunel's image when it is not
there yet, opens the project, waits for every build and every check, and prints them. It lets the app use 18 CPUs, so
that the flow study solves with 16 processes and the computer stays usable. The flow study takes about 4 to 6 minutes
on 16 cores. Delete the run folder when you're done with it.

`model.mjs` reads the builds that `made-car.json` names, from the run folder, and places each as `molda.json` says. It
thins the triangles with meshoptimizer (KiCad's part models and tunel's skin are far finer than a page needs), keeps
torno's own edges, and keeps 36 of tunel's flow lines that pass close to the car, cut a little ahead of the nose and
behind the tail. For each point of a line it keeps when the air gets there, from the speed tunel coloured the line by,
so that the page can draw the lines in and move their dashes at the air's own pace. It writes:

- `site/public/model/assembly.bin` and `assembly.json`, the model (`src/model/format.mjs` says its layout);
- `site/public/model/still-*.png`, the still pictures, drawn from the same triangles with no browser;
- `model` in `made-car.json`: the builds it was made from, the model's size and hash, where the home page's labels
  point, and the two legends' ramps and ranges.

The home page quotes its checks and numbers from `made-car.json`. `site/test/car.test.mjs` fails when a file of the
project changes and the project isn't built again, and when a build or a check no longer passes.
`site/test/model.test.mjs` fails when the model was not made from the builds `made-car.json` names, and when the model
grows past 450 KB or a still past 120 KB.

The link's check and the strength study name faces by tags (`body/floor/@top`, `wing/wing/@lower`, `@foot_left`,
`@foot_right`), which the models give, so a change to a model keeps them on their faces.

## The panel

`sim-panel/` is a printed box (`box`, torno), the button board inside it (`buttons`, pino), the clamp arm that holds it
(`arm`, torno) and a strength study of the arm (`arm-load`, limite). `molda.json` places them and links the board to
the box, and `.molda/brief.json` holds the first words and the link's requirement.

It is a demonstration too. The board isn't routed and nobody has made it. KiCad's own footprint for its USB-C socket
is 0.0056 mm under pino's clearance from copper to a hole, which pino reports as four errors. The study's result is an
estimate, as every result for a printed part is.

### Making it again

You need Linux, uv, KiCad 10 with its symbol, footprint and 3D model libraries, and CalculiX. From the repository's
root, after `pnpm install` and `pnpm build`:

```sh
node site/demo/build.mjs     # MOLDA builds the panel, in a hidden window, and writes made.json
pnpm test:site
```

`build.mjs` runs the app as `build-car.mjs` does, from the same run folder. It writes `made.json`: the date, the tools'
versions, the SHA-256 of each file of the project, and what MOLDA said of the link. "How it works" and the quickstart
quote the link from it, and `site/test/panel.test.mjs` fails when a file of the project changes and it isn't built
again.

## Whose the pieces are

The box, the arm, the car's body and wing, and the two boards are the projects' own, under the repository's licence.
The 3D models of the boards' parts are from KiCad's 3D model library, under CC-BY-SA 4.0 with the library's exception,
which waives the share-alike terms for designs and the files made from them: https://www.kicad.org/libraries/license/
