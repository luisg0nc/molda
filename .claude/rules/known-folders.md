---
paths:
  - "host/src/main/folders*.ts"
  - "host/src/main/ipc/folders*.ts"
  - "host/src/main/toolkits/hostParts/folders*.ts"
  - "host/src/renderer/state/folderOffer*.ts"
  - "host/src/renderer/ui/{FolderOffer,Brought}*.tsx"
  - "host/e2e/{folders,knownFolders}.spec.ts"
---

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
