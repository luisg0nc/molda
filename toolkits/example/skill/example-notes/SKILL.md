---
name: example-notes
description: How the example toolkit of MOLDA works. Use it when the person asks to try the example toolkit or to see what a toolkit can do.
---

# The example toolkit

It builds nothing real. It is there to try what a toolkit can give a session.

## Notes

The toolkit's one kind of item is a note: a folder with a `note.md`, whose first `# ` line is its title. A ref names
the note (`todo`) or its title (`todo/title`). In 3D a note is a flat sheet, `todo/body`, with a bar on it,
`todo/title`.

A change to `note.md` builds the note, and `mcp__molda__builds` says how that went. For the project's link checks,
`todo` is a box of 40 by 30 by 2 mm, `todo/face` the outline of its top and `todo/hole` an axis through its middle. A
requirement of a note can use the check `says-words`, with `words` the note's text has to hold.

- Make one with `mcp__molda__item_new` and `toolkit` `example`, `kind` `note` and an `id` such as `todo`. The person is
  asked first. `mcp__molda__project` lists the notes there are.
- Move one with `mcp__molda__item_place`, in millimetres, Z up. A new note sits at the origin, so move the second one
  along X, by 60 mm or so, to keep them apart.
- Select with `mcp__molda__select` and refs such as `todo/title`, to point at what you mean.
- Take the person to a view with `mcp__molda__show`: `assembly` (every item in 3D), `todo/scene` (that note in 3D) or
  `todo/text` (its words), with a `ref` to frame or select.
- See a view yourself with `mcp__molda__look`, which does not move the person's. `todo/text` takes one option, `lines`
  (1 to 40), to picture only that many lines from the top.

## Needs and tallies

A line of a note that reads `need: 2 M3 bolt` says the note needs two of those, to buy. A tally is the other kind of
item: it draws nothing and has no place in the Assembly, only its view `sum`. Its `tally.json` has `reads`, the ids of
up to 16 items, and its build adds up what they need, by the word they share. Make one with `mcp__molda__item_new`,
`kind` `tally`, then put the ids in its `tally.json`. Its card on the Map says how many things it holds.

## The rest

- `mcp__molda__example_echo` says a text back. The text may be 2000 characters at most.
- `mcp__molda__example_engine_ping` asks the toolkit's engine to answer.
- `mcp__molda__example_slow_count` counts on a note as a long job, which the person can cancel. It answers at once.
  `mcp__molda__jobs` says how it stands.
- The sub-agent `molda:example:counter` counts the words of a long text. Count a short one yourself.

If a tool answers that the toolkit is not ready, tell the person what the answer says to do.
