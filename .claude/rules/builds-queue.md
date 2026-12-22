---
paths:
  - "host/src/main/builds/{cause,followed,history,hold,index,lookWatch,outs,queue,records,sources,summaries,watch}*.ts"
  - "host/src/main/toolkits/asker*.ts"
  - "host/src/main/sessions/writes*.ts"
  - "host/src/shared/{builds,buildCause}*.ts"
  - "host/e2e/{builds,buildCause,builtWith}*.spec.ts"
---

## Builds

`host/src/main/builds/` watches the items whose kind builds, runs one build at a time for each, and holds a turn for
them (`hold.ts`). The watcher (`watch.ts`) is chokidar's, but on macOS `lookWatch.ts`'s: there Node has one stream of
the system's for all its folder watches, which any watch that starts or stops replaces, dropping what it had not told.
So macOS gets one recursive watch of the project, whose events only ask for a look: at the folder an event is in, or
at all for an event that names nothing or the root, for a new rule of what is watched, and once a minute after the last
such look, since Node passes on no word of a dropped event. A look over 1 s is logged, once. A second `fs.watch` of a
folder in main would bring the loss back, made good by a later event in that folder or the next look at all.
`docs/toolkits.md` says what a toolkit sees of it. A cancelled build takes no number and leaves no
record. The host writes three things for builds, all held to `own.ts`'s rule, which follows no link:

- **`<project>/.molda/builds/<item id>.jsonl`** (`records.ts`): one record to a line, oldest first, the newest 500
  (`MOST_RECORDS`) and the newest `ok` one beside them when it is older. A file is read once and held; after that this
  run is what writes it, whole, one write at a time for an item. A record is known in memory before its file is
  written, and a quit waits for the writes. A file that cannot be read (a link, or no plain file), or one behind a
  linked folder, is not written over.
- **`<project>/.molda/history/files/<first 2 of the hash>/<sha256>`** (`history.ts`): each source of a build, once,
  written only when absent, before the kind's `build` is called. `sources.ts` says which files are sources and which
  are left out (over 256 MiB, past the first 2000, a link out, unreadable). One over 2 MiB is hashed and not stored.
  Nothing is taken out of the history. A file
  that cannot be stored is listed in the record's `skipped` and does not stop the build.
- **`<project>/.molda/<toolkit id>/builds/<item id>/<number>/`** (`outs.ts`): a build's folder, made empty before the
  kind's `build` and deleted when the build leaves no record. The folders of the records past the newest 5
  (`NEWEST_FOLDERS_KEPT`) are deleted after each record, but the newest `ok` one's, and never while refs of the item are
  being carried from them (`main/carry.ts`, after each good record). A record's `kept` is asked of the
  disk when it is read; the line in the file names the toolkit whose folder it was (`folder`). One goes by being
  renamed to `.gone-*` at once and emptied after. The sources are hashed again when `build` returns: a difference is a
  cancel. A scene file outside the build's folder fails the build, as does `data` over 64 KB. A `diff` may write into the
  folder of its `to` build, and two may run on one pair at once (the window's and the agent's).

**The toolkit's version** (`version` on a record's line, beside `folder`; no field of `BuildRecord`) is the loaded
manifest's as the build began. Only a source builds an item again, never a newer toolkit. Where the newest good
record's line says another version than the loaded one, `BuildState.builtWith` names it, and the item's card on the Map
and the head of its page say so, each with a Rebuild (`ui/BuildLine.tsx`). A line with no version says nothing. A
toolkit has to raise its version for this to show.

**A build's cause** (`BuildRecord.cause`, `changed`; `cause.ts`). The host writes both and takes neither from a tool,
the window or a build's answer; a toolkit's `note` is its only say, cut to one line of 200. A queue holds the cause of
the newest change since its last build began; a fault the host records is `reads`, and a build that read what a Go back
or a change in a panel wrote is `person` whatever the watcher heard after (`BuildRecords.wentBack`, `personWrote`). A
source is the agent's only when a `Write` or `Edit` of its own
named it (`ClaudeWrites.named`, narrower than `by`: no command and no other server's tool) and no other turn runs.
Who calls `builds.request` is `toolkits/asker.ts`'s (`AsyncLocalStorage`): `asking` marks a tool's run (`mainHost.ts`)
and a UI handler (`uiCalls.ts`), with the toolkit whose UI called and whether the window made the call in the person's
press (`pressed`, `pressedIn`), and the mark ends with the call, so what a call leaves behind is `toolkit`. What
starts when a held-back folder is let go (`Turns.holdBack`, and the request after `personWrites`) runs `unmarked`, so a
build a press's write freed carries no press. A new way
into a toolkit on somebody's behalf has to be marked there. The turn is kept as the prompt's id alone.

**Turns** (`queue.ts`, `Turns`). A kind's `atOnce` caps its items' turns, counted by toolkit and kind over all projects.
A build and a `host.builds.hold` each take one; a cancelled build keeps its until `build` returns, and a long build that
goes on in a project that was left keeps its until it ends. A build that waits behind one of those says so
(`BuildState.waitsAway`, `waitsAwayWords`: "waits for solve, still building in lamp"). What waits starts in the order it
joined the line, and a change sends a waiting build to its back. A kind's `forget` is called once its
item's build has ended, and nothing starts in that folder until it returns or is given up on.
