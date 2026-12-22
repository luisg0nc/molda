---
paths:
  - "host/src/shared/{display,keys}*.ts"
  - "host/src/renderer/scene/{Scene,cameraMoves,edges,facing,fade,floor,glow,highlight,ink,lights,turn}*.ts"
  - "host/src/renderer/state/{cameras,display,floorBoxes,keys,pointed}*.ts"
  - "host/src/renderer/ui/{AxisMarker,DisplayCard,SceneView,ViewBar,ViewControls,ViewCube,ViewKeySheet}*.tsx"
  - "host/src/renderer/ui/{ghosts,viewKeys}*.ts"
  - "host/e2e/{camera,display,leftEdge,looks,tornoGhosts,viewer}.spec.ts"
---

## Items, the scene and marks

- The tools of a view (Select and Pin, one held at a time; the SDK's tool `none` is Select) stand in the bar down its
  left edge, `ui/ViewBar.tsx`, which an item's page and the Assembly draw over the view, a toolkit's too, but for an
  item that draws nothing. A toolkit's scene
  tools go in `ViewStage`'s `toolkitTools`, where the app draws the scene. A scene of the window, but not a side of
  Compare, has the camera's controls (`ui/ViewControls.tsx`), and its parts are listed in the left column ("The tree of
  parts").
  The projection chosen holds for the run; a `CameraState` with a `zoom` is orthographic.
- **How a 3D view looks** is the Display card's (`ui/DisplayCard.tsx`, `D`; `G` steps the background): background,
  style, and what "Only" leaves of the rest. `display` in `config.json` keeps what differs from the app's
  (`shared/display.ts`), this computer's, never a project's. A `Scene` nobody tells (`setDisplay`) draws shaded with no
  floor, and only `SceneView` tells one, Compare's sides too: pictures, `look` and staged views never change with it.
  The card is no popover and no `dismiss.ts` card: Escape outside it still leaves "Only".
  - The floor (`scene/floor.ts`) lies under what the view draws with nothing hidden, cut, exploded or shown alone
    (`setFloorItems`), so none of those moves it. It is overlay: never picked, framed or measured.
  - The lines of Edges and See-through (`scene/edges.ts`) are worked out in steps over the frames, never in one go, and
    kept by geometry. Past `MOST_EDGE_TRIANGLES` there are none and the card says so. In Edges a part's lines are dark
    or light by its own colour (`scene/ink.ts`). A wireframe is unlit, since a line has no surface to light.
  - Ghosts are what "Only" took away since its first press (`ui/ghosts.ts`), in the scene it was pressed in alone. A
    ghost has no pick, frame, part, legend, pin, layer or status, and covers nothing. Lines its content brings of its own
    (torno's edges) are faint with it, and the far plane takes it in.
- **The camera of a 3D view.** A drag turns about the point pressed (`scene/turn.ts`), which no `CameraState` says: its
  target stays in the middle of the view. The wheel goes to the pointer, and does nothing during a turn. The camera of
  the Assembly and of each item's view is kept for the run until the project closes (`state/cameras.ts`); a `show` comes
  after it and wins. With reduced motion no move of the camera swings. The cube
  (`ui/ViewCube.tsx`) and the axis marker (`ui/AxisMarker.tsx`) are drawn from the camera; their `--axis-*` are tokens.
- **Pointing** (`scene/glow.ts`, `state/pointed.ts`, off until `SceneView` turns it on): one thing at a time, from the view or its list, is lit in both. It
  is a mesh laid over, and touches no material, so a move of the pointer never paints the scene's materials again. None
  with a button down, with a toolkit's tool held, in Compare, or in a staged view.
- A row of `shared/keys.ts` that has `Ctrl` says its form on a Mac too (`mac`), none of them a key macOS or the app's
  menu owns (`shared/keys.test.ts` holds the list). What removes with `Delete` takes `Backspace` there too. The window
  asks the table through `renderer/state/keys.ts` alone, which tells it the platform.
- A view's keys are rows of scope `view` in `shared/keys.ts`, which is what the sheet on `?` (`ui/ViewKeySheet.tsx`)
  lists. A handler of one asks `ui/viewKeys.ts` first, so none is heard while something is typed, or in a menu or a
  dialog. A toolkit's own keys are not in the table.
