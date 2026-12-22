---
paths:
  - "host/src/main/{items,exactName,createFor,placeBeside,projectFile,itemRemoval}*.ts"
  - "host/src/main/toolkits/hostParts/items*.ts"
  - "host/src/shared/{items,ref,place,projectFile,itemRemoval}*.ts"
  - "host/src/renderer/state/{items,itemAsk}*.ts"
  - "host/src/renderer/ui/{ItemAsk,RemoveItem,AssemblyPage}*.tsx"
  - "host/src/renderer/ui/map/NewItemForm*.tsx"
  - "host/src/renderer/toolkits/uiParts/items*.ts"
  - "host/e2e/{item,items,newItemPick,references}*.spec.ts"
---

## Items, the scene and marks

- An item's folder is spelled exactly as its id (`main/exactName.ts` asks the listing, since some computers answer a
  `stat` for any capitals). A new item is refused where an entry of the project's folder is its id in other capitals,
  so is a folder's offer, and a listed item whose folder is there only so is `folder-missing`, which says how it is
  spelled, and is not built. MOLDA renames nothing.
- `molda.json` lists the items; `main/items.ts` makes, places and describes them. What a toolkit's kind says is checked
  in main, and so is what the window answers.
- Items and links share one space of ids, and none is one of the ten of `RESERVED_IDS` (`shared/ref.ts`): `map`,
  `assembly`, `scene`, `builds`, `export`, `exports`, `brief`, `shelf`, `project` and `history`.
- A kind with `createInput` makes an item from input, read strictly by that shape. A toolkit's UI asks with
  `items.create` (`main/createFor.ts`): the file the person picks, then their yes in the window (`askWindow`, kind
  `confirm`), one at a time. The picked file's path goes to the toolkit's main side alone, and no refusal holds it.
  `host.items.place` places the toolkit's own items.
- The Map's "New item" form draws no field of a shape (`MakeableKind.how`, `howNew` of `items.ts`, read from the shape's
  JSON form, since a toolkit's zod may be a copy). A kind with no required field is `plain`: the press is the yes. One
  whose only required field is its `createPick`'s `key` is `pick`: `newItem` (`createFor.ts`) goes the way `items.create`
  goes, with the kind's own pick, never the window's, and one question at a time with the toolkit UI's. Any other kind
  is `claude`: listed in the form as one to ask Claude for, and refused in words if pressed. `registerKind` fails a
  `createPick` that has no string field in a `createInput`.
- An item with no `frame` in `molda.json` is not placed, as a new one is: the Assembly does not draw it
  (`ItemState.frame` is null) and lists it with Place (`shared/place.ts`, `main/placeBeside.ts`). Its own views and
  pictures of it alone draw it at the origin. The prompt and the `project` tool name the items not placed.
- An item placed with another stands where that one does and has no place of its own: "Placed with" under "Builds".
- **A reference** is an item that exists and is not made here (a rig, a room, a bought machine): `reference: true` of its
  entry in `molda.json`, a plain optional key in format 1 (`ItemEntry.reference`, `ItemInfo.reference`,
  `ItemState.reference`). It is written only as true and taken out to clear; any other value is an unknown key, kept as
  written. It builds, is checked and is placed as any item is, and an unplaced one is listed as not placed.
  - A kind's `startsAsReference` says only where a new item starts; `item_new`'s and `items.create`'s `reference` is over
    it either way (`Items.prepare` answers which, and the question says "Reference: yes"). `item_reference` sets and clears
    it (`Items.setReference`), is not asked about, as `item_place` is not, and refuses in Plan first as `item_new` does.
  - Its Assembly switch begins off (`drawnInAssembly`), so a bare picture, which has no switches, leaves it out. "Show all"
    is for what the person switched off (`switchedOffBy`), never for what began off. A `show` of a ref of one turns its
    switch on (`state/nav.ts`). A picture's answer names the references it drew (`LookAnswer.references`), which only the
    window knows, and `look` says them and goes by them for its stale line.
  - The Map's card has a "Reference" chip beside the kind's. The bar's row and its button's dot treat it as any item.
- A good build with no scene is no fault: content is answered `empty`, the window is told `BuildState.empty`, and the
  views and the Map say "Nothing built yet".
