---
paths:
  - "host/src/renderer/ui/bench/**"
  - "host/src/renderer/styles/bench.css"
  - "host/src/renderer/scene/{section,cutFaces,facePatch,measure,meshRead}*.ts"
  - "host/src/renderer/state/{section,sizes,assemblyExplode,partsExplode}*.ts"
  - "host/src/shared/{sizes,surface}*.ts"
  - "host/src/main/sizes*.ts"
  - "host/src/main/ipc/sizes*.ts"
  - "host/src/renderer/ui/explodeSwitch*.ts"
  - "host/e2e/{section,measure,explode,assemblyExplode,viewer}.spec.ts"
---

## The viewer's tools

Section, Measure and Explode, with one lane each in the bench at the foot of the view (`ui/bench/`, `styles/bench.css`),
in the Assembly and an item's own 3D view. Compare, staged views, a toolkit's `host.scene.look` and the app's own
pictures (`bare`) have none. Only MOLDA's own `look` (`LookRequest.own`) draws the person's cut and Explode, and says
them with the sizes (`toolsLines` of `shared/look.ts`). All their state is the window's, by project and scene, for the
run, in no file, and goes at the project's close (`forgetViewTools` of `state/nav.ts`). With all three off a view works
out no bars, boxes or cuts (`Scene.worked`, for tests).

- **Section** (`state/section.ts`, `scene/section.ts`) is never `SceneControls.clip`, and the two are never on at once:
  turning it on empties the `clip` of what the scene draws, and a `clip` set by anyone turns it off. Its axes are the
  project's. Each part is cut by the plane moved as far as the part is drawn moved, so it is cut as it stood together,
  its own lines too, and picks go by that plane. A ref of `whole` is left uncut. The faces are worked out from the mesh
  (`scene/cutFaces.ts`), all meshes of a part together (`cutOfAll`), since a file may have a mesh for each face. A cut that
  does not close has an outline and no fill. Past `MOST_LIVE_TRIANGLES` they wait 120 ms after the last move. They are
  overlay: a click on one is on its part.
- **Measure** (`state/sizes.ts`, `state/sizesFollow.ts`, the sums in `shared/sizes.ts`) is a tool of the app's like
  the pin: a toolkit is told `none` for it. A face is the ref map's range under the press, else grown over the mesh
  (`scene/facePatch.ts`), and it is a plane or a cylinder or cannot be measured. An end is kept in its item's frame as
  the item stands, never where Explode draws it. A size has no `≈` only where each end is its toolkit's answer
  (`KindDef.surface`, `main/sizes.ts`) for the build drawn. An answer of another type than the mesh's is passed over.
  Whether a size of two faces is a distance or an angle is worked out each time, never stored. At most 100 in a scene.
  After a good build the refs are carried and measured again, and the lane counts those lost.
- **Keeping a size** (`SizesDesk.keep`) is the one thing here that writes: a requirement of the person's, checked by
  the first check of the kind whose `fromSize` takes it, where both ends are of one item, else with no check, which the
  lane says before the press.
- **Explode**: in the Assembly (`state/assemblyExplode.ts`) the scene is told how far to draw each item from where it
  stands (`Scene.setItemMoves`), and what stands on an item moves with it. All else reads the real places. On an item's
  page (`state/partsExplode.ts`) its top parts are moved by `SceneControls.offsets`, so they are apart in the Assembly
  too. The store knows its own offsets: any others, or a `clip`, turn it off.
- What is drawn over the model (sizes, the arrow) is placed on `Scene.onRendered`, with no React render for a frame.
