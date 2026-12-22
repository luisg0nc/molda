---
paths:
  - "host/src/main/{goBack,sourceEdit,own}*.ts"
  - "host/src/main/ipc/goBack*.ts"
  - "host/src/main/builds/history*.ts"
  - "host/src/main/toolkits/hostParts/items*.ts"
  - "host/src/renderer/ui/GoBack*.tsx"
  - "host/e2e/{goBack,sourceEdit}.spec.ts"
---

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
