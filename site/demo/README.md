# The demo projects, and how the home page's model was made

Two MOLDA projects are here. The home page draws the car, `rc-car/`, in its first part: the model that flies together
and comes apart as you scroll, with a chapter for each toolkit. "How it works" on the same page plays the panel,
`sim-panel/`, and the part-and-board quickstart builds it step by step. Their files were written by hand for the site.

## The car

`rc-car/` uses all four toolkits: a radio-controlled buggy at about 1:18, 225 mm long. Its items are:

- `body` (torno): the printed shell, lofted from a tub and a cab, with wheel arches, a scoop, side vents, a hole for the
  antenna's mast and two flats on its tail for the wing's feet. It is open at the bottom and sits over the chassis.
- `wing` (torno): a rear wing on two uprights, with an end plate at each tip and a foot under each upright that is
  bolted to a flat on the shell's tail. The section is an upside-down NACA 4412, nose down by 8 degrees, cut short so
  its trailing edge prints.
- `chassis` (torno): the printed plate with its bulkheads, shock towers, bumpers and gearbox case in one piece, posts
  for the three boards, a holder for the mast, and four printed A-arms. The battery, the motor, the steering servo,
  the four shocks and the antenna's tube are drawn on it as bought parts (torno's references): they stand where the
  chassis holds them, are drawn grey and are never printed. They are no items of their own, since nothing is designed
  of them here and only the chassis says where they go.
- `wheels` (torno): four printed wheels, each a tyre with 18 lugs and its rim in one piece, 54 mm across and 24 mm
  wide.
- `controller` (pino): the main board, on the chassis's deck. An ESP32-C3 module, a DRV8837 H-bridge for the motor, a
  3.3 V regulator, and connectors for a 2S LiPo battery, the motor, the steering servo, a serial cable, the radio and
  the lights.
- `radio` (pino): a small board beside it with an ESP32-C3-WROOM-02U, the module with a U.FL socket for an outside
  antenna, its power filter, a reset pull-up, a status LED and the connector to the controller. Its antenna runs up
  the mast.
- `lights` (pino): a light bar on the front bumper, two white 3 mm LEDs switched by a small MOSFET from the controller.
- `airflow` (tunel): the air round the shell, the wing and the wheels as they stand in the Assembly, at 15 m/s over a
  road that moves with the air, on the quick mesh.
- `wing-load` (limite): the wing lifted by a hand, held at its feet.

`molda.json` places them and links each board to the chassis and the chassis to the shell. `.molda/brief.json` holds
the first words and six requirements, each with a check that MOLDA runs. `made-car.json` says how each came out:

- the controller fits on the chassis's deck with at least 3 mm to spare (`fits-inside`): 5.00 mm;
- the radio fits on the deck with at least 3 mm to spare: 3.00 mm;
- the light bar fits on the front bumper with at least 1 mm to spare: 2.00 mm;
- the antenna's mast lines up with the hole in the shell within 0.5 mm (`lines-up`): 0.00 mm;
- the wing holds the car when a hand lifts it by the wing, with a factor of at least 2 (limite): 13.1;
- at 15 m/s the wing pushes the tail down with at least 0.4 N (tunel): 0.508 N.

The whole car has 0.732 N of drag (a drag coefficient of 0.71) and 0.408 N of downforce, since the shell alone lifts
0.113 N. Of the drag, 0.384 N is the wheels', 0.213 N the shell's and 0.134 N the wing's. The flow study nearly
settled on 513,527 cells.

The strength study's load is a hand that lifts the car by its wing, with the fingers under it: 15 N up on the wing's
underside. That is the car's weight, taken as 500 g, times 3 for a quick lift or a shake. The shell, the chassis, the
arms, the wheels and the wing are about 360 cm3 of PETG, about 300 g as printed; a 2S 1000 mAh LiPo is about 60 g, the
motor about 50 g, and the servo, the shocks, the boards, the wires and the screws about 90 g. That makes 14.7 N,
rounded up. The air's load on the wing, about 0.5 N in the flow study, is far under it, so the study leaves it out.
The layers pull apart most where an upright meets the wing. A crash or a fall is not in it, and its result is an
estimate, as every result for a printed part is.

It is a demonstration. The boards aren't routed and nobody has made them, the car or any of its parts. pino reports
three warnings on the controller: KiCad's library has no 3D model of the XT30 socket or of the DRV8837's package, and
two power symbols' words overlap on the schematic. The bought parts are simple bodies of their makers' usual sizes,
not their makers' models. Nothing in the model holds the shell to the chassis, and the gearbox case has no gears in
it.

What was not checked: the flow study ran on the quick mesh alone, and on one OpenFOAM version, v2512, in tunel's own
image. tunel's manual says a quick mesh is for comparing one design with another, and that its drag runs about 15
percent high on a body with sharp edges. The study ended nearly settled: it went through all its 500 iterations, and
over the last fifth of them the drag moved by about 0.1 percent. The wheels stand still on the moving road, where a
real car's wheels turn, so their drag is not that of a car driving. The chassis, the boards and the bought parts under the
shell are left out of the study. A normal or fine mesh was not run.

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

The link checks and the strength study name faces by tags (`chassis/plate/@deck`, `@bumper` and `@mast`,
`body/shell/@mast`, `wing/wing/@lower`, `@foot_left`, `@foot_right`), which the models give, so a change to a model
keeps them on their faces.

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

The box, the arm, the car's parts and the four boards are the projects' own, under the repository's licence.
The 3D models of the boards' parts are from KiCad's 3D model library, under CC-BY-SA 4.0 with the library's exception,
which waives the share-alike terms for designs and the files made from them: https://www.kicad.org/libraries/license/
