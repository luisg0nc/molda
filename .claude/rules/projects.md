---
paths:
  - "host/src/main/{project,known,nameIn,rename,trash,pictures,opened}*.ts"
  - "host/src/main/brief/summary*.ts"
  - "host/src/shared/{project,projectName,projectSummary,newProject}*.ts"
  - "host/src/renderer/state/{projects,pictures}*.ts"
  - "host/src/renderer/ui/{ProjectsRoom,RenameProject}*"
  - "host/src/renderer/ui/projects/**"
  - "host/src/renderer/styles/rooms.css"
  - "host/e2e/projects.spec.ts"
---

## The Projects room, a new project and pictures

- A project is called by `molda.json`'s `name` (`shownName` of `shared/projectName.ts`: one line, cut at 64), and by
  its folder's where the file has none or cannot be read. Of the open project only its `ProjectBook` sets
  `ProjectInfo.name`, on the one object everyone holds, and `Opened.onRename` tells the window; of one that is not
  open, `main/nameIn.ts` reads it. "Rename" (the room and the project's panel, `main/rename.ts`) writes that key alone,
  through a book, and never renames the folder: the id, the known list and the agent's history hang on the path. It
  makes no `molda.json` for a project that is not open, nor while a folder's offer waits, either of which would end the
  offer. Two projects may share a name; the room shows the folder where the two differ.
- The room reads each known project from its folder without opening it (`main/brief/summary.ts`): only reads, no link
  followed, 2 s for a project and 8 at once. It reads `brief.json` and never `brief-state.json`. An answer given there
  goes the way every answer does, into a project that is not open too.
- Under a card, a long build of the project that goes on after it was left says its item, number and progress, with a
  Cancel (`builds:cancelAway`), and one that has ended since says how, until the project is opened again
  (`state/awayBuilds.ts`, "Builds").
- Each card whose folder is there has a menu (`ui/projects/ProjectMenu.tsx`: its "…", a right press, `projects.menu`):
  Rename, Show in folder, Archive or "Put back", Remove from list, and "Move to Trash…". Archive is `archived: true` on
  the known entry in `config.json` (`knownArchived` of `main/known.ts`), and nothing in the folder changes; an archived
  card is under the wall in "Archived (N)", folded at first, and opening it puts it back on the wall (`knownWith` drops
  the key). Remove from list is `projects:forget`, which asks nothing and touches no file. A card whose folder is gone
  has Forget alone. "Show in folder" and the Trash go through the test hook under test (`revealed`, `trashed`).
- A project starts one way, `createWith` (`main/project.ts`), behind "What are you making?". The words are the brief's
  first entry and the chat's first prompt, so that entry is marked told as it is sent (`BriefStore.asPrompt`). The
  toolkits that come with MOLDA and are ready start on (`shared/newProject.ts`); `DEVELOPMENT_TOOLKITS` there names
  those that start off whatever their readiness, and a toolkit whose manifest says `startsOff: true` (SDK 1.4) starts
  off too. "Open a folder" is the second way. Under test, `MOLDA_TEST_PARENT` answers the dialog for where the folder
  goes.
- `main/pictures.ts` keeps `<project>/.molda/pictures/` (ignored in git): `<item>.png` at 320x200 and `project.png`, the
  Assembly, at 480x300. The window takes them as it takes a `look`'s, with no selection and no marks (`bare`): after a
  good build, at most once a minute for a project, and the Assembly again as the project is left (`beforeLeave` of
  `opened.ts`, while it is still open, 3 s at most). The limit delays and loses nothing: every item built sooner is held
  and taken when the minute is over, or as the project is left, after the Assembly, in what is left of the 3 s. Only
  once the window says which view of the project it shows: a request sent before that is lost. A build that lands
  sooner waits for it. An item's picture is of `<item>/scene`, the 3D view every kind with `scene` or `build` has, but a
  kind that draws nothing (`PicturesDeps.draws`): no picture of its items, and no Assembly picture taken for one's build.
  Its card has the picture its build answers ("A build's card"). No item is called `project` (`RESERVED_IDS`),
  so `project.png` is no item's.
