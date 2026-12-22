---
paths:
  - "host/src/renderer/ui/{PartsPanel,PartsTree,SceneControlsChips,SceneView}*.tsx"
  - "host/src/renderer/scene/{parts,fade}*.ts"
  - "host/src/renderer/state/{sceneParts,partsView,onlyShown,assemblySwitches}*.ts"
  - "host/e2e/{partsTree,part}.spec.ts"
---

## The tree of parts

The app's own panel in the left column (`ui/PartsPanel.tsx`, drawing `ui/PartsTree.tsx`), over `scene/parts.ts`, which
reads the nodes the ref maps name from what the scene has read. A scene of the window tells it what it has read through
`state/sceneParts.ts`; a side of Compare tells nothing, so Compare has no tree.

- On an item's page it is the first panel, `Parts`, above the toolkit's, while the app's 3D view is on show and has a
  part to list; a column is there for it alone too. The Assembly has the same column with it as the one panel, `Items`.
- While the item's scene is on an alternate it has no parts: the scene says which through `sceneParts` (`alternate`),
  and the panel stays, with `Showing <label>:` and `back to <item>` alone.
- `L` (`view.parts`) folds and opens it while it is there. It is a key of the host's, so no toolkit tool is given it.
- It folds as any panel does and is open at first, kept in `foldedPanels` under `molda/<toolkit>.<kind>/parts` and
  `molda/assembly/items`. No toolkit has the id `molda`, so a toolkit's panel, one with the id `parts` too, has another
  key. Its `data-panel` starts with a colon, which no toolkit's panel id can. Nothing of it is in the SDK.

- A part's `parent` makes the tree, so a part with others within it is a group: it folds, and has no opacity of its
  own. Its colour is its own mesh's material as the file had it (`parseGlb`), never what is drawn over it.
- Hidden goes through `SceneControls.hidden`, and what is hidden that the list doesn't show stays as it is. Opacity,
  and which rows are folded are `state/partsView.ts`: the window's, for the run, in no file. A picture has no opacity.
- Opacity is a copy of the material on each mesh of the part (`scene/fade.ts`), since a file's meshes may share one.
  The style and the ghosts are put on by the same copy, and a part's own opacity is multiplied with the style's.
  It goes under the highlight: the highlight comes off before it changes.
- A press on a row selects the part (`from: 'scene'`, with the build drawn), twice frames it, and a row is lit while
  its ref or one below it is selected.
- In the Assembly: each item with a row (`inAssembly`: placed, or standing on another) is
  a group over its parts, its switch and "only" being `assemblySwitches`', and what stands on it is under it, after
  `On <id>`. One that is not drawn has no parts, since none are read. With nothing drawn the scene stays, with the
  line over it (`SceneView`'s `note`), so that the tree is there. "Show all" puts the switches back only while an item
  that stands by itself is off, and shows what is hidden of the parts read.
- "Show only" of a part, and an item's "only" in the Assembly, is a toggle (`state/onlyShown.ts`), lit while on
  (`aria-pressed`), of the scene it was pressed in: leaving that view keeps it, and its chip and Escape are that scene's
  alone. From the first press it keeps the project's switches and each item's `hidden`. Pressed again, or Escape with
  Select in hand and no tool held (`backOfKey`, after a held tool and the pin; the composer's Escape is the chat's
  stop), it puts them back exactly (`assemblySwitches.put`), and never `clip` or `offsets`. On another row while on,
  that one is shown alone, and going back is still to what was before the first: an item after a part has `hidden` put
  back first, and a part after an item keeps the switches. Any other change of `hidden` or of a
  switch (an eye, an item's switch, Show all, a chip, a toolkit, Claude's show) ends it and leaves what is drawn as that
  change made it; a cut or a move apart does not. Where the scene no longer has what is shown alone (its item left, draws
  nothing, or was built again without the part: `onlyGone` of `SceneView.tsx`), it goes back, so the view is never left
  empty by it.
- The chips over a scene (`controlChips` of `SceneView.tsx`) each say one thing and take that alone off. While something
  is shown alone in the scene: one, "Only <name>", whose "Show all" is the tree's, and nothing it hid has a chip. Else
  all that is hidden is one chip, "Hidden" on an item's own view, "Hidden in <id>" for one item and "Hidden in <n>
  items" for more, whose "Show all" empties `hidden` of those items and touches no switch. Then "Cut" and "Moved apart"
  (with " in <id>" in another's scene), a chip each for each item, whose "Clear" sets `clip` or `offsets` alone.
