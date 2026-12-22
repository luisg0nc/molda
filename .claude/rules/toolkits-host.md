---
paths:
  - "host/src/main/toolkits/{agents,asker,calls,engineChoice,loader,locate,mainHost,readiness,room,skills,states,switches}*.ts"
  - "host/src/main/toolkits/hostParts/**"
  - "host/src/main/mcp/{server,registry}*.ts"
  - "host/src/main/uiCalls*.ts"
  - "host/src/shared/{readiness,toolkits}*.ts"
  - "host/src/renderer/state/{toolkits,projectToolkits}*.ts"
  - "host/src/renderer/toolkits/**"
  - "host/src/renderer/ui/{ToolkitsRoom,ToolkitsButton,ProjectToolkits,Rooms}*.tsx"
  - "host/e2e/{toolkit,toolCalls,projectToolkits}*.spec.ts"
  - "sdk/src/**"
  - "docs/toolkits.md"
---

## Toolkits in the host

`host/src/main/toolkits/` finds, loads and adds them; `room.ts` is what main does for the Toolkits room.

**Folders.** Toolkits are found one level into two folders, each toolkit a folder with a `toolkit.json`: those that come
with MOLDA (`builtInToolkitsDir()`: `<repo>/toolkits`, a packaged app's resources, or `MOLDA_TOOLKITS`) and the added
ones (`installedToolkitsDir()`, `<userData>/toolkits/<id>/`; under test, in the run's profile). A folder whose name
starts with a dot is skipped. A toolkit's environment is `<userData>/envs/<id>`, and what it keeps of a project is
`<project>/.molda/<id>/`. An environment is made when `molda-synced.json` is in its folder, which `host.engine.sync`
removes before uv starts and writes when it ends well: the project synced and the SHA-256 of its `uv.lock`. What else
the folder holds says nothing.

**Where engines run** (`engineChoice.ts`, SDK 1.2). `engineIn` in `config.json` (`{ <id>: 'container' }`, this
computer's, absent for native) is the person's choice in the Toolkits room, offered only where the manifest has an
image for this platform, and refused in words with no Docker or Podman. A change while a build of the toolkit runs is
refused with the items that build, the room asks, and the yes stops them (`Builds.stopToolkit`, any kind, running or
waiting, with no record); then the config is saved, the toolkit's engines end, its readiness runs again and nothing
starts. MOLDA never switches by itself. `ToolkitState.engine` tells the room. A readiness check's `how` is folded under it with commands to copy, which MOLDA never runs.

**Loader** (`loader.ts`).
- An id is one toolkit's, chosen by `chooseOne` (`locate.ts`): of the folders whose `sdk` range this host satisfies, the
  highest version (semver), a tie going to the built-in one, then the first by folder name. Where none can be loaded,
  the built-in one, else the first by folder name, listed with its problem. A bad manifest has no id: its folder is
  listed by itself. The others of an id are never states: they are in its `others`, each with why, and the room says
  which is in use, and lists each other under it with why. An added one among them has a Remove, after a yes
  (`removeOther` in `room.ts`, which deletes only a folder listed there, and `forgetOther`); a built-in one has none.
  A version that fails to start does not give way to another. `loadOne` chooses again, stopping the one
  that runs if the new one wins, and `unload` starts the best of the others in its place; both tell `onStarted`.
- Each starts after what it depends on. A missing or failed dependency, or a circle, makes it `blocked`; a bad
  manifest, an SDK range this host does not satisfy, or an `activate` that throws, is missing or is too slow makes it
  `failed`. One that fails does not stop the rest, and what it registered is taken away (`release`).
- One call at a time. `loadOne` and `unload` work while the app runs; unloading blocks what depends on it. Node reads
  only the main file again on a reload, so a toolkit's main must be one bundled file.
- At a normal quit each loaded toolkit's `deactivate` is called (`deactivateAll`, all at once, nothing released), after
  the sessions have ended and before the host's engines are (`leaveOnce` in `main/quit.ts`, 12 s at most for the whole
  quit). A failed exit and a crash call none.
- The loader runs no readiness check: after `loadOne`, `readiness.run(id)` is called for each toolkit that started, one
  that was blocked too, and `room.ts` does the same for those an `unload` starts. A change of readiness is told by `ReadinessBook.onChange`, not by the loader's.
- `toolkitStates()` (`states.ts`) is the one source of the full list, for the window and the `project` tool.

**Switched on, per project** (`switches.ts`). The list is `toolkits` in `molda.json`. A session is given what was on
when it started (its tools, skills, sub-agents and prompt lines), and keeps that while it runs: what
answers a session asks `SessionSwitches.of`, not the file. A call to a tool of a toolkit switched off is refused in
words only in a session that was not given the toolkit: a session keeps the tools it started with until it ends (what
such a call then asks of the host that goes by the file, such as `host.jobs.run`, is refused).

The switches are in one list (`ui/ProjectToolkits.tsx`), opened from two places: the button at the head of the chat
(`ui/ToolkitsButton.tsx`: the count switched on and the worst light of those, both in its accessible name), and the
project's panel ("The project's panel"), where the list says each light's words beside it too (`said`). Escape and a
press outside put either away (`ui/dismiss.ts`); specs open the chat's with `toolkitList` (`e2e/helpers.ts`). While a chat holds something else than the
file, the list says so under the switch, as main works it out against `SessionSwitches.of` (`ProjectToolkit.chat`),
and offers "New chat". Beside each switch is one light (`stateLight` in `states.ts`), whose words are its accessible
name and tooltip (`<name>, <state>`), which is how specs find a state. A press on one that is not green, and the link
at the list's foot, show the Toolkits room in the page's place (`navStore.toolkit`, `''` at no toolkit): the project
stays open with its chat.

**Checks and calls.** `readiness.register(check, { optional })`: a failed optional check leaves the toolkit ready and
stops only the tools that name it in `needs`. `needs` takes ids of `optional` only (`activated` fails the load
otherwise). An optional id an answer lacks counts as failed. The book leaves `waitsFor` only on a check that waits (it
failed, so did its target, and there is no circle) and `setup` only on a failed one with an action. What those come to
is `shared/readiness.ts`, which the room, the refusal and the `project` tool all ask: a refusal tells of the end of a
check's chain, and a toolkit is "not set up yet" when every such end of its required failures is a setup step. The host
learns that from `setup` alone, never from a check's id. Neither field changes what runs. Each call of a toolkit's tool has a signal: `calls.ts`
aborts it at a release, a switch off during the call and a project's close; `mcp/server.ts` at a cancel
(`notifications/cancelled` comes in a request of its own, matched by the session's grant and the call's id), a dropped
connection and a revoked token. Nothing waits on it. `jobs.run` rejects for a job it does not start, and resolves to
`{ done }` for one it does.

**Timeouts.** The table of the host's limits is in `docs/toolkits.md`, under "Timeouts"; a limit that changes is changed
there.
