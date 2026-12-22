---
paths:
  - "host/src/renderer/ui/brief/**"
  - "host/src/renderer/ui/AppliesHere*.tsx"
  - "host/src/renderer/state/brief*.ts"
  - "host/src/renderer/styles/brief.css"
  - "host/e2e/{briefPage,applies}.spec.ts"
---

## The brief

**An entry's card** (`ui/brief/EntryCard.tsx`) is the one way an entry is drawn, in "Applies to <item>", on the Brief
page and in the drawer of a scope. Its spine, down the left edge, says how it stands (`toneOf` of `briefList.ts`):
passing, failing, dashed for not checked, the accent's fill with its tint under the card for an open question, a plain
line otherwise. A lamp at its head and its words say the same. A link's check is named above its verdict, and a check
that is not checked says its last verdict. A card is a stop of the keys: `entry.edit`, `entry.remove` (which asks first)
and `entry.adopt`, rows of `shared/keys.ts`, heard by the card with the focus in it and never from a field. Its actions
are quiet until the pointer or the focus arrives.

**A new entry of the person's** (`ui/brief/EntryForm.tsx`). A button opens the form in its place: the kind, each with a
line of what it is, the words (a reference is files instead, taken as a drop is), what it is about, and on a link's
requirement its check. `form.add` adds, `form.close` and "Cancel" put it away, and the focus goes back to the button.
It opens at "Requirement" with the focus on the kinds, but for the Brief page come by the Map's "Say what you are
making" (`navActions.showSaying`): there it stands open at "Your words", about the project, with the focus in the text,
that once.

**The Brief page** (`ui/brief/BriefPage.tsx`, its rules in `briefList.ts`) is view `brief`, left of the Map in the bar
and reached from the Map's line of your words ("The Map"). Come by that line's "N waiting for you"
(`navActions.showWaiting`), it opens with the "Open questions" filter pressed and the focus on the first card that
waits; any other way shows all (by "Say what you are making", with the form open too: "A new entry of the person's"). It lists every entry under what it is on: the project, each item in `molda.json`'s
order, each link, then what is gone, the oldest first in each; a heading with nothing under the filters is left out. Two
rows of filters, kind and state, stay at the top, and a pressed one pressed again lets go; they are kept for no longer
than the page is on show. `brief.next` and `brief.previous` step through the cards. The page draws no scene, and the
agent's `show` has no way to it. A project opens on the Map.
