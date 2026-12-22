---
paths:
  - "host/src/main/previews/**"
  - "host/src/shared/preview*.ts"
  - "host/src/renderer/state/{previews,shelfPreview,libraryPreview}*.ts"
  - "host/src/renderer/scene/glbPicture*.ts"
  - "host/src/renderer/previewDraw*.ts"
  - "host/src/renderer/ui/shelf/pictures*.tsx"
  - "host/e2e/previews.spec.ts"
---

## The shelf

**Previews** (`main/previews/`, `shared/preview.ts`). `Previews.ask(key, make, wanted?)` is the one queue over the app
for a shelf kind's or a library's `preview`: one at a time, none for a toolkit while a build of it runs or waits (`busy`,
and `check` at each change of the builds), and asked only for what the window shows (`shelf:preview`, ended by
`shelf:previewLeave`; `wanted` aborts a waiting one and tells a running one to stop). What a toolkit made is made once:
`cache.ts` keeps it in `<cache>/previews/<toolkit>/<version>/`, so a new version of the toolkit makes it again and
deletes the old, and `out`, which the queue makes in `<cache>/previews/.working/`, is deleted after (what a run cut short
left there goes when the queue is built). An `image` is a
plain file inside `out`, a PNG or an SVG by its first bytes, at most 1 MiB; a `glb` is drawn by the window
(`view:ask`, kind `preview`, `renderer/scene/glbPicture.ts`: a scene of its own, no project). The window is told an
`<img>` address (`data:`), never a path. A null, a throw, a slow answer (`PREVIEW_TIMEOUT_MS`) or a bad file is logged
and shows the logo, with no notice, and is not asked again in the run until `forget` is called for its toolkit: at its
release, when what its readiness checks find changes (`previews/again.ts`) and when its environment is synced
(`Engines.onSynced`). `forget` tells the window (`shelf:previewsAgain`, of entries and libraries alike), which asks
again for what is on screen and has no picture. The window asks once for an entry shown in two places
(`renderer/state/previews.ts`).
