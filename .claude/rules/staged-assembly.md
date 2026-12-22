---
paths:
  - "host/src/main/sceneViews*.ts"
  - "host/src/shared/{stage,look}*.ts"
  - "host/src/renderer/scene/{staged,picture}*.ts"
  - "host/src/renderer/toolkits/uiParts/stage*.ts"
  - "host/src/renderer/look*.ts"
  - "host/e2e/{staged,look,looks}.spec.ts"
---

## Items, the scene and marks

- **A staged Assembly** (SDK 1.4, `Stage`): the Assembly as a toolkit stages it, which the toolkit asks for as plain
  JSON, a `stage` of items, moves, hidden refs, emphasis and labels, and never as a three.js object. Its rules and
  limits are `shared/stage.ts` (`stagedScene` works out what is drawn; 200 items, 500 refs for each of `hidden`,
  `moves` and `emphasis`, 50 labels of 60 characters), the window's scene `renderer/scene/staged.ts`, and a toolkit's
  view of it `renderer/toolkits/uiParts/stage.ts` (`host.scene.stage`), at most 4 live at once for a toolkit (one more
  throws). A view is a second `Scene` with its own canvas in the toolkit's element; a `look` with a stage draws the
  same into a picture (`renderer/scene/picture.ts`, `view` `assembly`, no `controls`, `size` 400 to 2000). It reads and
  writes none of the person's state: not `assemblySwitches`, the viewer's tools, the selection, the marks or
  `sceneControls`; it has no legends, picks nothing and has no scene tools. Moves are millimetres in the project's frame,
  a ref's turned into the item's frame, and what is placed with an item moves with it. Only the items named are drawn
  (the newest good build of each); one not placed, gone, not ready or of a kind that draws nothing is said as not drawn, and a
  look rejects only where nothing can be drawn. An older host ignores `stage`, `camera` and `size` in `look`, so a toolkit that passes any
  of them says `^1.4.0`; `host.scene.stage` is found by its presence. `e2e/staged.spec.ts` holds it, with the example's `stage`
  view and `staged` export.
