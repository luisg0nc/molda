---
paths:
  - "host/src/renderer/ui/{ShelfRoom,ShelfOverlay}*.tsx"
  - "host/src/renderer/ui/shelf/**"
  - "host/src/renderer/state/shelf*.ts"
  - "host/src/renderer/styles/shelf.css"
  - "host/e2e/{shelf,shelfRoom}.spec.ts"
---

## The shelf

**The window.** The shelf and each library are places apart, never one under the other, and what both places of the
window share is in `ui/shelf/` (its rules with no window in `rules.ts`, its keys in `keys.ts`).

- **The room** (`ui/ShelfRoom.tsx`, `styles/shelf.css`) fills the window: a rail with the places and the shelf's folder,
  the place's rows, and a pane that is the chosen entry's leaf. On the shelf one is always chosen, the first by name where the person chose none. The room has one
  shape whatever place is chosen: it takes the window's width, never the width of what is in it, and nothing of a column
  goes past it (`e2e/shelfRoom.spec.ts`, at the smallest window and a wide one).
- **Over a project** the bar's "Shelf", and `shelf.open` from anywhere but another dialog, open a drawer over the chat
  (`ui/ShelfOverlay.tsx`): from under the bar to the window's foot, its list scrolling inside it, with tabs for the
  places. It lists the entries that go into an item of the project, those with a copy here first as it was opened, and
  a row says in a line which items hold a copy. The chosen entry opens as a leaf to the drawer's left, over the page,
  whose list neither moves nor widens; "Fold" puts it away until a row is chosen again.
- **The leaf** (`ui/shelf/Leaf.tsx`) is the one way a chosen entry is drawn, in both places. Its head stays while its
  words scroll: the mark, name, version, id and owner, and under them a row of actions: over a project the items as
  buttons, one press each ("Put into <item>", "Update <item>", or "<item> has v<n>", which is off), and a library's
  "Use in <item>"; in the room "Remove from the shelf". Then the picture where there is one, the words, and "Used in".
  A press of an item asks what the menu asked before it (a copy with changes of its own, `useOrAsk`).
- **The filter** is over the shelf alone, in both: words (each in the id, name, line, toolkit or kind), and one toolkit
  and one kind.
- **Keys** are the scope `shelf` of `shared/keys.ts`, and `rail` for the room's rail. The drawer takes the focus into
  its filter and keeps its Escape to itself, one step at a time (a question, the leaf back to its row, the words, the
  drawer), so that
  neither the chat's stop nor a view hears it.
