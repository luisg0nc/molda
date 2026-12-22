---
paths:
  - "host/src/main/{carry,selection,marks,pinRef,prompt,refCentre,show}*.ts"
  - "host/src/main/toolkits/hostParts/carry*.ts"
  - "host/src/shared/{ref,refMap,marks,pick}*.ts"
  - "host/src/renderer/state/{selection,marks}*.ts"
  - "host/src/renderer/scene/{picking,marks}*.ts"
  - "host/src/renderer/ui/{MarksList,AppliesHere}*.tsx"
  - "host/src/renderer/ui/chat/SelectionChip*.tsx"
  - "host/e2e/{carry,marks,selection,show,applies}.spec.ts"
---

## Items, the scene and marks

- A ref below an item that its kind's `lasting` doesn't keep is of one build, which the host notes beside it: in the
  selection, a mark's anchor and a requirement's check (`main/carry.ts`). For a pick in the window (the selection and a
  pin) that is the build the window says it drew; an older one than the newest good is carried at once, and the
  selection leaves the ref out until then. A carry a newer good build has overtaken writes nothing to the selection.
  After each good build, when a toolkit is
  loaded or switched on again and when a project opens, the kind's `carry` says what each has become. With no like, the
  selection drops it, a mark keeps its point and an entry reads `Not checked: … has no like in #n`, never failing. With
  no `carry`, held refs are kept, but the selection still drops them.
- A ref the ref map names a node by is all of that node, with all under it, in the window (`scene/picking.ts`) and
  where main reads the file (`refCentre.ts`). The two keep one rule.
- What a prompt says of the selection and what the chip over the composer says of it (`ui/chat/SelectionChip.tsx`)
  are both made by `selectionSaid` (`selection.ts`). The item page's column that these notes call "Applies here" is
  headed "Applies to <item>"; its "Pin a note here", and the agent's `mark_add`, pin through `pinRef.ts`.
- Selection is main's (`selection.ts`), kept in memory only. The window owns the scene (`renderer/scene/`), the views
  and the navigation; main asks it for `show` and `look` through `askWindow` (`window.ts`).
- Marks are in `<project>/.molda/marks.json` (`main/marks.ts`), at most 500 open (drafts and sent ones); resolved ones
  are kept and not counted. A file that cannot be read is moved aside, with a notice.
- A prompt's lines from the host: its own part (the view and the selection) is cut to 2000 characters (`HOST_LIMIT`),
  the selection's line to 900, and the line of the marks it carries has its own limit of 900 (`MARKS_LINE_LIMIT`). The
  whole, toolkits included, is cut to 6000.
