---
paths:
  - "host/src/main/builds/{reads,sources,watch,queue}*.ts"
  - "host/src/main/{frame,items}*.ts"
  - "host/src/shared/place*.ts"
  - "host/src/renderer/state/assemblySwitches*.ts"
  - "host/e2e/{sharedSources,frame,limite,tunel}.spec.ts"
---

## Builds

**Shared files** (`KindDef.shared`, `BuildContext.shared`, `BuildRecord.shared` and `changedShared`). Files of the
project's folder that every item of a kind is built from. `readSources` takes a `SharedRead` (`root`, the globs and the
folders of all the project's items, which `Builds` has from `Items.all`) and reads them after the item's own, by their
paths from the project's folder in a map apart, so a path never means two things and no old line changes meaning. They
never match inside an item's folder, under `exports/` or under a name that `ignoredName` passes over, `.molda` too; a
shared file is a regular file: a symbolic link a glob matches is no shared file, wherever it leads, and is listed in
`skipped`. An entry of `skipped` for a shared file says `shared: true` (one with none is a source's), since one string
may be a path of both: whoever looks a path up there goes by it. They are hashed with each build, kept in the history under
the same limits and counted in the same 2000 files. The watcher (`watch.ts`) tells a change to one as a change to every
item whose kind matches it, each with its own settle timer, and watches the rest of the project's folder only while a
kind shares anything. `queue.ts` sees a shared file that differs when a build returns as a source that moved, and
`builds.current` and the look when a project opens (`needsBuild`) compare both maps; a record with no `shared` is read
as an empty map, so a kind that begins to share files is built once. A shared file that a `Write` or `Edit` of the
agent's own named is the agent's cause, by its whole path as a source is. `changedShared` is left out when none differs,
and `changedMore` counts what is past the first 50 of both lists. **Go back writes no shared file**: its plan
(`GoBackPlan.shared`) lists the ones that differ from the build's and says they stay, and `WentBack.shared` makes the
build after it say no `backTo` while they are not as that build had them. A 1.y may offer to restore them.

**Reads** (`reads.ts`, `KindDef.reads`). `ReadsGraph` holds what each item's kind last said it reads; the queue asks
again after a change of the item's sources, and every reader is asked at each change of the items. A due build of a
reader meets a gate, in this order. A fault of its own (`reads` threw or was slow, an item not in the project or of a
kind that does not build, a circle) is a failed record the host makes: a number, no folder, one problem with the code
`reads`, and none of the kind's `atOnce` turns. A cause outside it leaves it blocked: no record, and not `underWay`, so
no hold waits for it; it stays in the line and starts when the cause goes. While an item it reads is under way, it
waits and takes no turn. A good build of an item builds its readers again and cancels theirs that run. A folder that was
handed to a running build is not pruned until that build returns (`holdOut` in `outs.ts`). While a reader's build is on
its way or runs, nor are the folders its newest record, its newest good one and its last run were handed (`holdPast`
in `queue.ts`): limite's refs carry from there.

**A reader that waits** (`Reads.onChange: 'wait'`, SDK 1.1; `ReadsGraph.waits`). A good build of what it reads builds
it not and cancels nothing of it (`readAgain` passes it over): its running build ends on what it was handed. It is built
for its own sources, a request (the person's Rebuild too) and its first build; `lookReader` at an open builds it only
when its own sources need it, but for a record that is a fault of the host's. `BuildState.behind` (the window's and the
SDK's, from `Builds.behind`) names what it reads whose newest good build is newer than its newest good build read, then
what it reads now that that build did not read and that has a good build, and the Map's card and the item's head say
"Out of date: … built since." with a Rebuild (`ui/BuildLine.tsx`, beside `builtWith`). `holdPast` holds nothing of it
between its builds, so the folders it read may be pruned by its next one: such a kind keeps what it needs of them in its
own build's folder (the SDK's doc and the guide say so). A move is no build: a kind that cares compares frames itself.
Another `onChange` is a fault of its own.

**Placed with** (`Reads.placedWith`, which `Items` is handed as `placedWith`, from the reads graph; `Builds` says when
it would answer another, and main then calls `Items.changed` and the checks). Such an item has no place of its own.
Every reader of a place asks `standingFrame` (`main/frame.ts`), which follows to the end of the chain (`standsOn`),
never `molda.json`; `Items.place` refuses a follower, and it is never listed as not placed. The window is told
`ItemState.placedWith`. Every placed item has a switch in the Assembly's list of parts
(`state/assemblySwitches.ts`, for the run), with "only" and "Show all"; a follower's and a reference's begin off and every other's on (`drawnInAssembly` and `assemblyOf` of
`shared/place.ts`, which pictures use too, a `bare` one with no switches). A show of a ref there turns its item's switch
on (`state/nav.ts`). A picture's answer names the followers in it and the other items the person switched off, which
`look` says and its stale line goes by. Where its content `covers`, the other's content alone is not drawn or picked (`SceneItems.cover`, `Drawn.covered`;
`hiddenWhole` of `shared/controls.ts`), and its layers and marks stay; hidden whole or switched off, the other's is
drawn again. Else the follower's materials have a depth offset, and the highlight goes one step past it.
