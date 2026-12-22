---
paths:
  - "host/src/main/shelf/**"
  - "host/src/main/ipc/shelf*.ts"
  - "host/src/main/mcp/shelfTools*.ts"
  - "host/src/main/toolkits/hostParts/shelf*.ts"
  - "host/src/shared/{shelf,finderFiles}*.ts"
  - "host/e2e/{shelf,shelfAsk}.spec.ts"
---

## The shelf

What the person keeps to use again, across projects: `shelfDir()`, outside any project, `<entry id>/shelf.json` with
the entry's files in `files/`. `main/shelf/store.ts` is what the tools (`mcp/shelfTools.ts`) and the window ask, one
change at a time; `shelf/copy.ts` is the one code that writes the shelf or a copy. Its rules are `shared/shelf.ts`.

- A toolkit's shelf kind says what a folder is (`read`, asked of the staged copy, so of what the shelf will hold) and
  where a copy goes in an item (`place`).
- `shelf_put` takes a folder of an item, or with `from: 'project'` of the project's folder. A copy is plain files and
  folders, made beside its place under a hidden name and renamed. `.git`, `node_modules`, inner links and Finder's files
  (`.DS_Store`, `._*`: `shared/finderFiles.ts`, which whatever would take one for the person's change asks) are left out;
  a link that leads out refuses the whole, as do 64 MiB and 5000 files and folders.
- `shelf_use` writes `.shelf.json` (`entry`, `version`, `copiedAt`, `hash` of the files) beside the files, and replaces an
  older copy of the same entry whole. It refuses, in words, a copy whose files differ from the version it names (the
  `hash`; one with none is compared only when it names the shelf's version), unless the call has `replace`. Over any
  other folder or file it is refused. No link is followed on the way to it. Where a folder to be marked, or an entry,
  holds a file that is `.shelf.json` on some computer and is not (`noteIsFree`), the put or the use is refused.
- An entry is updated only from a copy of it (a folder whose `.shelf.json` names it, at the shelf's version) or by a put
  with `replaces: <version>`; any other put of a taken id is refused. Either way the person is asked in every mode, since
  the version that goes cannot be given back. The folder an update was put from gets a `.shelf.json` for the new version (`writeBeside`, which never
  writes over a link or a folder); other copies stay behind, and "Used in" says which.
- The drawer over a project puts a copy with the person's press, with no second question, but for a copy with changes
  of its own: that asks, and the yes names the version asked about (`shelf:use`'s `replace`), so a shelf that has
  another by then writes nothing. The Shelf room removes an
  entry (only a folder whose `shelf.json` names it, since the chosen folder may hold anything else) and changes the
  folder, which copies nothing.
- At most 500 entries. Under test `MOLDA_TEST_SHELF` answers the folder dialog.
- The room's "Used in" is `shelf/uses.ts`: the copies in the known projects, each read as the Projects room reads one (8
  at once, 2 s each, no link followed, nothing written). A copy is looked for where its kind's `place` puts it, so one
  that was moved is not found, and an entry with no kind loaded says nothing of use. It only lists.
- A kind's `line` is kept to 2000 characters (`MAX_SHELF_LINE_KEPT`), with its blank-line paragraphs and its `- `
  lines and every other run of whitespace one space (`keptLine` of `shared/shelf.ts`). A row of the window holds it to
  one line (`.shelf-row-line`); the chosen entry lays it out (`ui/shelf/prose.ts`, text only, no HTML or Markdown
  engine): the first paragraph, then the rest behind "Read all". The `shelf` tool's list says it as one line.
- The `shelf` tool lists at most 50 entries (`MOST_LISTED_SHELF`), those with a copy in the project first, then the
  best matches of its `query` (every word, in id or name before kind or toolkit before line) or the newest, then "N
  more, narrow the search"; 120 characters of each line, cut between words, and the whole of it for one `entry`.
- A put is one question: the tool's card, never one the agent asks first (no skill and no tool's words say to). The card
  of `shelf_put` and `shelf_use` says what a yes does by what the shelf holds (`ShelfStore.card`, given to `Sessions` as
  `cardOf`): a new entry; "replaces <id> v<n>", with the project's other items whose copy stays at it; or that a copy's
  changes are lost. Where edits are allowed, only a put of a new entry (`ShelfCard.newEntry`: where the shelf cannot
  say so, the person is asked) and a use without `replace: true` run with no question.
- An entry's picture is its toolkit's ("Previews"), and while there is none, or where there is none, its toolkit's logo in
  a small dashed mark, with no box; where none was made, "No picture was made of this one" is there for who hears the
  page.
