---
paths:
  - "host/src/main/{needs,pictures,items}*.ts"
  - "host/src/main/toolkits/mainHost*.ts"
  - "host/src/shared/{needs,place,views}*.ts"
  - "host/src/renderer/ui/ItemPage*.tsx"
  - "host/e2e/{drawsNothing,guia}.spec.ts"
---

## Items, the scene and marks

- **A kind that draws nothing** (`KindDef.drawsNothing: true`, SDK 1.4). `registerKind` (`checkNewMembers` of
  `mainHost.ts`) throws for any other value, for one with `scene`, and for a kind with no view of its own in
  `manifest.views`. Its items have no `scene` view (`viewsOf`), `frame` and `placedWith` null and `ItemState.drawsNothing`
  in the state whatever `molda.json` holds, are never listed as not placed (`awaitsPlace` of `shared/place.ts`, which
  the prompt, the `project` tool and `show` use), and are refused by `Items.place` (so `item_place`, `host.items.place`
  and the Assembly's Place): "<id> draws nothing, so it has no place in the Assembly." A `Reads.placedWith` that names
  one, or that such a kind answers, is none. A link check on one is not checked, in those words. A build of the kind that
  answers a scene or alternates fails (`answerOf`), the window's `BuildState` is never `empty` for it, and
  `main/pictures.ts` takes no picture of it. The Assembly's page does not count it as built. Its page draws no bar of
  view tools over its views (`ViewStage`'s `bare`): nothing of it can be picked or pinned, so there is no pin, no sheet
  of keys and none of the bar's keys.
- **What an item needs** (`KindDef.needs`, `host.items.needs`, SDK 1.4). Lines of what to buy, order made or make, from
  one good build of the item (`shared/needs.ts`: `readNeeds`, `MOST_NEEDS` 500, `NEEDS_TIMEOUT_MS` 5 s). The host reads
  no meaning into a line and never takes one at its word: it drops a line (counted in `ItemNeeds.leftOut`) for a bad or
  repeated `key`, a `group` it doesn't know, a `count` outside 0 to 1e9 or an empty `name`, and drops a `same` (a word for
  the thing itself, `<namespace>:<id>`, that means the same in any item of any toolkit, which a gatherer adds up by and
  the host never reads), a `ref` that the kind's `lasting` doesn't keep, a supplier's `url` that is not http(s) or is over
  2000, from a line it keeps. `main/needs.ts`'s `NeedsDesk` answers `host.items.needs`: `null` for a kind with no
  `needs`, a rejection in words for the rest (the project, the item, no good build, a named build that is not good and
  kept, a throw, a slow or no-list answer); only answers are kept, by project, item, build and the toolkit's version
  (`MOST_NEEDS_KEPT` 500, the oldest goes), two asks of one key share one call, a toolkit's go at its release and a
  project's at its close, and the signal aborts at 5 s, at the release and at the close. The window and the agent are
  told nothing of needs: a toolkit gathers them.
