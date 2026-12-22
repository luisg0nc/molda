---
paths:
  - "host/src/shared/sceneTools*.ts"
  - "host/src/renderer/state/sceneTools*.ts"
  - "host/src/renderer/ui/{SceneToolBar,PartsTreeSwitches}*.tsx"
  - "host/src/renderer/toolkits/uiParts/sceneTools*.ts"
  - "host/e2e/{sceneTools,sceneToolOffers,tornoTools}.spec.ts"
---

## Items, the scene and marks

- A toolkit's scene tools (`UiHost.scene.tools`) are `state/sceneTools.ts`: the registry, each item's state (the
  window's, for the run, in no file), the one hold, and the item the person is on (`itemInHand`), whose change lets go.
  The pin and a toolkit's hold are never both in hand, and Select (its button and `V`) lets a hold go. Their rules
  (limits, state changes, keys) are `shared/sceneTools.ts`. `ui/SceneToolBar.tsx` draws the buttons and the cards: it
  shows a tool while the scene says it draws the item (`SceneView`, which also drops a click made while one is held).
  Its Escape (`connectSceneTools`, from `App`) has to listen on the window before any scene does, and leaves a modal
  dialog its own. A tool's key is heard where a view's is (`viewHears`), and only with the focus in the view. A tool's
  icon is read by the window, checked, and drawn as a mask from a `data:` address.
  A toolkit says how a tool stands for one item with `state(...).offer` (`SceneToolOffer`, rules in `offerProblem` of
  `shared/sceneTools.ts`; kept by `state/sceneTools.ts` for the run, in no file, and read back by `offerOf(itemId, toolId)`).
  A tool its offer hides, and a choice with no options for the item, is not drawn (`sceneToolsShown`); one it turns off is
  dimmed (`aria-disabled`), says its words as its tooltip and accessible description, and its press and key do nothing
  (`press`), while `set` throws for it. An offer that hides or turns off lets go of a held tool and turns a switch off, and
  a choice whose option is gone moves to the first offered, all one change that `changed` and `on` hear. An offer for an
  item that has gone does nothing, and none throws in the window.
- **Section, Measure and Explode** are the app's own tools, in the bar of the Assembly and of an item's own 3D view
  (`S`, `M`, `E`; "The viewer's tools").
- On its row of the Assembly's Items tree an item shows its toolkit's **switch** tools alone (`rowSwitches`, never a hold
  or a choice), as its offer says (`shown: false` hides, `off` dims with the words), with no card, and turns one for an
  item that is not in hand: the toolkit's `changed` and `on` are told for that item.
