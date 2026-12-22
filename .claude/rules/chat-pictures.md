---
paths:
  - "host/src/main/sessions/{pictureStore,transcript,manager}*.ts"
  - "host/src/shared/chatPicture*.ts"
  - "host/src/renderer/ui/chat/{Composer,ToolPictures,pictureBox,pictureIntake}*"
  - "host/e2e/{chatPaste,chatPictures}.spec.ts"
---

## The chat column

### The chat's pictures

- `main/sessions/pictureStore.ts` is the one writer of `<project>/.molda/chat/pictures/<sha256>.<png|jpg|webp>`
  (ignored in git with `chat/`): once for each hash, under `own.ts`'s rule, only bytes that begin as one of the three.
  One over 8 MiB is not kept. After each write the folder, which all the project's conversations share, is held to 200
  MiB: the oldest go first, never the one just written, and one kept again counts as new. The store takes bytes only.
  What the person pastes or drops is kept there too, before it is sent (below).
- **What the person sends.** A picture pasted or dropped into the box (`ui/chat/Composer.tsx`, `pictureIntake.ts`) is told
  by its first bytes (PNG, JPEG or WebP: anything else is refused in words, never sent as text), at most 8 to a message,
  and one over 8 MiB is refused. The window makes one smaller before the prompt goes when its long edge is over 2000 px or
  it is over 4 MiB (a PNG that will not fit is tried as a JPEG), and its thumbnail says "sent smaller"; one it cannot bring
  under is refused in words. The box's pictures are kept apart from its pane (`pictureBox.ts`), a session's hand-overs
  are taken in one at a time (so each counts those already there), and while one is under way the box says so and
  neither Enter nor "Send" sends; one that ends after the pane has gone still reaches the box. `Sessions.send` holds the prompt to the same rules (`shared/chatPicture.ts`), keeps the
  bytes it is about to send (`keepPicture`) and sends those very bytes, so what is sent is what is kept. The prompt is
  `[image blocks..., text]`, the shape Claude Code 2.1.334 took with `-p --input-format stream-json --output-format
  stream-json --verbose`. The `user` item and the log hold the hash, never the data; a resumed chat draws the pictures from
  the store, or says one is no longer kept. A refusal of main's, or a turn the CLI fails for its pictures, gives the text and
  the pictures back to the box.
- A tool's picture is on its item by `hash`, `bytes`, `mediaType` and size (`shared/chatPicture.ts`, which alone makes
  a path of them), never by a path and never with data. The window reads it through `molda-project://`.
- **The host never opens a file because an answer named it.** Of MOLDA's own tools it keeps what its MCP server is
  about to answer, under the id Claude Code puts on the call (`_meta["claudecode/toolUseId"]`, read in 2.1.332), which
  is the tool use's id in the stream; the answer waits for the files. Of any other tool, and of a call of MOLDA's that
  came with no id, only data the stream itself carries is kept. An item whose picture is being written (`keeping`) is
  not logged until it has been.
- The CLI's `[Image: source: …]` line is taken out of every tool result (`transcript.ts`), and no other line. Where it
  was all that came of a picture, the card says "A picture, not kept here"; a record whose file has gone says it is no
  longer kept.
