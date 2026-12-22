---
paths:
  - "host/src/renderer/ui/MapPage*.tsx"
  - "host/src/renderer/ui/map/{CardMenu,Item,Link,MapBoard,NewItemForm,WordsLine,boardKeys,lighting,linking,useLinkDrag}*"
  - "host/src/main/{cardLines,cardAsks}*.ts"
  - "host/src/shared/mapZoom*.ts"
  - "host/src/renderer/state/mapZoom*.ts"
  - "host/src/renderer/styles/map.css"
  - "host/e2e/{board,map}*.ts"
---

## The Map

`ui/MapPage.tsx` is the line of your words, the board under it and a foot that holds "Export all" alone. All of the
board is in `ui/map/`, and items and links are made on it.

- **The head is one line** (`ui/map/WordsLine.tsx`), 40 px high over the page's width, and nothing in it opens: the
  newest of the project's own words cut to the line (or "Say what you are making"), then, while questions wait, the button
  "N waiting for you" (the accent's fill), the count of every entry, the chips for what fails or is not checked, and
  "Open the Brief". The Map lists no question and has no form: both are the Brief page's, and a question is answered
  there or on the chat's card. With no words, "Say what you are making" is a press that goes to that page with its form
  open for them ("The brief"); of a brief that is not written it is plain text. "N waiting for you" goes to that page at
  what waits ("The brief"). The head is 60 px or
  less on the narrowest page too: the words give way first, then, by the line's width (a container query in `map.css`,
  sooner with both chips than with one), the failing and not-checked chips show their count alone (the words stay for who
  hears the page and in the tooltip; the one not checked has a dashed edge), and the words go down to 40 px. "N waiting
  for you" is never cut. A second row is the last resort, so that nothing is left out. A file dropped on the line is a
  reference of the project, and the line says under itself why a brief is not written.
- **"New item"** is a ghost card on the board, there while a kind can be made (`makeable`), with no item too. Its form
  (`NewItemForm.tsx`) stands from it as a popover: the kinds as radios, each with its toolkit's logo
  (`MakeableKind.owner`), the id and "Make item". `how` is shown as it always was: `pick` asks for its file after the
  press (the path never reaches the window, so the form only says one is asked for) and `claude` is listed and cannot
  be chosen. The rule of an id stands under its field, and an id that is taken, kept or against the rule is refused in
  main's words as it is typed (`itemIdProblem`). What was typed is kept while the form is away; while an item is being
  made it stays.
- **A link** is dragged from the handle at a card's right edge onto another card (`useLinkDrag.ts`; cards never move,
  and the drag's own cable is drawn straight over the board, not routed), or made with "Link to…" (`LinkFinder.tsx`):
  from the card's menu, its key, or a press on the handle with no drag, which lists the items out of sight too (a drag
  pans nothing). Either hangs a tag with a field (`LinkWords.tsx`), from the card it started on to the other, and
  nothing is written until it has words: Enter, or leaving the field, makes the link with what is typed; Escape or no
  words drops the tag. That tag is the window's alone, and the layout it makes is not kept in `mapOrders`.
- **A link's words** are edited in the same field on its tag, from the tag's menu ("Edit words") or its key, and written
  through `Links.edit`. Escape, no words and the words it has leave it as it was.
- **A card's menu** (`CardMenu.tsx`, its "…" button, a right press, or the keys): Open, "Link to…", Rebuild for an item
  that builds, and "Remove item", which asks the item page's question (`RemovalQuestion` of `ui/RemoveItem.tsx`) and has
  no key. A link tag's menu, by the same three ways, has Open and "Edit words". What stands from a card or a tag is
  drawn after the board, never on it.
- **A card's line and picture** (SDK 1.4). A kind's `cardLine` is pulled, never pushed (`main/cardLines.ts`,
  `CARD_LINE_LIMIT` 60, `CARD_LINE_TIMEOUT_MS` 2 s): asked for each item of such a kind when the project opens, when its
  toolkit is loaded or switched on in the open project (`main/cardAsks.ts` holds those moments), after each build of the item ends (a cancel or a stop too) and at
  `host.items.cardChanged`, which a toolkit calls when what its line shows changes outside a build and which throws for
  a project not open, no such item, another toolkit's item and a kind with no `cardLine`. Asks of one item never
  overlap, and one waits at most. A throw, a slow answer or what is no string or null is no line, logged once for the
  toolkit and kind, no notice. The line is one line, cut to 60 with `…`, kept in memory by project and item, told to
  the window (`ItemState.cardLine`, `items.shown()`, which lists the items again and follows no build) only when it differs, and dropped at the toolkit's release, its
  switch off, the project's close and when the item leaves `molda.json`. The card draws it as a chip under its facts
  (`ui/map/ItemCard.tsx`), wrapping where it must; it sits with the facts, so far out it is not drawn. The card's picture is `BuildState.card`, the card of the
  newest good build (its path under `.molda/`), loaded over `molda-project://` by `ItemPicture`, before the kept scene
  picture and the toolkit's logo, each in turn where one fails to load.
- **Far out**, under `FAR_UNDER` (10/12), a card keeps its name, kind, light and picture and a tag its words and
  light, sized by `--zoom` so that no word is under 10 px. No box moves or changes size, so no wire does. The smallest
  word of a full card is 12 px (`SMALLEST_TEXT`): a smaller one on a card breaks the 10 px rule
  (`e2e/map.spec.ts`).
- The zoom is this computer's, `zoom` in the known project's entry of `config.json`, absent at 100 %
  (`shared/mapZoom.ts`). A project opens at it, never at "Fit all". The pan is not kept. The project's panel says it and
  puts it back to 100 %, which a board on show takes about its middle (`zoomedElsewhere` of `ui/map/view.ts`).
- In the page the cards come by column then down, then those joined to nothing, the ghost card, and the tags the same
  way, which is the order Tab takes. A card's handle and the "…" buttons of cards and tags are not in it: the `board.*`
  keys of making and joining (`boardKeys.ts`) do their work, each only where it means something: `board.new` with the
  focus on the board or a card, `board.link` and `board.rebuild` on a card alone (the one in focus), `board.menu` on a
  card or a tag and `board.words` on a tag; never in a field. Hover, or focus by the keys, lights by weight and in ink
  (`lighting.ts`), never by the accent.
