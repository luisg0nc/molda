---
paths:
  - "host/src/main/brief/{store,files,desk,summary}*.ts"
  - "host/src/main/links*.ts"
  - "host/src/main/mcp/briefTools*.ts"
  - "host/src/shared/{brief,links}*.ts"
  - "host/e2e/{brief,briefBridge,milestone6}.spec.ts"
---

## The brief

A project's brief is a list of entries (your words, requirements, decisions, questions, references), each on the
project, an item or a link. A link says what one item does to another. The code is `host/src/main/brief/`,
`main/links.ts`, `main/mcp/briefTools.ts` and `shared/brief.ts`, `links.ts` and `linkChecks.ts`. The specs of the
whole are `host/e2e/milestone6.spec.ts` and `briefBridge.spec.ts`.

**Files.** `BriefStore` (`brief/store.ts`) is the one writer of the two JSON files, through `writeOwn`, one change at a
time for a project.

| Under `<project>/.molda/` | Holds | In git |
|---|---|---|
| `brief.json` | The entries, the next id's number and `seq` | Kept |
| `brief/files/` | The references' files, named by a hash of their bytes; one goes with the last entry that names it, by `sameFile`, and a new entry takes a name that is there | Kept |
| `brief-state.json` | What is derived: verdicts, and what the prompts have been told | Ignored (`ignored.ts`) |

- What a prompt has told of the person's entries is kept by entry id, each with a mark of what it then said and when
  (`told` in `brief-state.json`), never as one `seq`: a git merge brings entries whose `seq` is behind this clone's.
- No verdict is in `brief.json`. A `brief-state.json` that is missing or unreadable is no state, with no notice: every
  check reads `Not checked yet` and runs again.
- An entry `brief.json` holds that this MOLDA does not show is written back as it was, with why it is kept (`KeptWhy`:
  a newer kind, scope or check, a field that cannot be read, or an id an entry before it has, which a git merge can
  leave). `state()` counts them apart, `keptWords` words each case for the window and the `brief` tool, and each read of
  a file that has some sends one notice naming them. A file of a newer format is neither moved nor written: no entry shows,
  none changes, and the reason is said. A file that is not JSON, or of the wrong shape, is moved aside with a notice,
  and the next id is above every `E<n>` its text shows. A file changed outside since it was read is never written over:
  it is read as it now is, and the change is refused.
- Links are in `molda.json`, written through `ProjectBook` like the rest of it. Link ids and item ids are one space:
  no link has an item's id, no item a link's, and neither is one of `RESERVED_IDS` (`shared/ref.ts`). A link or an entry on
  something that has left the project is kept: the link's tag says which item is gone, and the Brief page lists such
  entries.
- A link is `{ id, a, b, says, by? }`, with `by` `person` or `agent` ("Who may change what"). One with no `by` is
  nobody's, as every link written before it is. A link with any other `by` is one `molda.json` cannot be read whole
  with: it is left out, and the file is never written over.

**Who may change what** is held in `BriefStore` (`mayChange`) and `Links`, never in a tool or the window. The window's
calls are the person's whatever they say of themselves (`brief/desk.ts`). No id, author, time, prompt or verdict is
taken from the window or a tool's arguments.

- The person edits their own entries only. They may remove any, and "Make it yours" (`adopt`) turns one of Claude's
  into theirs, keeping who wrote it first, but never a question: that is Claude's, and the person answers, moves or
  removes it (`mayChange`). No card offers it on one, and `entry.adopt` does nothing there. A question of the person's
  in a `brief.json`, taken over before or brought over with a folder, stays theirs.
- Claude changes and removes its own only, never one the person took over, and does not reword a question that has its
  answer. Its last 6 wordings are kept (`MAX_WAS`).
- Anyone answers an open question, and the first answer wins. The person moves a question to another scope, and one
  of Claude's stays Claude's (no tool of the agent's moves one).
- A reference with a file is the person's, and a question is Claude's. A link check goes on a link's requirement and
  names a ref of each of its two items; a toolkit's check goes on an item's.
- A link is its maker's: `Links` sets `by` from who calls (the window is the person, a tool is the agent), never from
  an argument. New words make it their writer's, so the person's edit of Claude's link, or of nobody's, makes it
  theirs; the words it has are no edit. Claude says anew and removes its own and nobody's, never the person's
  (`keptFrom` of `links.ts`, which `ItemRemoval` asks too: `item_remove` is refused while one of the item's links is
  the person's). A link's `a` and `b` never change: between other items it is another link. Neither the tag nor the
  Brief page says whose a link is.
- The person removes a link with all its entries, after the window says how many. Claude's removal takes its own with
  it, and is refused for a link of the person's, while they have an entry on it, while an entry that cannot be read
  names it, or while the brief cannot be read whole.
