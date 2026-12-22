---
paths:
  - "host/src/main/builds/{answer,card,summaries}*.ts"
  - "host/src/shared/{legend,buildCause}*.ts"
  - "host/src/renderer/state/builds*.ts"
  - "host/src/renderer/ui/{BuildLine,BuildList,BuildRow,BuildStrip,SceneLegend}*.tsx"
  - "host/src/renderer/ui/{buildHistory,useBuildRows}*"
  - "host/src/renderer/ui/map/{Wires,ItemCard}*.tsx"
  - "host/src/renderer/toolkits/uiParts/builds*.ts"
  - "host/src/renderer/styles/item.css"
  - "host/e2e/{buildStrip,buildsUi,buildsWindow}.spec.ts"
---

## Builds

**A build's card** (`BuildAnswer.card`, `BuildRecord.card`, `builds/card.ts`). A picture a build answers for its item's
card on the Map: the whole path of a `.png` or `.svg` file (lower case) inside the build's folder, checked as a scene's
path is, after the build returns and before the record is kept (`cardProblem`; an `ok` answer only). Outside the folder
(a linked folder on the way too), not a plain file, a link, over `MAX_PREVIEW_IMAGE_BYTES` (1 MiB) or bytes that are not
the type the extension says (`pictureType`) fail the build, in words. The record keeps the path inside the folder, with
`/` (`isCardPath`: relative, no `..`, no empty part, `.png` or `.svg`). A card is no part of what a build reads: a
record's line with a bad one is read without it. "The Map" says where it is drawn.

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

**In a toolkit's UI.** Each state the window is told carries `standing`, what `host.builds.state` answers on the main
side (`Builds.forWindow`), so the queue tells of a change of what is on its way too. `UiHost.builds.on` reads that alone
(`toolkits/uiParts/builds.ts`). While the item's newest record is a failed one, what it answers says its number and
verdict (`failed`, SDK 1.4), a build on its way or not. A scene is given the builds its layers are told (`LayerBuilds`): the window's scenes the
newest good ones as they change, a side of Compare its side's, a picture's the newest good ones with no `subscribe`.
