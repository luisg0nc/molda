---
paths:
  - "host/src/main/{sceneContent,sceneViews,refCentre}*.ts"
  - "host/src/main/builds/answer*.ts"
  - "host/src/main/toolkits/hostParts/scene*.ts"
  - "host/src/shared/{space,alternates,controls}*.ts"
  - "host/src/renderer/scene/{Scene,content,controls,feed,layers}*.ts"
  - "host/src/renderer/state/alternates*.ts"
  - "host/src/renderer/toolkits/uiParts/{alternates,controls}*.ts"
  - "host/src/renderer/ui/{SceneView,SceneControls}*.tsx"
  - "host/e2e/{alternates,layerControls,layerHandle,sceneControls,scene}.spec.ts"
---

## Items, the scene and marks

- A scene content's `.glb` is `mm-z-up` (the default) or `gltf` (`SceneContent.space`). `shared/space.ts` has the one
  matrix that takes it into the item's frame, put at the content's root by the window (`renderer/scene/content.ts`) and
  by main where it reads the file (`refCentre.ts`). All else is millimetres, Z up. A field added to a content has to be
  named in the shape a build's answer is held to (`builds/answer.ts`), which drops what it does not name.
- A build may answer alternates (the SDK's `Alternate`): other contents of the item, with no ref map. `shared/alternates.ts`
  has their rules, which a build's answer and a record's line are both held to. The window's `ContentAnswer` lists
  them beside the main content, and `SceneFeed.show` is the one thing that puts one in its place, which only an item's
  own view (`SceneView`, by `state/alternates.ts`) and a `look` that names one ask for: everything else draws the main
  content with no work. A content so fed says `alternate`, and `Scene` goes by that: no pick, pin, highlight, part or
  ref, and the item's layers are attached again, each told it (`LayerContext.alternate`). The choice is dropped at the
  first good build without its name, and by a show that frames a ref in the item's own view. What the window is told of
  the names is `BuildState.alternates`, of the build `good` names.
- A layer's targets and capture are `renderer/scene/layers.ts`; what the camera, the click and a lost pointer do about
  a capture is `Scene.ts` (`pointer`, and `listen` for the DOM). Only the first can be unit tested:
  `e2e/layerHandle.spec.ts` holds the second. A target is hit whatever is in front of it. All of an item's layers have
  one between them, the nearest, and only its layer may capture. A press that began on one is no click. A capture is
  heard by its layer alone, and each ends with one `up` or `cancel`.
- Scene controls (`SceneControls`: a clip plane, node offsets, hidden refs) change what is drawn and nothing else. Their
  rules are `shared/controls.ts`; `main/sceneViews.ts` is `host.scene.look` and `show`. A `show` is heard only while a
  tool of that toolkit runs. `look` also takes a `stage`, a `camera` and a `size` (SDK 1.4, "A staged Assembly"), and is called from an
  export's `make`, a job and a tool's run alike.
