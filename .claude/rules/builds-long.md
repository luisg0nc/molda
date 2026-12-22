---
paths:
  - "host/src/main/builds/{progress,queue,index,lost,openAsk,records}*.ts"
  - "host/src/main/{opened,quit,window}*.ts"
  - "host/src/renderer/state/{awayBuilds,leaveAsk}*.ts"
  - "host/src/renderer/ui/LeaveAsk*.tsx"
  - "host/src/renderer/ui/projects/ProjectTag*.tsx"
  - "host/e2e/{longBuilds,quit}.spec.ts"
---

## Builds

**Long builds** (`KindDef.long`) and **progress** (`progress.ts`). `BuildProgress` holds the newest line of each
running build in memory and tells of an item at most 4 times a second; the queue passes on `ctx.progress` of the live run
alone, and forgets the line when the run ends or is aborted. At `HOLD_WAIT_MS` a Stop lets go when every build still
running is long, and still says what had failed. The long ones it let go on are owed: one that fails holds the next Stop
that looks, whichever turn started it (`SessionBuilds`). The next prompt and `builds` name one still running, with its
progress, and say that `build_wait` may be called again to keep waiting (120 s at most each time). The person's Cancel (`Builds.cancel`, long builds only; no tool
does it) aborts as a change does, and `open` then does nothing for that item until `change` (a source, a request, a new
build of what it reads) or its kind is followed anew; the next prompt says it was cancelled. It is not kept across runs.
A build has `BUILD_TIMEOUT_MS` (10 min), or a long kind's `limitMinutes` (SDK 1.1, a whole number from 10 to 720;
`registerKind` refuses it without `long`), as `limitOf` of `queue.ts` says, and its failure's words say those minutes.

**A long build goes on after its project is left** (`Builds.leave`, which a close and an open of another folder call;
`stop` is the quit's, and ends them too). The queue of an item whose long build runs `goAway`s: the build keeps its
engine, its folder and its records' writer, and its record is written as any other's; nothing else of the project
starts (no build that waited, no reader's, no check, carry or picture: `landed` tells nobody), the watcher closes, a
change at its return (`moved`) cancels it with nothing after, and its kind's `forget('closed')` waits for its end. What
else runs is dropped as `stop` drops it. The project's `Running` stays in `Builds.away` until it is opened again, ended
or not, so that its records have one writer in a run: `start` takes it back (`comeBack`), the build that runs is the open
project's again, with its progress and Cancel, and is never started a second time. A build that went on and ended is
dropped from its queue, so the open looks at its item as at any other. `awayBuilds` lists each (running, with progress,
or ended: `ok`, `failed`, or `stopped` with why) for the Projects room's card (`ui/projects/ProjectTag.tsx`, with
`builds:away`, `builds:cancelAway` and `builds:awayChange`), and `onAwayEnded` sends a notice
(`away:<project>:<item>:<number>`, `awayEndedWords`). The person's Cancel there, or a stop of its toolkit's builds,
leaves no mark. A kind no longer registered (`kindOf`, a toolkit unloaded) stops it. Of a left project, `stillBuilds`
asks `kindOf`, and shared files are read with the item folders last listed (`Running.dirs`). A container a build that goes on
started under its mark is ended neither at its project's close nor at another's open, but once its project's last such
build ends while it is not open (`onAwayOver`). A build's run carries a mark of its project (`inBuild` and `buildMark` of `toolkits/asker.ts`, which the
queue sets): from within it, what a toolkit only reads of such a project is answered from `Builds.awayView` (the items
as last listed and their frames as last read while it was open, the records as they are), and so is `storage.dir` of its own folder; what starts or
writes is refused as for any project not open, in words that say its long build goes on (`HostParts.away`), and the
refusal is noted on the mark, so that a failure that carries its words (the error, a cause of it, the verdict or a
problem: `failedWith` of `queue.ts`) is a cancel with no record; a caught refusal and a failure of the build's own is a
failed record. An engine started within the run is mounted with that project (`EnginesOptions.goesOn`), and refused in
words where the project is neither open nor going on. The frames are read at each `follow`, as the items are: by the
`leave`, `Items.frame` can no longer read the project. From the start of a close (`BuildsDeps.isOpen`, which asks
`Opened.leaving`) `follow` changes nothing, so a change of the items heard then drops no queue, and the close leaves the
builds before it stops the sessions. Of the containers that mount such a project, only those started under the
mark of a build that goes on (`Builds.goesOnUnder`) are kept at its close and at another's open; every other one ends.
Where such a build's toolkit, or one it reaches through `host.use` (`reachesContainer`), runs its engines in a container,
an open of another project asks first (`OpenedDeps.mayOpen`, `leaveQuestion(lost, 'open')`: "Open and lose it?", "Open"
and "Keep building"); a yes cancels them (`builds/openAsk.ts`, `Builds.goingOnWith`), a no throws `KeptBuilding`. A window that cannot take the
question or answer it is a no there (`openAnswer` of `quit.ts`), where a quit's is a yes. A close asks nothing. A record written while it is away prunes no folder until it is opened again and the carry has run (`owed`). Once
nothing of it goes on and its records are written, nothing is held of it (`letAwayGo`); `onAwayOver` then ends its
containers, after a Cancel too. A job is no build: jobs end at a close.

**Before a long build is lost** (`builds/lost.ts`, pure). While one runs, of the open project or one that goes on in a
project that was left (`awayLost`), a quit (the window's `close`, and on a Mac `before-quit` too, through
`askBeforeQuit` of `quit.ts`) asks first, in the window's own dialog (`view:ask` kind `leave`, `ui/LeaveAsk.tsx`, heard
whatever the window shows): "solve is still building (solving, 50%). Quit and lose it?", "Quit" and "Keep building". A
close asks nothing, and an open of another folder only as above, where a container is reached. A no keeps everything as it was; a yes goes on as before, and after a
yes to a quit no other attempt asks. No answer in 5 min is a no. A window that cannot ask is none, and what it
held goes on (`leaveAnswer`, `NotHeard` of `window.ts`): no window, or one whose page is gone or does not respond
(`watchRenderer`), or whose page has not said it has the question (`view:heard`) within 3 s. On Linux what comes to
`before-quit` asks nothing and is never held: there a person quits by the window's close, and the rest are SIGTERM,
SIGHUP and SIGINT, which Chromium turns into a quit before Node hears them (a logout's SIGTERM among them), and MOLDA's
own quits. A failed exit (`app.exit`) and a crash ask nothing. Under test main's hook answers (`leaving` of `__moldaMain`: yes,
no, or `window` to ask the window), yes unless a spec says otherwise, and keeps each question asked.
