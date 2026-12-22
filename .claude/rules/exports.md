---
paths:
  - "host/src/main/exports/**"
  - "host/src/main/ipc/exports*.ts"
  - "host/src/main/mcp/exportTools*.ts"
  - "host/src/main/toolkits/hostParts/exports*.ts"
  - "host/src/shared/{exports,fileNames}*.ts"
  - "host/src/renderer/state/exports*.ts"
  - "host/src/renderer/ui/{Export,exportKeys}*"
  - "host/src/renderer/styles/export.css"
  - "host/e2e/exports.spec.ts"
---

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
