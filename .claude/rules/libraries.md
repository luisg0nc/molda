---
paths:
  - "host/src/main/library/**"
  - "host/src/main/ipc/library*.ts"
  - "host/src/main/mcp/libraryTool*.ts"
  - "host/src/shared/library*.ts"
  - "host/src/renderer/state/{library,composerInsert}*.ts"
  - "host/src/renderer/ui/shelf/libraries*.tsx"
  - "host/e2e/{library,tornoLibrary}.spec.ts"
---

## The libraries

What a toolkit brings, never what the person made (`LibraryDef`): `host.library.register` in `main/toolkits/mainHost.ts`
through `main/library/registry.ts` (at most 8 to a toolkit; `needs` held to the toolkit's optional checks, as a tool's,
when `activate` returns and at once after). `main/library/desk.ts` is what asks them, for the window
(`main/ipc/library.ts`) and for the agent's tool (`mcp/libraryTool.ts`: `library`, read-only, so in `mcp/readOnly.ts` and
a toolkit's sub-agent may be given it). A library is handed no project and writes nothing.

- A toolkit's code is never taken at its word. A search keeps the first 50 valid entries (an id once; the `more` it says
  and any it answered beyond 50 are counted into `more`), a line of 300 characters on one line, a name of 120, a heading
  of 60, and the entries of one heading together. A describe is cut to 4 KB of `words` and 2000 characters of `use`.
  The limits are 5 s (search) and 10 s (describe), `shared/library.ts`, in the Timeouts table.
- A library that cannot be used is not asked: its toolkit is not ready, or a check it `needs` fails (`cannotUse` of
  `mainHost.ts`, the words a refused tool call has). It is listed as not ready, with the reason, and `search` is not called.
- One search of the window's for a library is the newest: a newer one aborts the signal of the one before, which answers
  `replaced`. The agent's searches replace nothing, since its sub-agents share a session and each waits for its answer.
  The window numbers its own searches too (`state/library.ts`), so an older answer that arrives late is never drawn.
  An entry whose id holds a control character or a line separator is none (`rowOf`). A toolkit's release aborts what runs for it, and what it answers late is dropped:
  the library shows as not ready ("was unloaded while it searched").
- The window draws them in `ui/shelf/libraries.tsx`: each library is a place of its own, in the Shelf room and in the
  drawer over a project. It shows its search field and little else until something is typed or the person opens it, and
  is not searched before (`asked`). A chosen entry is described (`useDescribed`, once the choice has stood 200 ms): in
  its leaf, the room's pane or the drawer's.
- The room has no project and no chat, so "Use in <item>" is there only in the drawer: the leaf's row of actions has a
  button for each item of that toolkit, off until the entry is described. A press puts `useSentence` (`shared/library.ts`) in the chat's box
  through `composerInsert`, in the press, writes nothing, asks the toolkit nothing, and puts the drawer away, since it
  covers the box.
- An entry's picture is the library's `preview`, asked of `Previews` while it is on screen (`library:preview`), kept by the
  toolkit's id and version, the library's id and the entry's id.
