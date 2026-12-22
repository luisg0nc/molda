---
paths:
  - "host/src/renderer/ui/map/{Wires,Dots,MapBoard,geometry,ranks,routeRules,router,useMapLayout,useSurface,view}*"
  - "host/e2e/{map,route,boardView}.spec.ts"
---

## The Map

- **Where things go** (`ranks.ts`, `layoutMap`) is one pure function of the items with their cards' heights, the links,
  what is read and whether there is a ghost card, which takes the next free place and moves no other box: no clock, no chance, and no window to test it. Ranks, left to right: a link "a … b" puts b left of
  a, whatever its words say, and what is read is left of its reader. A column is the longest chain under an item; the
  links are taken in order of id, then what is read, and one that would close a circle counts for no column (it is
  drawn all the same). Within a column the order goes by barycentre, then the order before in this run (`mapOrders`),
  then the id: `molda.json`'s order says nothing. A follower is directly under what it stands on. A link's tag is in a
  channel between its items' columns. What is joined to nothing is in a side column under "Not joined to anything".
  Where no item is joined to any other (`joinsNothing`) there is no such column and no heading: the cards lie in rows,
  by the same order, as many to a row as the board is wide at 100 %; only then is the board's width an input. A new
  link can move cards, those it doesn't join too: a known limit.
- **The router** (`router.ts`, no library) routes cables and lines together on the 24 px pegboard. No two share a
  stretch, they meet only at a straight crossing, and none enters or touches a card, a tag or the heading
  (`routeRules.ts` checks it again in the tests, on 300 made-up projects). One with no way tries other sides of its
  card and tag, and then is a straight line in its own look over what it crosses, logged once for each layout
  (`console.warn`), with no notice. At a crossing one has a gap (`gapsOf`): solid over dashed, dashed over a reads
  line, else the level one over.
- **Its bound** is `BUDGET`, a count of the router's search steps, so that the same input is always routed the same;
  past it the rest are straight lines. `ranks.test.ts` holds it by count, with no clock, at 60 items and `MOST_LINKS`
  links. 150 ms is what a layout of that size at that budget measured under on an idle desktop: raising `BUDGET` means
  measuring again. The one timed test there holds 300 ms, which a busy machine keeps to, over the ranks, the order and
  the gaps, not over the router's limit.
- **When it runs** (`useMapLayout.ts`): only when what it is given changes, never at each draw. A card is
  `CARD.width` wide, and at least `CARD.height` tall; a taller one is measured, and its height is an input.
- **The surface** (`view.ts`, `useSurface.ts`): 20 to 150 % by Ctrl+scroll (Cmd+scroll too on a Mac), a pinch, the corner's buttons and the
  `board.*` keys, which are heard with the focus on the board or on what is on it; a scroll and a drag on the ground
  pan. It is never scrolled: a scroll the page makes of it, to show what took the focus, is made a pan. Anything drawn
  outside its card, as "Go back" is, is a portal: the board is transformed and clips.
