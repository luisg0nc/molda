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

## Whose the pieces are

The box, the arm and the board are the project's own, under the repository's licence. The 3D models of the board's
parts are from KiCad's 3D model library, under CC-BY-SA 4.0 with the library's exception, which waives the
share-alike terms for designs and the files made from them: https://www.kicad.org/libraries/license/
